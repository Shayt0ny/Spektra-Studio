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
    }
    return result;
}

}  // namespace spk::io
