// A known white must produce a neutral patch at the RAW boundary, before film.
#include "white_balance.hpp"
#include "io/raw_decoder.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <filesystem>
#include <iostream>
#include <stdexcept>

namespace {
using spk::io::DecodedRaw;
using RGB = std::array<double, 3>;

RGB center(const DecodedRaw& raw) {
    RGB rgb{};
    size_t n = 0;
    for (unsigned y = raw.height/4; y < 3*raw.height/4; ++y)
        for (unsigned x = raw.width/4; x < 3*raw.width/4; ++x) {
            for (int c = 0; c < 3; ++c) rgb[c] += raw.rgb[(y*raw.width+x)*3+c];
            ++n;
        }
    for (double& v : rgb) v /= n;
    if (!(rgb[1] > .01)) throw std::runtime_error("empty grey patch");
    return rgb;
}

double warmth(const RGB& p) { return (p[0] - p[2]) / p[1]; }
double magenta(const RGB& p) { return (p[0] + p[2]) / (2 * p[1]) - 1; }

bool check(const std::filesystem::path& path, bool headroom, double target, double tint) {
    std::string error;
    auto decode = [&](const std::array<float, 4>* gains) {
        DecodedRaw out;
        bool ok = headroom ? spk::io::decode_raw_headroom(path, gains, out, error)
                           : spk::io::decode_raw_compatible(path, gains, out, error);
        if (!ok) throw std::runtime_error(error);
        if (!out.width || !out.height || out.rgb.size() != size_t(out.width)*out.height*3)
            throw std::runtime_error("bad frame dimensions");
        for (float v : out.rgb)
            if (!std::isfinite(v)) throw std::runtime_error("non-finite RAW sample");
        return out;
    };
    const auto shot = decode(nullptr);
    const auto& meta = shot.metadata;
    // MI 9 used to map 6500 K / 0 back to 5575 K / +10.4 even though
    // changing Kelvin still changed the pixels in the expected direction.
    for (double requested : {6150., 6500.}) {
        double recovered = 0, offset = 0;
        std::array<float, 4> gains;
        if (!spkhost::multipliers_for(meta.wb_calibration, requested, 0, gains, error) ||
            !spkhost::as_shot_temperature_tint(meta.wb_calibration, gains.data(), recovered, offset) ||
            std::abs(recovered - requested) > 1 || std::abs(offset) > .1)
            throw std::runtime_error("daylight gains did not recover the requested white");
    }
    auto custom = [&](double t, double g) {
        std::array<float, 4> gains;
        if (!spkhost::multipliers_for(meta.wb_calibration, t, g, gains, error))
            throw std::runtime_error(error);
        return decode(&gains);
    };
    double t = 0, g = 0, pt = 0, pg = 0;
    const bool readout = spkhost::as_shot_temperature_tint(meta.wb_calibration,
        meta.camera_whitebalance.data(), t, g) && std::abs(t - target) < 1 && std::abs(g - tint) < .1;
    const bool pick = spkhost::neutral_temperature_tint(meta, center(shot), pt, pg, error) &&
                      std::abs(pt - target) < 30 && std::abs(pg - tint) < .5;
    const auto manual = custom(target, tint);
    const auto patch = center(manual);
    const auto [lo, hi] = std::minmax_element(patch.begin(), patch.end());
    const double spread = (*hi - *lo) / patch[1];
    if (manual.width != shot.width || manual.height != shot.height)
        throw std::runtime_error("white balance resized the frame");
    float max_diff = 0;
    for (size_t i = 0; i < shot.rgb.size(); ++i)
        max_diff = std::max(max_diff, std::abs(shot.rgb[i] - manual.rgb[i]));
    const bool kelvin = warmth(center(custom(5500, 0))) < warmth(center(custom(6150, 0)));
    const bool offset = magenta(center(custom(target, tint-20))) < magenta(center(custom(target, tint+20)));
    const bool reset = shot.rgb == decode(nullptr).rgb;
    std::cout << path.string() << (headroom ? " headroom" : " compatible16")
              << " As Shot=" << t << "/" << g << " pick=" << pt << "/" << pg
              << " spread=" << spread << " max_diff=" << max_diff
              << " Kelvin=" << kelvin << " tint=" << offset << " reset=" << reset << '\n';
    return readout && pick && spread < .01 && max_diff < .0001 && kelvin && offset && reset;
}
}  // namespace

int main(int argc, char** argv) {
    if (argc < 4 || (argc-1) % 3) return 2;
    int failures = 0;
    for (int i = 1; i < argc; i += 3)
        for (bool headroom : {false, true}) {
            try {
                if (!check(argv[i], headroom, std::stod(argv[i+1]), std::stod(argv[i+2]))) ++failures;
            } catch (const std::exception& e) {
                std::cerr << argv[i] << ": " << e.what() << '\n';
                ++failures;
            }
        }
    std::cout << failures << " failed RAW white balance cases\n";
    return failures ? 1 : 0;
}
