# Windows CPU rendering and optional GPU preview · 1.1.0

**Historical comparison build:** the revised application now uses native CPU
FP64 without Mesa. See [WINDOWS_CPU_FP64.md](WINDOWS_CPU_FP64.md). The sections
below document the retained earlier FP32 binaries and their original checks.

## Processing policy

Import/RAW decode stays on the CPU. Final image export and its proof calculate
the complete film, paper and Post-Dev chain on the CPU, not only the final RGB
conversion. GPU preview and CPU export are separate host processes; a frozen
source/decode/material/grade/geometry snapshot crosses that boundary, never a
foreign preview session ID. If preview already uses CPU, export reuses that
CPU host and its valid session. Cancellation reaches both workers. The CLI's
Windows host uses CPU too. Low-level developer host requests remain explicit;
the policy is enforced by the Windows application and agent entry points.

Settings → Rendering → GPU acceleration:

| Choice | Preview | Final image export |
|---|---|---|
| Automatic (default) | compatible Vulkan GPU, otherwise CPU | CPU |
| Off · CPU | CPU | CPU |
| On | request GPU; return to CPU if unavailable/validation fails | CPU |

The actual device and fallback reason are displayed. Mode survives restart in
the native app data directory. Switching saves pending edits and restarts only
the preview renderer; batch export blocks switching. GPU/CPU preview caches
have separate processor identities. AMD/Radeon retains the existing RGBA8
display-transport workaround for both developed and source previews. Intel/
NVIDIA keep negotiated RGBA16. This does not reduce file export to 8 bits.

## Implementation and precision

The packaged Mesa Lavapipe 26.2.6 x64 runtime compiles the existing SPIR-V
compute kernels for CPU execution through LLVM 23.1.4. It is a software Vulkan
implementation, not a hidden hardware GPU path. `processing_device:cpu` and
`gpu_available:false` identify actual CPU execution. The private ICD is loaded
directly; no system Vulkan loader, GPU driver, registry installation or CUDA
dependency is required. Only the Lavapipe DLL and its compression dependencies
are packaged, not Mesa's OpenGL driver. The WebView/canvas still uses the OS
display stack; the option controls photographic computation, not OS compositing.

**CPU does not imply FP64.** The latest audited public Python source
(`andreavolpato/spektrafilm` commit
`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`) explicitly converts input to
`np.double` in `runtime/pipeline.py::_preprocess`. This Windows CPU path runs
the existing FP32 physical kernels, including compensated spectral sums and
the shader math acceptance guard. Setup uses the native double calculations;
the new final CPU output conversion uses double matrix/CAM16/CCTF calculations
and bounded 16,384-pixel readback tiles. It is **not** a restoration of a fully
FP64 Python pipeline or a claim of bit-exact Python parity.

The original stage order remains scene-linear input → film exposure/development
→ paper exposure/development (or film scan) → spectral scan/gamut/output →
optional Post-Dev. No measured film/paper data, neutral filter database or
existing added-study profile was changed to conceal colour differences.
The independent 5219 inversion trial stays separate. Existing differences
from Python include input decode/metering, working/output spaces, print
exposure compensation defaults, spatial strength semantics and random streams.
See `WINDOWS_SPEKTRAFILM_PIPELINE_AUDIT.md` and the native parity documentation;
matching CPU/GPU does not validate the physical material model itself.

## Verification and limits

- Actual CPU device: llvmpipe / LLVM 23.1.4, Vulkan CPU type 4. Native smoke,
  pointwise, view/proof/file, schema/setup, feature/C ABI and RAW-tone gates:
  **18 passed on CPU**, including existing grain-chroma, memory refusal/recovery
  and injected math-acceptance regressions. CPU view tests cover five output spaces, 8/16-bit file
  codes, tile tails, cancellation and proof/file agreement.
- A generated grey/RGB/green PNG covers **42 film/paper recipes**, including
  all **8 added research materials** with real CPU PNG16 exports. Grain, glare
  and halation are disabled for comparison. CPU versus the local NVIDIA GPU:
  maximum **4/65535** channel codes; per-recipe mean at most **0.1319 codes**.
  This is an encoded-channel error, not Delta E or proof of real-film fidelity.
  There are 39 distinct results across the 42 recipes (including duplicate
  material pairs); Portra and 5219 do not collapse to the source or each other.
  Results: `output/cpu-pipeline-release-check/cpu-gpu-material-audit.json`.
- Native Rust suite: **36 passed, 1 existing opt-in case ignored**. Desktop:
  **695 passed, 1 existing real-host fixture case skipped**, plus packaging
  integrity gates. Browser checks cover settings persistence, photo edits,
  ratings/tags, and AMD/Intel/NVIDIA display-format negotiation.
- **10 browser cases passed**, including RAW-view film selection. A regression
  first failed on the old behavior: selecting a stock in RAW view left the
  canvas on the source and skipped film rendering. Stock/paper/combination
  selection now reveals the developed result. This is a display-state fix;
  it does not replace the spectral material model.
- Real Windows window, generated chart only: GPU → CPU Off → GPU On succeeded
  with actual devices shown; clearing cache changed 48.1 MiB / 4 entries to
  zero; GPU preview plus CPU-worker proof/export produced the final JPEG.
- No personal photographs are used. These checks do not replace current
  AMD/Intel hardware testing, full-size RAW camera fixtures, macOS/Xcode tests
  or a complete original-Python FP64 render comparison.

## Progress and resource use

Source loading reports decode/upload completion; camera-preview preparation
shows completed/failed/skipped counts and percentage. File export shows a
monotone job-specific estimate from native development nodes, grading, bounded
CPU colour tiles and encoding, plus elapsed time. Batch percentage does not
declare a file complete before native write/rename succeeds. Phase weights are
not estimates of remaining time. Cancellation/failure retains truthful counts.
Background sidecar reads and pair import are serial, rather than opening all
recipes concurrently. Existing single-image decode/render scheduling, Windows
commit reserve, allocation budget refusal/recovery and bounded transfers stay
active. Progress alone does not prevent every driver or out-of-memory failure.

Settings → Memory → Clear display cache clears memory/disk display previews,
then releases reusable RAW decode data and idle buffers in both active workers.
It never starts an idle CPU worker solely to clear it and retains live picture
state, edits and originals. Disk-cache epochs protect against stale writes
reappearing after clear.

Per the final user instruction, automatic colour-cast estimation is withdrawn.
The previously requested manual Post-Dev cast option stays disabled by default.
Normal builds omit the 5219 scan UI and SPIR-V kernel and refuse activating it,
even if an old environment variable is present. Research source can be built
separately with `SPEKTRALAB_EXPERIMENTAL_5219=ON`; the earlier independent trial
binary is retained unchanged (SHA256
`b023605ff3eb3b7f3cac103b3008cf95456445d4c002cedb5fece682986712a1`).

## Updates

The update source is explicitly the owner's
`https://github.com/Shayt0ny/Spektra-Studio/releases`, not either upstream
repository. Automatic checks default on, begin 20 seconds after startup and
are limited to once per day; Settings provides the switch and a manual retry.
Only published, non-draft, non-prerelease Windows x64 Studio assets count.
Plain `v1.0.10` tags used by this repository are supported; the matching ZIP's
`-win.N` revision is compared when present. Source, debug, ARM, Mac and trial
assets are excluded, ZIP is preferred, and metadata links must remain in the
specified repository. Popup presentation waits for idle UI and does not interrupt
batch export or another dialog. Network failures remain quiet automatically.
The buttons open the release page or the validated ZIP download in the browser.
No photographs/edits are transmitted, and no running files are replaced or
archives executed automatically. Local packages are not automatically published.

Dependencies are pinned by archive SHA256 in
`engine/tools/setup_cpu_renderer.ps1`; packaged DLL hashes are recorded in
`host/cpu/manifest.json`. Packaging refuses missing, altered or unlicensed CPU
components. Mesa/LLVM/zlib/zstd notices accompany the runtime. See
[Mesa release](https://github.com/pal1000/mesa-dist-win/releases/tag/26.2.6),
[Mesa licence guidance](https://docs.mesa3d.org/license.html), and
[audited original pipeline](https://github.com/andreavolpato/spektrafilm/blob/3bb2c2d2801ff68b92019cf1dbcbb133d60832bc/src/spektrafilm/runtime/pipeline.py).
