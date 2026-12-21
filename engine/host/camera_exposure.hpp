// Camera JPEG brightness is an optional reference for scene placement, never a
// film/profile adjustment or a replacement RAW decode. Inputs are bounded
// samples of the actual decoded base and a proven embedded JPEG.
#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>

namespace spkhost {
inline constexpr size_t kCameraReferenceSamples = 8192;
struct CameraExposureReference {
    bool available = false;
    double ev = 0, spread_ev = 0;
    size_t sample_count = 0;
    std::string reason;
};

// Stable invalidation token, not a security credential. The host supplies the
// file identity/mtime and the complete decode snapshot, without film params.
inline std::string camera_exposure_key(const std::string& identity, const std::string& decode,
                                       uint32_t width, uint32_t height) {
    uint64_t hash = 14695981039346656037ull;
    for (const auto& field : {identity, decode, std::to_string(width), std::to_string(height)}) {
        for (const unsigned char c : field) { hash ^= c; hash *= 1099511628211ull; }
        hash ^= 0xff; hash *= 1099511628211ull;
    }
    return "camera-reference-v1-" + std::to_string(hash);
}

inline CameraExposureReference estimate_camera_exposure(const std::vector<float>& scene_samples,
        uint32_t source_width, uint32_t source_height, const uint8_t* preview, size_t preview_bytes,
        uint32_t preview_width, uint32_t preview_height, bool source_clips_at_one,
        const std::vector<float>* before_tone = nullptr) {
    CameraExposureReference out;
    const auto refuse = [&](const char* reason) { out.reason = reason; return out; };
    const uint64_t source_pixels = uint64_t(source_width) * source_height;
    const uint64_t preview_pixels = uint64_t(preview_width) * preview_height;
    if (!source_width || !source_height || !preview || preview_width < 32 || preview_height < 32 ||
        preview_pixels > std::numeric_limits<size_t>::max() / 4 || preview_bytes < preview_pixels * 4)
        return refuse("The embedded camera JPEG is too small or incomplete for a brightness reference.");
    if (scene_samples.size() % 3 || scene_samples.size() / 3 != std::min<uint64_t>(source_pixels, kCameraReferenceSamples))
        return refuse("The current decoded RAW has no matching bounded source samples; reopen the photograph.");
    if (before_tone && before_tone->size() != scene_samples.size())
        return refuse("The current RAW clipping samples do not match its brightness samples.");
    // RAW active areas can differ slightly from the JPEG dimensions. A larger
    // ratio change means a crop/reference mismatch, not an exposure correction.
    const double aspect_ratio = (double(source_width) / source_height) / (double(preview_width) / preview_height);
    if (std::abs(std::log(aspect_ratio)) > std::log(1.025))
        return refuse("The camera JPEG and decoded RAW have different framing or aspect ratios.");
    const size_t count = scene_samples.size() / 3;
    if (count < 512) return refuse("Too few RAW samples are available for a reliable camera brightness reference.");
    std::vector<double> scene, camera, ratios;
    scene.reserve(count); camera.reserve(count); ratios.reserve(count);
    double sum_x = 0, sum_y = 0, sum_xx = 0, sum_yy = 0, sum_xy = 0;
    const auto linear = [](uint8_t code) {
        const double v = code / 255.;
        return v <= .04045 ? v / 12.92 : std::pow((v + .055) / 1.055, 2.4);
    };
    for (size_t i = 0; i < count; ++i) {
        const float* rgb = scene_samples.data() + 3 * i;
        const double y = .28804 * rgb[0] + .711874 * rgb[1] + .000086 * rgb[2];
        const double low = std::min({rgb[0], rgb[1], rgb[2]}), high = std::max({rgb[0], rgb[1], rgb[2]});
        const float* unclipped = before_tone ? before_tone->data() + 3 * i : rgb;
        const double source_max = std::max({unclipped[0], unclipped[1], unclipped[2]});
        if (!std::isfinite(y) || !std::isfinite(low) || !std::isfinite(high) || y <= 1e-6 || low < -1e-4 ||
            (source_clips_at_one && source_max >= .999)) continue;
        // Exactly the raw_samples() row-major positions. Pairing the JPEG at
        // these positions also lets us reject shifted/cropped photographs that
        // happen to have similar overall histograms.
        const uint64_t p = uint64_t((static_cast<long double>(2 * i + 1) * source_pixels) / (2 * count));
        const double u = (double(p % source_width) + .5) / source_width;
        const double v = (double(p / source_width) + .5) / source_height;
        if (u < .02 || u > .98 || v < .02 || v > .98) continue;
        const double px = u * preview_width - .5, py = v * preview_height - .5;
        const int x0 = int(std::floor(px)), y0 = int(std::floor(py));
        const double fx = px - x0, fy = py - y0;
        double camera_y = 0; bool clipped = false;
        for (int dy = 0; dy < 2; ++dy) for (int dx = 0; dx < 2; ++dx) {
            const uint32_t x = uint32_t(std::clamp(x0 + dx, 0, int(preview_width) - 1));
            const uint32_t yy = uint32_t(std::clamp(y0 + dy, 0, int(preview_height) - 1));
            const uint8_t* rgba = preview + (size_t(yy) * preview_width + x) * 4;
            clipped |= std::max({rgba[0], rgba[1], rgba[2]}) >= 250 ||
                       std::max({rgba[0], rgba[1], rgba[2]}) <= 8 || rgba[3] != 255;
            const double luma = .2126 * linear(rgba[0]) + .7152 * linear(rgba[1]) + .0722 * linear(rgba[2]);
            camera_y += luma * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy);
        }
        if (clipped || camera_y <= .004) continue;
        scene.push_back(y); camera.push_back(camera_y);
        const double xlog = std::log2(y), ylog = std::log2(camera_y);
        ratios.push_back(ylog - xlog);
        sum_x += xlog; sum_y += ylog; sum_xx += xlog * xlog; sum_yy += ylog * ylog; sum_xy += xlog * ylog;
    }
    out.sample_count = scene.size();
    if (out.sample_count < 512 || out.sample_count * 5 < count)
        return refuse("Too few unclipped middle-tone samples remain in the camera JPEG and RAW.");
    std::sort(scene.begin(), scene.end()); std::sort(camera.begin(), camera.end()); std::sort(ratios.begin(), ratios.end());
    const auto percentile = [](const std::vector<double>& values, double fraction) {
        const double at = (values.size() - 1) * fraction;
        const size_t lo = size_t(at), hi = std::min(lo + 1, values.size() - 1);
        return values[lo] + (values[hi] - values[lo]) * (at - lo);
    };
    if (std::log2(percentile(scene, .9) / percentile(scene, .1)) < .5)
        return refuse("The RAW has too little tonal variation to verify the camera brightness reference.");
    const double n = double(out.sample_count), vx = n * sum_xx - sum_x * sum_x, vy = n * sum_yy - sum_y * sum_y;
    const double correlation = vx > 1e-8 && vy > 1e-8 ? (n * sum_xy - sum_x * sum_y) / std::sqrt(vx * vy) : 0;
    if (!std::isfinite(correlation) || correlation < .7)
        return refuse("The camera JPEG does not align reliably with the decoded RAW; its crop or processing may differ.");
    std::array<double, 5> gains{};
    for (size_t i = 0; i < gains.size(); ++i) {
        const double q = .25 + .125 * i;
        gains[i] = std::log2(percentile(camera, q) / percentile(scene, q));
    }
    const auto limits = std::minmax_element(gains.begin(), gains.end());
    out.spread_ev = *limits.second - *limits.first;
    if (!std::isfinite(out.spread_ev) || out.spread_ev > .75 || percentile(ratios, .85) - percentile(ratios, .15) > 1.25)
        return refuse("The camera JPEG tone curve is not consistent enough for a single exposure reference.");
    std::sort(gains.begin(), gains.end()); out.ev = gains[gains.size() / 2];
    if (!std::isfinite(out.ev) || std::abs(out.ev) > 16)
        return refuse("The camera brightness reference would require an unsupported exposure change.");
    out.available = true;
    return out;
}
} // namespace spkhost
