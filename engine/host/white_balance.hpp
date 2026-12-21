// white_balance.hpp -- Temperature/Tint for RAW decode (PROTOCOL-REQUESTS R2).
//
// Kelvin and tint use the Adobe DNG SDK's definition (dng_temperature):
// Robertson's isotemperature lines in CIE 1960 uv, tint = -3000 x the signed
// distance from the Planckian locus along them (positive is magenta). That
// is the scale Lightroom, ACR and -- to the extent it is documented -- Core
// Image's CIRAWFilter use, so a value means roughly what it means on macOS.
//
// LibRaw's cam_xyz remains the primary mapping. For missing DNG entries,
// use the file's XYZ-to-camera calibration, interpolating in reciprocal
// Kelvin if two distinct illuminants are known. As Shot and neutral picking
// invert the same mapping used for the custom multipliers.
#pragma once

#include <array>
#include <string>

namespace spk::io { struct RawMetadata; struct WhiteBalanceCalibration; }

namespace spkhost {

void temperature_tint_to_xy(double temperature_k, double tint, double& x, double& y);
void xy_to_temperature_tint(double x, double y, double& temperature_k, double& tint);

bool as_shot_temperature_tint(const spk::io::WhiteBalanceCalibration&, const float cam_mul[4],
                              double& temperature_k, double& tint);
bool multipliers_for(const spk::io::WhiteBalanceCalibration&, double temperature_k, double tint, std::array<float, 4>& mul,
                     std::string& error);

// Undo only the source decoder's matrix and chosen WB on an unclipped neutral
// patch. No film/print/postprocess pixels are used.
bool neutral_temperature_tint(const spk::io::RawMetadata& metadata,
                              const std::array<double, 3>& linear_prophoto,
                              double& temperature_k, double& tint, std::string& error);

}  // namespace spkhost
