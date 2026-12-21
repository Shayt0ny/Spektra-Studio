#pragma once
#include "params.hpp"
namespace spk {
inline const char* windows_unported_error(bool, bool, bool, bool, bool, bool = false) { return nullptr; }
inline const char* windows_unported_error(const Params&) { return nullptr; }
inline const char* windows_unported_delta_error(const Json&) { return nullptr; }
}
