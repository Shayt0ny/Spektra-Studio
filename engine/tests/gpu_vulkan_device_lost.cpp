// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from SpektraLab 53299f734aa6aa7ee13f55c19b28494f1beb6dcb.
// A synthetic latch, not a TDR: after a device loss no new work may allocate,
// reuse buffers or touch the caller's readback. Cleanup must remain available.
#include "gpu/gpu.hpp"
#include "vulkan_test_hooks.hpp"

#include <cstdio>
#include <memory>
#include <string>
#include <thread>
#include <vector>

namespace {
using spk::gpu::Gpu;
struct Snapshot {
    size_t buffers, bytes, live, free, persistent;
    uint64_t allocations, reuses, persistent_allocations;
    bool operator==(const Snapshot&) const = default;
};
Snapshot take(Gpu* gpu) {
    const auto s = gpu->pool_stats();
    return {s.buffers, s.total_bytes, s.live_bytes, s.free_bytes, s.persistent_bytes,
            s.audit.allocations, s.audit.reuses, s.audit.persistent_allocations};
}
bool check(bool ok, const std::string& why) {
    if (!ok) std::fprintf(stderr, "device lost: %s\n", why.c_str());
    return ok;
}
}

int main(int argc, char** argv) {
    if (argc != 2) return 2;
    const std::string shaders = std::string(argv[1]) + "/vulkan";
    std::string error;
    std::unique_ptr<Gpu> gpu(Gpu::create_vulkan(shaders, error));
    if (!check(bool(gpu), error)) return 1;
    std::printf("Vulkan device: %s\n", gpu->device_name().c_str());
    constexpr size_t bytes = 64 * 1024;
    const std::vector<uint32_t> payload(bytes / 4, 0x5a5a5a5au);
    const std::vector<double> doubles(bytes / 4, .5);
    auto src = gpu->upload(payload.data(), bytes, error);
    auto dst = gpu->alloc(bytes, error);
    auto persistent = gpu->upload_persistent(payload.data(), bytes, error);
    auto idle = gpu->alloc(bytes, error);
    if (!check(src && dst && persistent && idle && gpu->flush(error), error)) return 1;
    idle.reset(); // A post-loss allocation must not even reuse this free block.
    const Snapshot before = take(gpu.get());
    if (!check(spk::gpu::test_latch_device_lost(gpu.get(), error), error)) return 1;
    std::string first;
    size_t refused = 0;
    auto rejects = [&](const char* name, auto&& operation) {
        std::string diagnosis;
        if (operation(diagnosis)) return check(false, std::string("accepted ") + name);
        if (diagnosis.empty()) return check(false, std::string("no diagnosis for ") + name);
        if (first.empty()) first = diagnosis;
        if (diagnosis != first) return check(false, std::string("diagnosis changed for ") + name);
        ++refused;
        return true;
    };
    if (!rejects("alloc", [&](auto& e) { return bool(gpu->alloc(bytes, e)); }) ||
        !rejects("zero fill", [&](auto& e) { return bool(gpu->alloc_zeroed(bytes, e)); }) ||
        !rejects("persistent alloc", [&](auto& e) { return bool(gpu->alloc_persistent(bytes, e)); }) ||
        !rejects("file-backed alloc", [&](auto& e) { return bool(gpu->alloc_file_backed(bytes, e)); }) ||
        !rejects("upload", [&](auto& e) { return bool(gpu->upload(payload.data(), bytes, e)); }) ||
        !rejects("persistent upload", [&](auto& e) { return bool(gpu->upload_persistent(payload.data(), bytes, e)); }) ||
        !rejects("float upload", [&](auto& e) { return bool(gpu->upload_f32(doubles.data(), doubles.size(), e)); }) ||
        !rejects("persistent float upload", [&](auto& e) { return bool(gpu->upload_persistent_f32(doubles.data(), doubles.size(), e)); }) ||
        !rejects("copy", [&](auto& e) { return gpu->copy(dst.get(), 0, src.get(), 0, bytes, e); }) ||
        !rejects("dispatch", [&](auto& e) {
            const uint32_t n[] = {1};
            return gpu->dispatch("spk_mul", {spk::gpu::Arg::buf(src), spk::gpu::Arg::buf(src),
                spk::gpu::Arg::inline_bytes(n, 1), spk::gpu::Arg::buf(dst)}, 1, e);
        }) ||
        !rejects("flush", [&](auto& e) { return gpu->flush(e); }) ||
        !rejects("math check", [&](auto& e) { return gpu->check_math_mode(e); }) ||
        !rejects("result texture", [&](auto& e) { return gpu->texture(src.get(), 128, 128, 128, e) != nullptr; })) return 1;
    std::vector<uint32_t> host(bytes / 4, 0xa5a5a5a5u);
    const auto untouched = host;
    if (!rejects("readback", [&](auto& e) { return gpu->read(src.get(), 0, host.data(), bytes, e); }) ||
        !check(host == untouched, "refused readback changed host memory") ||
        !check(!gpu->try_promote_persistent(dst.get(), bytes), "promoted a buffer after loss")) return 1;

    // All callers after publication see one diagnosis, not racing allocations.
    std::vector<int> concurrent(8);
    std::vector<std::thread> threads;
    for (size_t i = 0; i < concurrent.size(); ++i) threads.emplace_back([&, i] {
        std::string e;
        concurrent[i] = !gpu->alloc(bytes, e) && e == first;
    });
    for (auto& thread : threads) thread.join();
    for (int ok : concurrent) if (!check(ok, "concurrent caller accepted work or lost diagnosis")) return 1;
    if (!check(spk::gpu::test_latch_device_lost(gpu.get(), error), error) ||
        !rejects("repeat loss", [&](auto& e) { return gpu->flush(e); }) ||
        !check(first.find("device was lost") != std::string::npos, "diagnosis does not name device loss") ||
        !check(take(gpu.get()) == before, "refused work changed buffer pool")) return 1;
    src.reset(); dst.reset(); persistent.reset();
    gpu->trim_pool(0);
    const auto after = take(gpu.get());
    if (!check(after.buffers == 0 && after.bytes == 0 && after.persistent == 0,
               "cleanup after loss did not release all buffers")) return 1;
    gpu.reset();

    // The failure belongs to the backend instance; recreating it can recover.
    gpu.reset(Gpu::create_vulkan(shaders, error));
    if (!check(bool(gpu), error)) return 1;
    auto fresh = gpu->upload(payload.data(), bytes, error);
    if (!check(fresh && gpu->read(fresh.get(), 0, host.data(), bytes, error) && host == payload,
               "new backend did not recover: " + error)) return 1;
    fresh.reset(); gpu->trim_pool(0);
    std::printf("device lost: %zu operations refused; concurrent callers, cleanup and recreation passed\n", refused);
}
