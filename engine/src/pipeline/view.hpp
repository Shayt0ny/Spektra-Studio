// Internal desktop view/export boundary. The public C result keeps its CPU
// ownership contract; this path retains the print on the device until the final
// display/file pixels are read once. Not part of the public engine ABI.
#pragma once
#include <cstddef>
#include <array>
#include <cstdint>
#include <string>
#include <vector>
#include <functional>
#include <optional>
#include "json.hpp"
#include "spektrafilm/spk_engine.h"

namespace spk::view {
bool scene_layers_match(spk_session* session,const std::string& stamp);
// Desktop destination mapping preserves ordinary chroma, then rolls off near
// the target boundary. This is output policy, not the physical pipeline's
// default or a change to measured materials. All display/file callers share
// it; an already rendered file/proof must never pass through it twice.
inline constexpr char kOutputGamutPolicy[] =
    "{\"lightness_compression_active\":false,\"knee\":[0.7,0.995,6]}";
// Diagnostics only: a separate CPU engine without mutating process device
// preferences or switching any editor session to a different executor.
spk_engine* create_cpu_engine(const char* resources);
// Internal temporary RAW interaction input. Public spk_open remains native.
// Only live/source display is legal until the host replaces this handle with
// a canonical full decode. Native shape owns physical scales/output metadata.
spk_session* open_preview(spk_engine* engine,const spk_image* image,
                          uint32_t native_width,uint32_t native_height,
                          const char* params_delta_json,char** out_json);
bool temporary_preview(spk_session* session);
// Read-only style thumbnails: sample only a bounded RGB plane from the
// canonical decoded source, then own a private temporary session. No parent
// params, negative, print or RNG state is reused or changed. Caller releases.
// Sampling is bilinear thumbnail feedback, never a proof/export substitute.
spk_session* fork_preview(spk_session* source, uint32_t long_edge,
                          const char* params_delta_json, char** out_json,
                          std::string& error);
struct Request {
    std::array<double,9> watermark_matrix{1,0,0,0,1,0,0,0,1};
    std::optional<uint32_t> stochastic_seed;
    std::string tier = "full";
    Json adjustments = Json::object();
    Json geometry = Json::object();
    Json pair; // optional frozen per-hole print/grade layers and normalized source gates
    uint32_t long_edge = 0;  // after crop; zero retains native output size
    std::string target_space = "sRGB";
    bool export_intent = false; // explicit file/proof intent; render also maps SDR display chroma
    bool cpu_output = false; // explicit final colour/quantisation choice; never a CPU film fallback
    std::function<bool()> cancelled; // host cancellation during bounded CPU output tiles
    std::function<void(double,const char*)> progress; // estimated work stages, never elapsed-time percentage
    bool rgba16 = false;
    uint32_t output_channels = 4; // 3: encoder RGB; 4: display/public-style RGBA
    // A proof runs the exact file-size chain above before quantising to its
    // chosen depth, then downsamples on the GPU and converts for the display.
    // Zero disables proofing. The proof itself always returns RGBA8.
    uint32_t proof_long_edge = 0;
    std::string proof_display = "sRGB";
    bool cineon = false; // dedicated untagged DI: no Post-Dev or RGB output transform
    // Per-request source choice, not an engine parameter. Cineon rejects it.
    // The resident decode is graded/cropped normally; film caches stay intact.
    bool no_film = false;
    double film_strength = 1.0; // view blend, never a measured material parameter
    bool finish_grain = true; // internal A/B switch; not a transport field
    bool instant_paper = true; // false only for editing photo framing
    std::string instant_stock; // set from the loaded profile, never caller-selected
    std::array<float,9> instant_palette{}; // linear ProPhoto, engine-converted sRGB pen colours
    std::string material_stock; // trusted loaded research stock, never request-selected
    double material_mm_per_pixel=0; // current tier, rebuilt even on cached prints
};
struct Result {
    // Physical processing remains on the session device. These describe the
    // actual postprocess device, including a recoverable hardware fallback.
    std::string output_processor, output_device, output_fallback;
    size_t transfer_bytes = 0;
    double transfer_ms = 0;
    uint32_t width = 0, height = 0, source_width = 0, source_height = 0;
    // Tightly packed RGB/RGBA, 8-bit or little-endian 16-bit as requested.
    // No row padding or trailing GPU word padding is exposed to the caller.
    std::vector<uint8_t> pixels;
    bool print_cached = false;
    double print_ms = 0, post_ms = 0, readback_ms = 0;
    uint32_t file_width = 0, file_height = 0;
    uint32_t moved_pixels = 0, clipped_pixels = 0, outside_pixels = 0;
    std::vector<uint8_t> preview_rgb; // dedicated DI's reduced sRGB second TIFF page
    uint32_t preview_width = 0, preview_height = 0;
};
bool render(spk_session* session, const Request& request, Result& result, std::string& error);
// Current decoded source, before the film. No embedded camera JPEG and no
// display-space reinterpretation. The source stays resident on the device.
bool render_source(spk_session* session, uint32_t long_edge, const std::string& display,
                   Result& result, std::string& error, bool rgba16 = false);
struct SourceSample {
    std::array<double, 3> mean{}, minimum{}, maximum{};
    uint32_t samples = 0;
};
bool sample_source(spk_session* session, double x, double y, SourceSample& result, std::string& error);
// Host-worker safe point: release unused device scratch and transfer staging,
// without invalidating any source, negative or finished print. Returns only
// device-pool bytes (staging has its own Vulkan diagnostic accounting).
size_t trim_idle_memory(spk_engine* engine);

// Desktop batch residency only: preserve exact source/negative/print bytes on
// temporary disk storage while a different image uses the GPU. The session,
// parameters and pipeline RNG remain alive. No public C ABI entry is added.
// A host must resume before calling any source-touching public C operation;
// render() does so itself. A failed resume leaves the disk copy intact.
bool suspended(spk_session* session);
bool suspend(spk_session* session, std::string& error);
bool resume(spk_session* session, std::string& error);
}
