# Windows GPU export revision · 2026-11-06

GPU acceleration defaults to On for new/missing/invalid settings. Explicit
Off/Automatic choices remain saved. Automatic/On share the selected preview host for full-resolution export,
proof and Cineon output. CPU binary64 still prepares measured curves, colour
matrices and setup tables. GPU image kernels use FP32, including the existing
compensated spectral integral and precision/AMD acceptance checks. This is
not full-chain FP64. Off and GPU initialization/acceptance failure retain the
native CPU FP64 path. Material profiles, effect strengths and image dimensions
are unchanged. The explicit Windows agent CPU reference path is retained.

Since 2026-11-22, runtime device-memory allocation failures also recover on
native CPU FP64. The GPU process is reaped before CPU startup, then complete
frozen export/proof requests replay once at their original resolution. See
`desktop/HOST-PROTOCOL.md`, "Runtime device-memory recovery". CPU mode persists
for this session until an explicit renderer selection; the saved preference
is retained. This does not alter the material model or promise FP32/FP64 bit
identity.

The app no longer starts a second CPU process for every export or strips the
current host's session ID. Frozen source/decode/params/adjustments/geometry
remain authoritative; matching full decodes, negatives and prints are reused.
Cancellation and diagnostics now address the same shared worker.

## Why output-only acceleration was insufficient

User-supplied DSC09568.ARW decodes to 9984 × 6656 (66,453,504 pixels). Tests
used Portra 400/Portra Endura, AE and glare off, standard grain and halation,
shadows 25/highlights -20/vibrance 15/chroma reduction 50, uncompressed sRGB
TIFF16 at full resolution. The original file was read only; all generated
outputs are in the ignored local build directory and excluded from packages.

| Path | Total host call | Physical film/paper | Postprocess | TIFF encode/write |
|---|---:|---:|---:|---:|
| Full CPU FP64 | 152.02 s | 110.99 s | 37.55 s | 0.090 s |
| CPU physical + GPU output | 114.77 s | 111.02 s | 0.046 s | 0.085 s |
| CPU setup + GPU image processing | 4.12 s | 0.865 s | 0.036 s | 0.085 s |

CPU spectral integration alone cost about 64.9 s; scanner gamut compression
17.9 s, grain 9.7 s and halation 5.5 s. Moving just the final output could not
solve the dominant physical cost. The user selected CPU preparation + GPU
render/output after seeing this distinction.

These are individual local observations on an RTX 5070 with other background
processes, not an exclusive benchmark or a promise for other recipes, formats
or hardware. Full host calls include decode/open and file output; they do not
measure dialog interaction. A later GPU colour-only run overlapped a CPU
reference run and took 5.19 s, so it is not a speed comparison.

## Precision checks

Disabling both grain and glare for the same full-resolution source gives
199,360,512 compared RGB16 channel values: maximum CPU/GPU difference 11
codes, mean 0.02405 codes, RMS 0.24831 codes, with no value over 16 codes.
These are output code differences, not Delta E or proof of all-profile parity.

With standard grain enabled, CPU/GPU mean difference was 0.03472 codes and
RMS 2.15171 codes, but isolated differences reached 5150 codes (0.00285% of
channels exceeded 64 codes). Density-dependent random sampling is sensitive
to FP32/FP64 differences. Random-texture pixel identity is not claimed.

The optional CPU-physical/GPU-output path crosses the pre-existing RGBA16
print boundary exactly, in bounded 8 MiB chunks. The full-frame difference
from all-CPU output was at most 2 codes, mean 0.00966. An exhaustive-code,
multi-chunk native test also verifies exact print preservation, independent
GPU crop/turn/grade agreement and transfer cancellation. Explicit CPU mode
defaults to CPU output; GPU output is opt-in there and reports actual device,
transfer bytes/time and any deterministic CPU fallback. No shader compiler,
Python or Mesa driver is required for CPU fallback.

## Checks

The real-host hybrid regression failed on the old default CPU-output behavior
before implementation. Hardware output, Off and invalid-device fallbacks,
crop/rotation, cached print reuse and proof generation pass after repair.
The no-film exposure test had a stale gamma-2.2 oracle; its existing failure
was reproduced, then the oracle was corrected to the documented ProPhoto
1.8/toe transfer function using known linear input. The three-code tolerance
was retained; no production colour code was changed for that test.

CPU precision tests and upstream reference validation remain applicable to
explicit CPU FP64, not a claim that GPU calculations become binary64.
Raw local reports live under `build/hybrid-export/`.

Integration gates: 697 frontend tests passed (one optional real-host test
skipped), 36 release Rust tests passed (one optional test ignored), and all
62 configured native/host CTests passed. Type checks and the changed UI file's
lint gate passed. The standalone shared-GPU host regression also verifies
same-session preview/export/proof cache reuse and accurate CPU colour-output
device reporting.

The independently packaged real Windows window opened the supplied ARW,
displayed its rendered frame, and wrote a 9984×6656 ProPhoto TIFF16 into an
owned test folder. With the full print already cached by preview/proof,
export took 259 ms in the UI log (244.8 ms host call). That UI recipe used
Portra 400/Supra Endura with the current saved settings, so its cached time
is not interchangeable with the cold Portra Endura benchmark above.
The portable executable embeds the frontend; it needs no development server.

The subsequent low-memory revision retires the current session's redundant
CPU RAW decode cache before full export/proof, preserving engine pixels and
recipes. Same-image 4 GiB job success, pixel identity and Intel full-frame
checks: `WINDOWS_GPU_EXPORT_LOW_MEMORY.md`.
