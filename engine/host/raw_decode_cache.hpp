// One bounded, worker-owned immutable RAW base; never an image/recipe authority.
#pragma once
#include "image_io.hpp"
#include <algorithm>
#include <cmath>
#include <limits>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <sys/stat.h>
#endif
namespace spkhost {
inline std::string raw_base_key(const std::filesystem::path& path,const DecodeOptions& d) {
    std::error_code ec;
    const auto canonical=std::filesystem::canonical(path,ec);if(ec)return {};
    const auto size=std::filesystem::file_size(canonical,ec);if(ec)return {};
    const auto stamp=std::filesystem::last_write_time(canonical,ec);if(ec)return {};
    std::string identity;
#ifdef _WIN32
    HANDLE file=CreateFileW(canonical.c_str(),FILE_READ_ATTRIBUTES,FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE,nullptr,OPEN_EXISTING,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(file==INVALID_HANDLE_VALUE)return {};
    BY_HANDLE_FILE_INFORMATION info{};const bool ok=GetFileInformationByHandle(file,&info)!=0;CloseHandle(file);if(!ok)return {};
    identity=std::to_string(info.dwVolumeSerialNumber)+":"+std::to_string(info.nFileIndexHigh)+":"+std::to_string(info.nFileIndexLow);
#else
    struct stat st{};if(::stat(canonical.c_str(),&st)!=0)return {};
    identity=std::to_string(st.st_dev)+":"+std::to_string(st.st_ino);
#endif
    spk::Json key=spk::Json::object();
    const auto u8=canonical.generic_u8string();key.set("path",spk::Json(std::string(u8.begin(),u8.end())));
    key.set("identity",spk::Json(identity));key.set("size",spk::Json(std::to_string(size)));
    key.set("mtime",spk::Json(std::to_string(stamp.time_since_epoch().count())));
    key.set("mode",spk::Json(d.raw_mode));key.set("decoder",spk::Json(d.raw_decoder));
    key.set("temperature",d.temperature_k?spk::Json(*d.temperature_k):spk::Json());
    key.set("tint",d.tint?spk::Json(*d.tint):spk::Json());
    key.set("lens",spk::Json(d.lens_correction));key.set("lens_profile",d.lens_profile);
    // Camera profile / raw_tone are applied after this base. All other
    // DecodeOptions above participate, including inactive frozen lens data.
    return key.dump();
}
struct RawDecodeCache {
    static constexpr size_t max_bytes=size_t(768)<<20;
    std::string key;
    std::string owner_session;
    FloatImage frame;
    FloatImage preview;
    uint32_t preview_edge=0;
    Probe probe;
    uint64_t decode_count=0;
    uint64_t hit_count=0,miss_count=0;
    void clear(){key.clear();owner_session.clear();frame=FloatImage{};preview=FloatImage{};preview_edge=0;probe=Probe{};}
    // Export owns a canonical engine source already. The CPU base is only a
    // redecode accelerator, not an input authority; do not overlap its large
    // duplicate with film/paper scratch. Never evict another editor's base.
    size_t release_for_export(const std::string& session){
        if(owner_session!=session)return 0;
        const size_t bytes=(frame.rgb.size()+preview.rgb.size())*sizeof(float);
        clear();return bytes;
    }
    bool matches(const std::string& wanted)const{return !wanted.empty()&&key==wanted&&!frame.rgb.empty();}
    bool store(const std::string& wanted,FloatImage&& image,const Probe& metadata){
        if(wanted.empty()||!image.raw_metadata||image.rgb.size()>max_bytes/sizeof(float))return false;
        key=wanted;frame=std::move(image);preview=FloatImage{};preview_edge=0;probe=metadata;return true;
    }
    const FloatImage& base_at(uint32_t edge);
};
// Area average of the already demosaiced linear base. This is temporary
// interaction only: nonlinear DCP/tone after averaging is not the final chain.
inline FloatImage raw_preview_base(const FloatImage& full,uint32_t edge){
    if(!edge||std::max(full.width,full.height)<=edge)return full;
    FloatImage out;out.raw_metadata=full.raw_metadata;
    const double scale=double(edge)/std::max(full.width,full.height);
    out.width=std::max(1u,uint32_t(std::lround(full.width*scale)));
    out.height=std::max(1u,uint32_t(std::lround(full.height*scale)));
    out.rgb.resize(size_t(out.width)*out.height*3);
    for(uint32_t y=0;y<out.height;++y)for(uint32_t x=0;x<out.width;++x){
        const double x0=double(x)*full.width/out.width,x1=double(x+1)*full.width/out.width;
        const double y0=double(y)*full.height/out.height,y1=double(y+1)*full.height/out.height;
        double sum[3]={};
        for(uint32_t sy=uint32_t(y0);sy<std::min(full.height,uint32_t(std::ceil(y1)));++sy){
            const double wy=std::min(y1,double(sy+1))-std::max(y0,double(sy));
            for(uint32_t sx=uint32_t(x0);sx<std::min(full.width,uint32_t(std::ceil(x1)));++sx){
                const double weight=wy*(std::min(x1,double(sx+1))-std::max(x0,double(sx)));
                for(size_t c=0;c<3;++c)sum[c]+=full.rgb[(size_t(sy)*full.width+sx)*3+c]*weight;
            }
        }
        for(size_t c=0;c<3;++c)out.rgb[(size_t(y)*out.width+x)*3+c]=float(sum[c]/((x1-x0)*(y1-y0)));
    }
    return out;
}
inline const FloatImage& RawDecodeCache::base_at(uint32_t edge){
    if(!edge||std::max(frame.width,frame.height)<=edge)return frame;
    const double scale=double(edge)/std::max(frame.width,frame.height);
    const size_t count=size_t(std::max(1.,std::round(frame.width*scale)))*size_t(std::max(1.,std::round(frame.height*scale)))*3;
    if(count>max_bytes/sizeof(float)-frame.rgb.size())return frame;
    if(preview_edge!=edge){preview=FloatImage{};preview=raw_preview_base(frame,edge);preview_edge=edge;}
    return preview;
}
}
