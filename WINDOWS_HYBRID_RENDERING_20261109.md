# Windows GPU preview and native CPU final — 2026-11-09

> Historical validation record. Superseded on 2026-11-10 by the single-host,
> launch-time GPU/CPU choice in [Windows unified rendering](WINDOWS_UNIFIED_RENDERING_20261110.md).
> The Hybrid mode, background CPU refinement and separate edition switches
> described below are no longer the current product behavior. Timings and
> validation results remain records of those earlier builds.

This optional mode displays GPU results first and refines the frame in a
separate native CPU FP64 process when interaction settles. CPU retains the
existing upstream film/print/scan pipeline; no whole-pipeline approximation or
spektralionkk fast-print table replaces a physical stage. It improves time to
visible feedback, not the underlying CPU full-render cost.

## Behavior

- Settings offer GPU preview / CPU final independently of On/Auto/Off. The
  separate `hybrid-default` validation build defaults to it. The CPU edition
  stays CPU-only and the normal default stays On.
- GPU interactive requests and CPU final requests have independent hosts,
  session IDs and caches. CPU starts lazily with Below Normal priority.
- Selecting/editing cancels outdated work. A stale CPU reply cannot replace
  another photo, recipe, host generation or display size. Quality badges show
  GPU preview, CPU refining/final, or deferred/failed refinement.
- Optional refinement requires known available RAM. Admission reserves
  224 bytes/source pixel plus 512 MiB, or 96 bytes/pixel for source reuse.
  Unknown/low memory defers refinement; explicit file jobs still use CPU.
- File exports/proofs use frozen source/decode/pair and recipe snapshots.
  They take priority over optional refinement and reuse only matching CPU
  sessions. Native export IPC also routes to CPU. GPU provisional pixels are
  never saved as a CPU final file.
- The selected thumbnail is refreshed from CPU after adoption; canvas,
  navigator and histogram read the adopted frame. Hybrid frames are excluded
  from persistent GPU display-cache writes.
- An optional source-derived uint32 stochastic seed stabilizes glare between
  reprints. Default exact grain stays unchanged. This does not erase FP32 vs
  FP64 differences or change film/paper measurements.

## Validation record

The native workflow and desktop regression gates below passed. No installer
or portable archive has been produced. The independent window was observed
displaying the real RAW, GPU full-tier output and CPU refinement status; this
is not a complete interactive acceptance of every surface and gesture.
The window was also observed retaining full GPU output with the explicit
"CPU on export" badge when optional refinement was deferred by memory admission.

On resume, frontend validation passed 748 tests with one explicit existing
real-host skip; native and desktop checks are recorded separately. The UI
wording regression was shown failing before its fix. Hybrid controller checks
cover stale-result rejection, independent GPU requests, frozen queued files,
CPU-only cache reuse, decode-change release, cancellation, memory deferral and
ordinary-mode routing.

Checks on resume: native CTest 68/68; frontend 748 passed / one existing
real-host skip; Rust normal and cpu-only each 40 passed / one ignored; three
TypeScript projects, affected ESLint and web build passed. The fixed upstream
CPU oracle passed 16 cases with identical final 16-bit codes. Subsequent
optional-LUT changes have their own final gate in the LUT evaluation document.

`engine/tests/hybrid_photo.py` used the requested ARW's private copy,
6656x9984 (66.45 MP), Portra 400 / Portra Endura. The first random-grain
comparison against an old run with more preceding previews was invalid:
the product default sampler is stochastic. The corrected independent check
pins seed 1254007329, matching the old binary's first film realization, and
disables glare only. Grain/halation/couplers remain active. After an interrupted
render, the recovered CPU final TIFF exactly matched a fresh previous CPU
binary's TIFF pixels. Source SHA256 remained
`cc64d53499e8d53645a39ac1b6483233cd9de5172eabd9708775e02045f92855`.

Observed transport-inclusive render costs in this run: GPU full physical
render with 1707x2560 returned display pixels 1.54 s, GPU exposure update
while CPU was busy 0.58 s, CPU cancellation 0.94 s, recovered CPU final
display 57.53 s, cached CPU TIFF 15.69 s. RAW open was about 2.8 s per host.
Full physical input remained 6656x9984; display readback was bounded.
This was not a cold full-file export benchmark, an exclusive-machine run,
or a same-machine comparison against spektralionkk. The running validation
window and other desktop applications can affect timings.

Earlier real-photo CPU timings and exact old/new CPU pixel checks are in
`WINDOWS_CPU_PIPELINE_20261109.md`. A prior GPU probe returned a 2560 px
display image after full-native physical processing; it did not measure full
file output or decode as part of that render time. Do not present it as a
CPU final speedup or as a measured comparison with spektralionkk itself.
