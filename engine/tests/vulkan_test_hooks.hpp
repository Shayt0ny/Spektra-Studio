// SPDX-License-Identifier: GPL-3.0-or-later
// Private test seam: exercise failure policy without resetting the user's GPU.
#pragma once
#include "gpu/gpu.hpp"
#include <string>

namespace spk::gpu {
bool test_latch_device_lost(Gpu* gpu, std::string& error);
}
