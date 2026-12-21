// Windows PNG shooting metadata fallback (PR #101, adapted 2026-11-14).
// Exif remains authoritative. We only ask the installed Windows property
// handler for missing fields after finding a bounded Adobe XMP packet.
#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>
#include <cmath>
#include <cstdio>
#include <memory>
#include "image_io.hpp"

#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <shobjidl.h>
#include <propvarutil.h>
#endif

namespace spkhost::png_xmp {

constexpr size_t kMaxPacketBytes = 1024 * 1024;

class PacketGate {
    size_t bytes_ = 0, packets_ = 0;
    bool found_ = false, safe_ = true;
public:
    void observe(const uint8_t* type, const uint8_t* data, size_t size) {
        const bool international = std::memcmp(type, "iTXt", 4) == 0;
        if (!international && std::memcmp(type, "tEXt", 4) != 0) return;
        constexpr char keyword[] = "XML:com.adobe.xmp";
        if (size < sizeof(keyword) || std::memcmp(data, keyword, sizeof(keyword)) != 0) return;
        if (++packets_ > 8 || size > kMaxPacketBytes || bytes_ > kMaxPacketBytes - size) { safe_ = false; return; }
        bytes_ += size;
        size_t at = sizeof(keyword);
        if (international) {
            // Adobe's PNG XMP packet is uncompressed UTF-8. Do not inflate
            // arbitrary text or let a compressed packet evade our size cap.
            if (size - at < 2 || data[at] != 0 || data[at + 1] != 0) { safe_ = false; return; }
            at += 2;
            for (int field = 0; field < 2; ++field) {
                while (at < size && data[at]) ++at; // language / translated keyword
                if (at == size) { safe_ = false; return; }
                ++at;
            }
        }
        if (at == size || std::memchr(data + at, 0, size - at)) { safe_ = false; return; }
        found_ = true;
    }
    bool should_query() const { return found_ && safe_; }
};

#ifdef _WIN32
struct Apartment {
    HRESULT status = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
    ~Apartment() { if (SUCCEEDED(status)) CoUninitialize(); }
    bool available() const { return SUCCEEDED(status) || status == RPC_E_CHANGED_MODE; }
};

struct Property {
    PROPVARIANT value{};
    ~Property() { PropVariantClear(&value); }
    bool read(IPropertyStore& store, const wchar_t* name) {
        PropVariantClear(&value);
        PROPERTYKEY key{};
        return SUCCEEDED(PSGetPropertyKeyFromName(name, &key)) && SUCCEEDED(store.GetValue(key, &value))
            && value.vt != VT_EMPTY && value.vt != VT_NULL;
    }
};

inline void fill_missing(const std::filesystem::path& path, Metadata& meta) {
    Apartment apartment;
    if (!apartment.available()) return;
    std::error_code error;
    const auto absolute = std::filesystem::absolute(path, error);
    if (error) return;
    IPropertyStore* raw = nullptr;
    // No writes and no filesystem-date fallback: only the file handler's
    // photographic properties can supply these fields.
    if (FAILED(SHGetPropertyStoreFromParsingName(absolute.c_str(), nullptr, GPS_HANDLERPROPERTIESONLY,
                                               IID_PPV_ARGS(&raw))) || !raw) return;
    const auto release = [](IPropertyStore* store) { store->Release(); };
    const std::unique_ptr<IPropertyStore, decltype(release)> store(raw, release);
    if (meta.datetime_original.empty()) {
        Property date;
        SYSTEMTIME utc{}, local{};
        if (date.read(*store, L"System.Photo.DateTaken") && date.value.vt == VT_FILETIME
            && FileTimeToSystemTime(&date.value.filetime, &utc)
            && SystemTimeToTzSpecificLocalTime(nullptr, &utc, &local)
            && local.wYear > 1800 && local.wYear <= 9999) {
            // Match Explorer's local wall clock. The Shell exposes UTC
            // FILETIME; the app's existing date-back contract has no zone.
            char text[32];
            std::snprintf(text, sizeof(text), "%04u:%02u:%02u %02u:%02u:%02u",
                unsigned(local.wYear), unsigned(local.wMonth), unsigned(local.wDay),
                unsigned(local.wHour), unsigned(local.wMinute), unsigned(local.wSecond));
            meta.datetime_original = text;
        }
    }
    const auto fill_number = [&](std::optional<double>& field, const wchar_t* name, bool positive = true) {
        if (field) return;
        Property property;
        double value = 0;
        if (property.read(*store, name) && SUCCEEDED(PropVariantToDouble(property.value, &value))
            && std::isfinite(value) && (!positive || value > 0)) field = value;
    };
    fill_number(meta.shutter_s, L"System.Photo.ExposureTime");
    fill_number(meta.aperture, L"System.Photo.FNumber");
    fill_number(meta.iso, L"System.Photo.ISOSpeed");
    fill_number(meta.focal_mm, L"System.Photo.FocalLength");
    fill_number(meta.focal_35mm, L"System.Photo.FocalLengthInFilm");
    fill_number(meta.exposure_program, L"System.Photo.ExposureProgram");
    fill_number(meta.exposure_bias_ev, L"System.Photo.ExposureBias", false);
}
#endif

} // namespace spkhost::png_xmp
