#pragma once

#include "raw_decoder.hpp"
#include <libraw/libraw.h>
#include <algorithm>
#include <cmath>

namespace spk::io {

// Share the same singularity test in both directions, including when two
// individually valid endpoints interpolate to a degenerate matrix.
inline double calibration_determinant(const double m[9]) {
    double peak = 0;
    for (int i = 0; i < 9; ++i) {
        if (!std::isfinite(m[i])) return 0;
        peak = std::max(peak, std::abs(m[i]));
    }
    const double det = m[0] * (m[4]*m[8] - m[5]*m[7])
                     - m[1] * (m[3]*m[8] - m[5]*m[6])
                     + m[2] * (m[3]*m[7] - m[4]*m[6]);
    return std::isfinite(det) && std::abs(det) > 1e-12 * std::max(1., peak*peak*peak) ? det : 0;
}

namespace detail {

// CalibrationIlluminant codes and nominal temperatures used by the DNG SDK.
inline double illuminant_kelvin(unsigned code) {
    switch (code) {
        case 3: case 17: return 2850;
        case 24: return 3200;
        case 23: return 5000;
        case 1: case 4: case 9: case 18: case 20: return 5500;
        case 10: case 19: case 21: return 6500;
        case 11: case 22: return 7500;
        case 12: return 6400;
        case 13: return 5050;
        case 2: case 14: return 4150;
        case 15: return 3525;
        case 16: return 2925;
        default: return 0;
    }
}

inline bool dng_matrix(const libraw_colordata_t& color, int index,
                       WhiteBalanceCalibration::Matrix& out) {
    const auto& profile = color.dng_color[index];
    // LibRaw 0.22 copies the tag values from the selected IFD but does not
    // always copy parsedfields. An absent CameraCalibration is all zero here.
    bool calibrated = false;
    for (int r = 0; r < 3; ++r)
        for (int c = 0; c < 3; ++c)
            calibrated |= profile.calibration[r][c] != 0;
    WhiteBalanceCalibration::Matrix m{};
    for (int r = 0; r < 3; ++r) {
        const double balance = color.dng_levels.analogbalance[r];  // defaults to 1
        if (!(balance > 0) || !std::isfinite(balance)) return false;
        for (int c = 0; c < 3; ++c)
            for (int k = 0; k < 3; ++k) {
                const double cc = calibrated ? profile.calibration[r][k] : double(r == k);
                m[3*r+c] += balance * cc * profile.colormatrix[k][c];
            }
    }
    if (!calibration_determinant(m.data())) return false;
    out = m;
    return true;
}

// Some Xiaomi DNGs report the neutral in reference-camera coordinates.
// Probe fixed whites, never the user's slider setting or image pixels. The
// normal DNG mapping must show the blue-gain reversal AND a large excess of
// both red and blue relative to the shot. Require the proposed mapping to
// restore the slope and agree with the shot near at least one probe.
inline void check_xiaomi_white(const libraw_iparams_t& id, const libraw_colordata_t& color,
                               WhiteBalanceCalibration& cal) {
    if (id.maker_index != LIBRAW_CAMERAMAKER_Xiaomi || !id.filters ||
        color.as_shot_wb_applied || color.OriginalRawFileName[0]) return;

    const int d = color.dng_color[0].illuminant == LIBRAW_WBI_D65 ? 0 : 1;
    const auto& day = color.dng_color[d];
    const auto& warm = color.dng_color[1-d];
    if (day.illuminant != LIBRAW_WBI_D65 || warm.illuminant != LIBRAW_WBI_Ill_A) return;
    const auto& shot = color.dng_levels.asshotneutral;
    WhiteBalanceCalibration::Matrix reference{};
    for (int r = 0; r < 3; ++r) {
        if (color.dng_levels.analogbalance[r] != 1 || !(shot[r] > 0) || !std::isfinite(shot[r])) return;
        const double scale = day.calibration[r][r];
        if (r == 1 ? scale != 1 : !(scale >= .50 && scale <= .70)) return;
        for (int c = 0; c < 3; ++c) {
            if (color.cam_xyz[r][c] != 0 || warm.calibration[r][c] != float(r == c) ||
                (r != c && day.calibration[r][c] != 0)) return;
            reference[3*r+c] = day.colormatrix[r][c];
        }
    }
    if (!calibration_determinant(reference.data())) return;

    auto& daylight = d == 0 ? cal.first : cal.second;
    const auto& tungsten = d == 0 ? cal.second : cal.first;
    // Robertson tint zero, XYZ normalized to Y=1 (host/white_balance.cpp).
    struct White { double kelvin, x, z; };
    constexpr White probes[] = {
        {4500, .9926010880, .7587724640}, {5000, .9814619955, .8624969052},
        {5500, .9752279271, .9586275249}, {6150, .9706501191, 1.0688912882},
        {6500, .9690723183, 1.1217921547}
    };
    struct Gains { double red, blue; };
    Gains prev{}, prev_fixed{}, start{}, start_fixed{};
    bool close_to_shot = false;
    for (const auto& p : probes) {
        const double w = (1/p.kelvin - 1/6500.) / (1/2850. - 1/6500.);
        auto gains = [&](auto m, Gains& out) {
            for (int i = 0; i < 9; ++i) m[i] += w * (tungsten[i] - m[i]);
            if (!calibration_determinant(m.data())) return false;
            double response[3];
            for (int r = 0; r < 3; ++r) {
                response[r] = (m[3*r]*p.x + m[3*r+1] + m[3*r+2]*p.z) / shot[r];
                if (!(response[r] > 0) || !std::isfinite(response[r])) return false;
            }
            out = {response[1]/response[0], response[1]/response[2]};
            return true;
        };
        Gains normal, fixed;
        if (!gains(daylight, normal) || !gains(reference, fixed)) return;
        if (p.kelvin > 4500 && (fixed.red <= prev_fixed.red || fixed.blue >= prev_fixed.blue)) return;
        if (std::max(std::abs(fixed.red - 1), std::abs(fixed.blue - 1)) < .12) close_to_shot = true;
        if (p.kelvin >= 5500) {
            if (normal.red <= 1.10 || normal.blue <= 1.10) return;
            if (p.kelvin == 5500) {
                start = normal;
                start_fixed = fixed;
            } else if (normal.red <= prev.red || normal.blue <= prev.blue) return;
        }
        prev = normal;
        prev_fixed = fixed;
    }
    if (close_to_shot && prev.blue > 1.01 * start.blue && prev_fixed.blue < .96 * start_fixed.blue)
        daylight = reference;
}

}  // namespace detail

inline WhiteBalanceCalibration white_balance_calibration(const libraw_iparams_t& id,
                                                        const libraw_colordata_t& color) {
    WhiteBalanceCalibration result;
    if (id.colors != 3) return result;
    for (int r = 0; r < 3; ++r)
        for (int c = 0; c < 3; ++c)
            result.first[3*r+c] = color.cam_xyz[r][c];
    // Preserve the established mapping for every camera with a native matrix.
    if (calibration_determinant(result.first.data())) return result;
    if (!id.dng_version) return {};
    result = {};
    if (!detail::dng_matrix(color, 0, result.first)) {
        if (!detail::dng_matrix(color, 1, result.first)) return {};
        return result;
    }
    const double k1 = detail::illuminant_kelvin(color.dng_color[0].illuminant);
    const double k2 = detail::illuminant_kelvin(color.dng_color[1].illuminant);
    if (k1 && k2 && k1 != k2 && detail::dng_matrix(color, 1, result.second)) {
        result.first_kelvin = k1;
        result.second_kelvin = k2;
        detail::check_xiaomi_white(id, color, result);
    }
    return result;
}

}  // namespace spk::io
