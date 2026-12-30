# SpektraLab host protocol (Linux / Windows desktop)

## Windows shared GPU preview/export (1.1.0 GPU revision)

The Windows application routes `export_frame`, `export_cineon` and
`render_proof` to the selected preview host. Automatic/On use hardware GPU
image processing for previews and full-resolution exports; CPU binary64
prepares material curves, colour transforms and setup tables. GPU image
planes/arithmetic remain FP32, not full-chain FP64. The frozen
`source_path`/decode/params/adjustments/geometry snapshot stays authoritative;
the current host's `session` ID is retained to reuse its full decode/negative.
The previous FP64 packages forced a separate CPU export worker. The agent's
explicit Windows CPU reference host is retained. `--cpu` selects native
binary64; its default output still needs no GPU API or driver.
`--cpu-driver <absolute-vulkan_lvp.dll>` remains an
explicit developer option for the preserved FP32 comparison implementation.
Workers remain separate. Linux behavior is unchanged.

Capabilities backend adds `processing_device: "cpu" | "gpu"` and
`gpu_available: boolean`. Native CPU reports `working_precision: "float64"`,
`render_core: "native-cpu-fp64"` and hello `backend.api: "cpu"`. GPU preview
retains `float32`/`native-vulkan`. Windows startup state
adds `hello.acceleration: {mode:"auto"|"off"|"on"|"hybrid",processing_device,reason,
cpu_export:boolean}`. `gpu_acceleration_set({mode})` persists and restarts the
shared worker. On is the default for new/missing/invalid settings; an explicit
Off or Auto selection persists. Auto/On both fall back to CPU on GPU initialization/acceptance
failure; an OK hello with `backend.available:false` is an initialization failure.
Off always uses CPU. Actual device identity separates display-cache keys.
The existing AMD RGBA8 preview transport remains active on hardware AMD devices.

Before full export/proof rendering, after canonical decode and frozen snapshot
application, the host retires only the current session's CPU RAW feedback
cache. The engine owns independent source pixels; source/negative/print
caches and saved edits are retained. Later RAW edits may need a fresh decode.
This does not lower requested output resolution or promise full out-of-core
execution. Capacity checks and recoverable allocation failure remain active.

Optional low-level file/proof `output_processor:"cpu"|"gpu"` selects only
postprocessing/output: omission on a CPU host uses CPU, otherwise GPU.
It is not the full processing policy and is not exposed as the user's CPU
switch. CPU colour output uses double matrix/CAM16/TRC and bounded tiles;
native CPU physical kernels are binary64. Explicit `output_processor:"gpu"`
on a CPU host copies its packed RGBA16 physical print in bounded 8 MiB chunks
to a separately validated hardware GPU for grading, geometry, colour, proofing
and packing. Physical doubles/negative caches stay on CPU. Output failure
retries only deterministic postprocessing on CPU and reports the reason;
`SPEKTRAFILM_GPU_OUTPUT=0` disables this developer hybrid path.
Cineon uses its existing dedicated code path
on the CPU host and rejects this RGB-only override. File results report
`processing_device` (physical), actual `output_processor`, `output_device`,
`output_fallback` and `timings_ms.transfer`/`transfer_bytes`. Typed, chunked session residency
preserves FP64 negatives. Details and original-source validation limits:
`../WINDOWS_CPU_FP64.md` (earlier FP32 baseline: `../WINDOWS_CPU_RENDERING.md`).

## Developed-image tone and optional cast correction (2026-11-05)

`hello.view_options` includes `cast_removal`. `adjustments.castRemoval` is
optional: `{enabled:false,amount:100,red:0,green:0,blue:0}`. Amount is 0..100;
channel values are log-density offsets in -0.3..0.3 D. Absent, disabled,
equal channel offsets, or zero amount leave the image unchanged. Channel
gains are `10^((density-mean(density))*amount/100)`. After global grading,
HSL/detail and local masks, a separate Vulkan pass applies these gains to
linear ProPhoto and normalizes to the incoming linear Y
(`0.28804 R + 0.711874 G + 0.000086 B`). Normal output conversion follows.
`adjustments.enabled:false` bypasses the pass. This corrects a residual cast
in a developed positive; it does not invert a negative, replace the paper,
force a scene illuminant, or alter material profiles.

The Post-Dev picker requests a fresh developed picture with this correction
disabled and geometry identity, samples a 5x5 patch in source coordinates,
decodes sRGB and adapts to ProPhoto D50, then derives centered density offsets.
It rejects clipped/dark/out-of-range patches and discards replies after a
photo/recipe/tool change. There is no whole-picture grey-world inference.

Post-Dev exposure now uses the actual ProPhoto toe/gamma 1.8 transfer, matching
the working pixels, instead of gamma 2.2. Contrast is an endpoint-preserving,
monotone pivoted luminance map. Shadows/highlights use monotone regional maps
anchored at black, mid-grey and white, applied by a shared channel ratio;
Shadows no longer adds a white floor to pure black. Black/white adjustments
affect their respective ends rather than rescaling the entire span. The
stored `blackPoint` retains its positive-deepens convention; the UI's Blacks
value is its negative so positive UI values brighten, as with other tone controls.
Native local masks use the same exposure/contrast/region equations.

`adjustments.vibrance` and `decode.raw_tone.saturation/vibrance` are optional
numbers in -100..100, default zero. Vibrance preferentially changes muted
colours; neither hue recognition nor skin-tone protection is claimed. RAW
colour controls return to scene-linear ProPhoto before film. RAW tone now
composes individually monotone contrast, shadow/highlight and endpoint EV
maps sequentially; summing their deltas could invert a ramp at combined extremes.
Default recipes remain identities. Existing nonzero tonal edits intentionally
render with the corrected equations; their parameter values remain saved.

The independent 5219 inversion experiment is not a normal UI choice. Native
capabilities advertise it only with `SPEKTRAFILM_EXPERIMENTAL_5219=1`.
The previously built independent trial artifact is retained unchanged.
Normal 1.1.0 builds additionally require the research compile flag to advertise
or activate this mode and omit its SPIR-V kernel/UI. Automatic cast estimation
is withdrawn per the final user instruction; the manual option stays off by default.
These additions keep protocol version 1 and reuse frozen view/proof/file
snapshots. Tests: `spk_vulkan_view`, `spk_host_raw_tone`, and
`engine/tests/editing_workflow_host.mjs` (generated chart, exact PNG16/display
comparison, no user photographs).

Windows progress events retain `{event:"progress",session,progress_id,fraction,
stage}`. Source load IDs start `import-`, with decode/upload/ready phases.
Frozen export IDs identify development-node estimates, grading, bounded CPU
colour tiles, encoding and final write completion. Fractions are stage estimates,
not remaining-time estimates; clients reject stale IDs and backwards values.
`memory_report` accepts additive booleans `release_idle` and
`release_raw_cache`; they release only reusable scratch/decode caches on the
worker, preserving live sessions. The native `render_cache_clear` application
command applies this to both already-active workers, after display-cache clear.

## Extended file output (additive protocol 1; source implementation)

`raw_tone` advertises `decode.raw_tone` for a RAW source. Optional scalar
controls are exposure [-5,5] EV and contrast/highlights/shadows/whites/blacks
[-100,100], plus RGB/luma/red/green/blue curve objects. Defaults are identity.
After native decode, lens correction and optional DCP, the host adjusts its
owned linear-ProPhoto float32 input, then uploads that same source for film,
original view and export. Exposure is true linear gain; tonal corrections are
smooth luminance-dependent EV offsets. Curves use log2(1+abs(L)/0.18), scaled
to one at L=1, with monotone cubic interpolation and extended HDR endpoints.
Neutral settings do no pixel arithmetic. The optional bounded source reuse
and temporary RAW previews below are separate from these tone equations.
Pair decode snapshots carry the same tone before metering/composition.

### RAW source reuse and temporary previews (subsequent source work)

`hello.raw_tone_preview:true` and `hello.view_options:[...,"raw_tone_preview"]`
advertise additive single-RAW preview support. Existing clients omitting the
new fields keep canonical full-source decoding. No public engine C ABI or
saved decode schema changes.

- `redecode {session,decode,preview_long_edge?}` accepts zero or omission for
  canonical processing, or an integer 256..4096 for a temporary interaction
  preview. The reply's `width,height` always describe the native photograph;
  `preview_width,preview_height` describe the temporary source when present,
  and `temporary_preview` identifies that state. `timings_ms.raw_cache_hit`
  and `timings_ms.base_decode_count` distinguish source reuse from LibRaw work.
- `render_source {session,...,canonical?:boolean}` promotes the current RAW
  session to canonical full-source processing before rendering when true.
  Missing/false permits a negotiated temporary source. The reply reports
  `temporary_preview`; presentation must never label that result as full.
- `render_view`/`render` with a non-live tier, source-sensitive solve/sampling,
  stock-LUT and file/proof output paths promote a temporary source before use.
  Export correctness does not depend on an earlier idle UI request completing.
- The host retains at most one immutable decoded linear full source, before
  optional camera profile and RAW tone, plus its bounded preview. The full
  base plus preview budget is 768 MiB. Cache identity includes actual source identity,
  dimensions and all decoder/lens/WB settings. White balance, headroom, decoder
  or lens changes cannot reuse an incompatible source. Tone/profile changes
  use the same canonical transformation order on a cache hit.
- A temporary source has explicit native dimensions for spatial effects. It
  cannot be used as full source by the internal engine entry point. Applying
  nonlinear tone after downsampling is an interaction approximation; canonical
  refinement and output apply profile/tone to full data before reduction.
- `memory_report.raw_decode_cache` reports retained base/preview/cap bytes,
  owner session, hit/miss/decode counters, `source_upload_attempts`, and
  temporary/native session sizes. Upload attempts count host `engine_open`
  calls, including temporary inputs; they are not a GPU byte or timing metric.
  `memory_report {release_raw_cache:true}` releases this derived cache. A later
  promotion may decode again; it never substitutes cached display pixels.

The application coalesces edits and binds source/print replies to the current
session, decode revision and visible surface. “Applying decode settings” lasts
until the matching new image is submitted by the real canvas. Cache-key work,
disk writes and whole-folder preview preparation do not define completion.
Discrete tone-only edits use a 120 ms latest-value cadence on a negotiated host;
other base decode edits and legacy hosts retain 350 ms debounce. RAW pointer
gestures supersede that cadence (2026-11-11): while held, only recipe/numeric UI
state changes; pending decode/refinement timers are deferred. Release submits
the final snapshot once with `preview_long_edge:0` on a capable host, retaining
the legacy full-decode call shape otherwise. It does not schedule a second
temporary-to-canonical calculation for the released snapshot. Curves, HSL,
colour wheels, white balance, RAW light controls and RAW histogram drags share
this ownership rule. Post-Dev continues to show coalesced previews while held.
The app's `rawDraftPending` state prevents export/proof from treating the old
resident decode as current. Each gesture is one undo step; photo/session/host
epochs reject stale moves and releases. Held numeric arrow keys share this
rule and commit on keyup, blur or unmount; typed commits, menu choices and
resets remain discrete changes. After a discrete temporary
source is drawn, 800 ms without another decode edit permits canonical source
refinement. A new edit invalidates the old refinement request. Temporary
images never populate canonical disk caches. Full/proof/export requests with
progress cancellation check that cancellation before source promotion; an
already cancelled request does not perform another base decode or upload.

`raw_color` additionally advertises optional `decode.raw_tone.colorBalance`
(master/shadows/midtones/highlights, hue ±360 degrees, saturation/luminance ±1)
and `hsl` (red/orange/yellow/green/aqua/blue/purple/magenta, hue ±30 degrees,
saturation/luminance ±100). Both use encoded ProPhoto coordinates inside the
ingress pass and return linear float32 radiance before film. HSL extends its
interval over negative/HDR channels instead of clipping the source to SDR.
Zero strengths bypass all colour arithmetic. The RAW page displays the whole
decoded source before film and crop, including the navigator/histogram; this
view choice never toggles the saved `noFilm` recipe or post-development grade.
RAW changes coalesce redecode requests and defer film rendering until leaving
the page. Export continues to use its own frozen recipe and explicit mode.

`auto_raw {session,mode:"tone"|"white_balance"|"curve"}` uses at most 8192
cached linear RGB samples, captured during the ordinary RAW decode before
tone, and before/after DCP. Both arrays total at most 192 KiB per RAW session.
The request does not reopen or decode the file, upload pixels or change the
session. It returns proposed `raw_tone`, `temperature_k,tint`, or an editable
monotone `curve.points` in RAW log-light coordinates (`raw_auto_curve` capability).
Curve analysis includes current six RAW light controls and excludes existing
curves/colour; only the luminance curve is replaced, other curves remain saved.
White balance uses a middle-tone grey-world estimate before DCP.
The UI accepts only a still-current selection/decode snapshot and commits one
undo entry. Automatic film metering can absorb the global RAW exposure gain.
Automatic RAW and Post-Dev requests are mutually exclusive; pending redecode
blocks new automatic requests. Errors restore controls and preserve the recipe.

`crop_frame` advertises native `overscan_follow_crop` (shoot-layer boolean,
default false on the engine wire). The Windows UI enables it by default for
single-photo borders: the crop remains the gate image, with the chosen film
gauge outside it. The cross-film gate dimension/pixel pitch fits that gauge,
and the along-film dimension follows the crop, without stretching/re-cropping.
The original strict physical gate is retained when false, and all pairs retain
the existing strict half-frame path. This changes framing, never measured film
data. Old sidecars with a held user crop migrate to that crop when opting in.

`hello.view_options` additionally advertises `film_strength` and `hsl_texture`.
`render_view`, `render_proof`, `export_frame` accept `film_strength` in [0,1],
default 1 (complete film look, no strength-blend allocation). Blend is in encoded ProPhoto,
before global Post-Dev/HSL/detail/local masks. Zero uses the decoded float32
source with identical upstream geometry. The actual physical gate coverage,
scan registration and paired-gate mapping align it with a framed print;
outside the gate the printed rebate is retained. Date/shooting-data imprints
are light exposure added before film development, sharing the original physical
pipeline with the scene, gate penumbra, scene-dependent gate flare and film edge.
Desktop views, proofs and exports use that developed print before Post-Dev and
output conversion. There is no separate neutral reference or decoration overlay.
The in-picture date follows whole-film strength and disappears at zero; the
outside-gate rebate remains. Explicit no-film omits both. Date size/brightness
and custom date/time controls still set the physical imprint exposure/layout.
Color-film desktop output also applies an edge-aware chroma-only grain finish
after photograph grading. It preserves each pixel's
encoded ProPhoto luminance, the physical grain realization and the original
film/print data. It is skipped for no-film, disabled/zero grain, zero whole-film
strength, monochrome material and DI. Its strength follows the existing grain
amount and whole-film amount; no new transport parameter is introduced.
Per-hole print/grade layers blend before their own grade. DI code export ignores
the viewing amount; the DI preview supports only 1. Explicit no-film ignores it.
Changing only amount reuses the negative/print cache, and display cache identity
includes the amount as well as the AMD-safe format.

Material studies use separate `research_` stock IDs. The desktop catalogue adds
optional `research`, `instant`, `researchNotes`, `sourceURL`, `createdBy` metadata;
it is not a new rendering parameter. Trial actions send explicit starting filter
packs rather than inherit an unrelated stock's balance. Research papers have no
EDR calibration. An `integral_reflection` profile is a provisional integrated
reflection-density study: `scan_film` is forced on and DI off at initialization.
Live requests to disable that stage, enable DI, overscan or date marks are
rejected before applying the delta. Selectors show red TEST badges and an author
notice; current Polaroid chemistry is not claimed by the historical T-600 study.
See `WINDOWS_MATERIAL_STUDIES.md`.

`adjustments.hsl` has optional red/orange/yellow/green/aqua/blue/purple/magenta
objects, each `hue` [-30,30] degrees, `saturation`/`luminance` [-100,100].
Adjacent hue centers form continuous triangular ranges; neutral grey is excluded.
`texture`/`clarity` [-100,100] use bounded eight-neighbor local contrast at
1.5/12 pixels per 2048 long-edge, with bilinear samples and a midtone clarity
weight. This is Spektra's own implementation. Detail then HSL run after global
grade and before local masks/geometry/output. Missing/zero controls skip the
whole pass; `enabled:false` bypasses it. The same settings persist in recipes,
undo, batch snapshots and Lighttable developed proofs.

`hello.export_formats` advertises `tiff16`, `tiff8`, `png`, `png16`, `jpeg`,
and `webp-lossless`. PNG16 consumes native RGB16 samples and writes network-order
16-bit PNG samples; WebP is opaque RGB8 lossless, exact RGB and ICC/EXIF, with
a 16383-pixel maximum dimension. File depth is independent of AMD RGBA8 display.
`export_frame`, `render_proof`, `write_image` and `export_image` accept the
appropriate additive format values. Proof is before JPEG compression.

`copy_original {source_path,path,recipe,overwrite:false,progress_id?}` copies
unchanged source bytes plus `<path>.spektra-recipe.json`. Neither destination
may exist. A changed source, cancellation or copy failure removes only this
operation's new partial files/companion. Source originals are never changed.
The companion envelope is `{type:"SpektraRecipe",version:1,source_name,
source_bytes,sidecar:recipe}`. `read_recipe {path}`, `write_recipe {path,recipe}`
and `copy_original` with a recipe enforce the same inclusive 8 MiB limit on
the complete serialized UTF-8 envelope. Oversized recipes are rejected before
creating either output. The portable JSON is written atomically without
overwriting an existing file. These methods return no image payload.

The RAW master UI recipe requests `no_film:true`, identity grade and geometry,
full decoded size and TIFF16. It includes selected RAW decode parameters,
not a reconstructed mosaic/DNG. Original copy remains the byte-exact RAW.
Portable recipes omit UI history; bounded `spektraHistory` lives only in the
app sidecar and is excluded from render/cache identity and external-edit checks.

### Bounded style thumbnails (`render_style_preview`, 2026-11-09)

`hello.methods` advertises `render_style_preview`. It accepts an existing
canonical single-photo `session`, a frozen `params` object, `adjustments`,
`geometry`, optional `source_geometry`, `no_film`, `film_strength`, a display
space (`srgb` or `display-p3`), `generation`, `progress_id`, and integer
`long_edge` within 64..512. `tier` may only be `live`; the only pixel format
is `rgba8`. Pairs, temporary RAW inputs, source paths, output paths and proof
requests are refused. No source decode is started by this method.

The engine samples the decoded linear source into one bounded bilinear RGB
plane and opens an isolated temporary session with the original native shape
retained for physical effect scaling. Thumbnail sampling deliberately omits
the source-size Gaussian prefilter used for final canonical tiers. This is
style-browsing feedback, not a file proof or a final render/cache entry.
The small private session owns all parameter changes, development, geometry,
grade and output conversion; it is released before the reply and never enters
the host session registry. Parent params, negatives, cached prints and random
stream are unchanged. Cancellation is attached to the task's token and does
not cancel the parent editor.

The binary reply follows `render_view`'s `image`/`generation` shape with
`style_preview:true`, `tier:"live"`, `print_cached:false`, timings and tightly
packed RGBA8. Both output axes are bounded by `long_edge`; image `geometry`
describes the applied output transform. The frontend keys and schedules these
read-only replies separately from ordinary photo thumbnails and rejects old
photo/decode/edit generations.

`engine/tests/host_style_preview.py` checks generated-source CPU/GPU thumbnails,
bounded payloads, crop/rotation/flip, unchanged editor params/cache, private
source/session cleanup, malformed requests, cancellation and recovery.

### Local history metadata (2026-11-09)

The app-owned `spektraHistory` document writes version 2 and continues reading
version 1. Undo/redo states retain an optional action label; the head stamp
excludes labels. A separate `snapshots` array holds at most twelve named states
under a 2 MiB serialized budget, independently of the 2 MiB recent undo/redo
budget. Each name is trimmed, printable and limited to eighty characters.
Head mismatch invalidates undo/redo, while named alternatives remain available
for that photo. Snapshot save/rename/remove use the same atomic per-photo
writer and edit-memory preference. Restoring a snapshot is one undoable edit;
history navigation retains its redo branch until a new edit replaces it.
Neither history labels nor snapshots enter portable recipes or pixel identity.

### Creative display LUT (2026-11-09)

`hello.view_options` advertises `creative_lut`. Optional
`adjustments.creativeLut` is a self-contained object:

```json
{"version":1,"name":"Example","kind":"1d","size":2,"inputSpace":"srgb","domainMin":[0,0,0],"domainMax":[1,1,1],"table":[0,0,0,1,1,1],"amount":100}
```

`kind` is `1d` (size 2..4096) or `3d` (size 2..33). The RGB table contains
exactly `3*size` or `3*size^3` finite numbers within -16..16. For 3D,
red changes fastest, then green, then blue. Each domain triple is finite
within -65536..65536; each maximum must exceed its minimum by at least
1e-9 and remain distinct in float32. Name is nonempty and at most 120
characters; amount is finite 0..100. Malformed objects are refused, including
when Post-Dev is disabled. Missing/null, zero amount, or a standard-domain
identity table bypass the pass without clipping wide/HDR values.

The pass runs after global grade, detail, local masks and cast correction,
before grain-chroma finishing, geometry and output conversion. It converts
encoded ProPhoto to encoded sRGB, clamps table coordinates to the declared
domain, uses linear 1D/trilinear 3D interpolation, mixes in encoded sRGB by
amount/100, and converts back. `adjustments.enabled:false` bypasses the pass.
Preview, proof and file export use this same native implementation on CPU
FP64 or GPU FP32. This is a display-sRGB creative table, not a log camera,
DI, material or paper-density table. `.cube` import requires explicit input
confirmation and embeds table data in styles/sidecars/frozen recipes.
Tests: `host_creative_lut.py`, `spk_vulkan_view`, `creativeLut.test.ts`.

### Generated-chart self test (2026-11-09)

`hello.methods` advertises `self_test`. Parameters must be `{}`; image paths
and settings are refused. It creates an isolated native CPU FP64 engine and
160x120 synthetic linear colour/grey chart, renders, writes PNG8/TIFF16 into
an owned temporary directory and reads them back. It also checks the current
GPU when selected. CPU mode reports the GPU check as skipped and never
changes the device preference. Private sessions/files are released, without
altering parent params, cached images or the selected photograph.

The JSON-only result has `version:1`, `passed`, `backend`, `width:160`,
`height:120`, `uses_user_images:false`, `temporary_files_removed`, and
`entries:[{name,status,detail,ms}]`. Status is `passed`, `skipped` or `failed`;
any failed entry makes `passed:false`. Cancellation uses the existing task
token. The UI saves a version-1 `spektra-self-test-report` JSON envelope and
can include the last report in diagnostics. This small installation check
does not certify arbitrary RAW cameras, every GPU or large-image capacity.
Regression: `engine/tests/host_selftest.py`.

### Windows CPU edition (2026-11-09)

The Tauri build feature `cpu-only` pins its effective acceleration policy to
Off before launching any host. Existing On/Auto preferences cannot override
it; attempts to select them are refused without writing a preference. Off
does not rewrite the stored GPU preference either. The app launches the same
native host with `--cpu` and sets `SPEKTRAFILM_GPU_OUTPUT=0`, so previews,
physical rendering, postprocess, proofs and exports remain on CPU. The normal
build retains its established GPU/CPU policy.

The Rust-enriched `hello.acceleration` has additive optional `cpu_only:true`
for this edition (`false` in normal builds). Its mode is `off` and the actual
device must be CPU; startup refuses a contradictory host hello. The settings
page displays the fixed processor instead of a GPU switch. The engine still
reports `render_core:native-cpu-fp64`, `working_precision:float64`; no physical
parameter, C image ABI or public engine method changes.

CPU scheduling partitions only independent pixels/complete IIR lines. Default
worker count uses all logical CPUs on 1..4-CPU machines, otherwise leaves two
free, capped at 32 including the caller. `SPEKTRAFILM_CPU_THREADS=1..32`
overrides it. Cost-aware chunks allow long-line preview blurs to run in
parallel without splitting a recurrence, changing pass order or multiplying
full-frame buffers. Existing FP64 calculations, random stream and cache keys
are retained. No extra film/print approximation LUT is enabled. Reference,
before/after pixel checks and photo timings: `WINDOWS_CPU_PIPELINE_20261109.md`.

The Linux/Windows desktop app is two processes:

- **`spektralab-host`** (`engine/host/`, C++20): owns the engine (`spk_*` C ABI,
  Vulkan backend), RAW decode (LibRaw), raster decode, and file writing.
- **The TypeScript app** (`desktop/`, Tauri 2): the interface. The Tauri core
  (Rust) spawns the host as a sidecar and relays messages to the webview.

A process boundary instead of an in-process addon is deliberate: a GPU driver
fault takes down the host, not the window holding the user's edits; the host
cross-compiles with MinGW without any Rust/webview ABI; and the frontend can
restart a dead host and re-open the frame from its sidecar.

This file is the contract between `engine/host/` and `desktop/`. **Changes are
additive** (new methods, new optional fields). A breaking change bumps
`protocol` in `hello` and edits this file in the same commit.

---

## 1. Transport

`spektralab-host --resources <engine-resources-dir> [--device <index>] [--log-level info]`

stdin/stdout carry binary frames; stderr is a free-form log (one line per entry).

Every frame, in both directions:

```
u32 LE  header_len      (bytes of UTF-8 JSON that follow)
u32 LE  payload_len     (bytes of binary payload after the JSON; may be 0)
u8[header_len]  JSON header
u8[payload_len] binary payload
```

- Request:  `{"id": <u32>, "method": "<name>", "params": {...}}`
- Response: `{"id": <u32>, "ok": true, "result": {...}}` or
            `{"id": <u32>, "ok": false, "error": {"code": "<slug>", "message": "<text>"}}`
- Event (unsolicited, no id): `{"event": "<name>", ...}`

Requests are processed **in order on one worker thread**, except `cancel`,
`ping` and `shutdown`, which are handled immediately by the reader thread.
A response may carry a binary payload (pixels, encoded thumbnail).

The Windows editor uses the existing optional `render_view.progress_id` for
idle full-size refinement (2026-11-11). Each request owns a unique token;
new edits, parameter gestures, photo changes and RAW/crop transitions request
`cancel` for that exact session/token. The editor keeps its worker slot until
the original request settles, rejects late pixels/cache writes after a cancel
request, and never cancels by an empty token or reuses an old host epoch's token.
Tokened views emit the ordinary `progress` events for physical development and
grading/output; `cancel` reaches both physical nodes and output checkpoints.
Already completed negative/print stages remain available to the next request.
The host remembers the most recent 256 completed unique task tokens to ignore
late cancellation races, and closing a session drops its unused pending cancels.
Older hosts without `hello.methods: ["cancel", ...]` retain serialized work and
stale-result rejection. No new protocol field or extra renderer is introduced.

Error codes: `bad_request`, `not_found`, `decode_failed`, `engine_error`,
`unsupported`, `cancelled`, `io_error`, `internal`.

## 2. Pixel payloads

A result that carries pixels has `result.image`:

```json
{"width": 1600, "height": 1067, "format": "rgba8", "color_space": "sRGB",
 "row_bytes": 6400}
```

- `rgba8`: 8-bit RGBA, display-encoded, top row first. Alpha = 255.
- `rgba16`: 16-bit LE RGBA, as the engine produced it; `color_space` names the
  engine's output space (read it, do not assume — AGENTS.md trap 28).
- `rgba16` **with** `display` (`"srgb"`, `"display-p3"` or `"prophoto"`): the
  output transform for that space, kept at 16 bits; `color_space` names it.

Legacy `render` display surfaces ask for `rgba8` with `display: "srgb"` (or `"display-p3"`); the
host performs the output transform so the renderer never does colour maths on
the frame. `rgba8` without `display` means `"srgb"`.

The output transform is the macOS canvas's (`Canvas/Shaders.metal`
`outputTransform`, RFC-018 §5.4) with every number from `spk_output_transform`:
the working space's curve off, the CAT02-adapted matrix, CAM16-UCS gamut
compression into the target, the target's curve on. When the target *is* the
working space the pixels pass through (the engine already compressed into it).

The current desktop uses `render_view` instead. Its sRGB / Display P3 preview
uses the ProPhoto decode, adapted matrix, destination CAM16 chroma mapping and
target transfer function. Lightness compression stays off at this boundary:
the film pipeline already owns the highlight shoulder. `render_source` uses
the same chroma-only destination policy on the unchanged linear decode.
This preserves saturated detail that a matrix followed by clipping loses.
Returned bytes are explicitly tagged sRGB or Display P3; the browser manages
the monitor. Recipe-specific size, depth and gamut soft proof remains separate.

**Windows destination policy (2026-11-11).** The shared desktop output override
uses CAM16-UCS chroma knee `[0.7, 0.995, 6]`, with lightness compression off.
Chroma below 70% of the destination boundary is unchanged; near-boundary chroma
rolls off smoothly. `render_source`, mapped `render_view`, file/proof rendering
and legacy cross-space conversion share this policy on CPU and GPU. A proof
maps the file once, then displays its quantised codes without a second knee.
The public/physical engine defaults remain `[0, 1, 6]`; no-display legacy
RGBA16, legacy same-space pass-through, Cineon/DI codes and `write_image`'s
already finished pixels retain their contracts. No parameter or recipe field
is added. Display-cache keys hash the actual host binary and staged resources,
so the new build cannot reuse old mapped pictures. Generated neutral/moderate/
saturated ramps and actual files are checked by `host_colour.py` (standard
library, `--host ... --resources ...`, optionally `--cpu`), alongside the
independent native view/proof and five-space CPU/GPU numeric comparisons.

`hello.source_formats` optionally advertises the decoded original's transports,
independently of `view_formats` for processed film pictures. New clients request
RGBA16 when explicitly advertised, except for the AMD/Radeon compatibility
policy below. Without this capability they retain the legacy RGBA8 request.
An explicit format must be honoured; mismatched response formats are rejected.
Cache descriptors include the effective negotiated source format.

**Single-RAW neutral reference (2026-11-11).** `pick_neutral` measures a 5×5
patch in an as-shot, pre-camera-curve/pre-RAW-tone basis. Custom WB precedes
AHD interpolation, whose decisions cannot be undone by dividing displayed
RGB by WB multipliers. When the selected decode has custom WB, a camera curve
or RAW tone, the host uses a matching cached as-shot base or a temporary
decode with the same RAW mode, decoder and lens options. It uses that base's
own calibration and scale metadata. The temporary full frame is released
after sampling; it does not replace the editor, recipe or RAW cache. Ordinary
as-shot sources still sample their resident pixels. This corrects the actual
EOS R6 Mark III WB-invariance regression exposed after its calibration update;
the decoder's AHD and physical models are unchanged. Pair picking retains its
existing composed-hole calibration/gain path and pre-curve restriction; this
single-RAW correction does not claim pair WB-invariance coverage.

## 3. Methods

### Lifecycle
| method | params | result |
|---|---|---|
| `hello` | `{}` | `{protocol: 1, host_version, build_info, backend: {api: "vulkan", available, device_name, math_mode, render_core, error?}, capabilities: <spk_capabilities JSON> \| null, resources_dir, methods: [..]}` |
| `ping` | `{}` | `{}` |
| `shutdown` | `{}` | `{}` then exits 0 |
| `params_schema` | `{}` | `<spk_params_schema JSON>` |
| `print_lut_catalog` | `{}` | `<spk_print_lut_catalog JSON>` |
| `memory_report` | `{}` | `<spk_memory_report JSON>` |

The Windows/Linux engine also reports `suspended_bytes` for exact image-cache
bytes held in temporary disk storage. This is **not** resident GPU memory and
is excluded from `total_bytes`. Each `persistent.sessions` row includes
`residency_suspended` and `suspended_bytes`; its source/negative/view byte
counts describe only current GPU residency. The Vulkan staging allocations
are separately reported by optional transfer diagnostics, not the pool ledger.

### Files
| method | params | result |
|---|---|---|
| `probe` | `{path}` | `{kind: "raw"\|"tiff"\|"jpeg"\|"png", width, height, metadata}` (no full decode) |
| `thumbnail` | `{path, long_edge, embedded_only?: boolean}` | `{image, source: "embedded"\|"half-size decode"\|"decode", orientation_applied: true}` + rgba8 sRGB payload, **already turned to the camera's orientation** (embedded RAW preview when present, else a fast decode) |

Hosts advertising `hello.thumbnail_options: ["embedded-only"]` accept
`embedded_only: true` for background RAW preview preparation. It returns the
camera's embedded preview or `decode_failed` when no usable preview exists;
it never starts the fallback RAW demosaic. Raster files and half-frame pairs
return `unsupported`, and a non-boolean option returns `bad_request`.
Omitting the option or passing `false` preserves the existing fallback. A
camera preview carries its own sRGB appearance, not the current film edits.

`metadata`: `{make?, model?, lens?, iso?, shutter_s?, aperture?, focal_mm?, exposure_program?, exposure_bias_ev?, focal_35mm?, datetime_original?, orientation, as_shot?: {temperature_k, tint}}` — feeds the date back and the info readouts. `datetime_original` is ISO-8601 local time without a zone (`2026-09-14T17:03:22`), from EXIF `DateTimeOriginal`. `orientation` is the EXIF value (1–8) of the file as stored; `probe`'s `width`/`height` are **as displayed** (orientation applied), and so is every frame the host hands the engine.

White balance at decode (R2): `temperature_k` 2000–50000 and `tint` −150…150
in the Adobe DNG SDK's definition (Robertson isotherms; tint = −3000 × the
distance from the Planckian locus in CIE 1960 uv, positive is magenta) — the
scale Lightroom/ACR use. The host prefers a valid LibRaw `cam_xyz`. When it
is unavailable for a three-channel DNG, the host uses the embedded
`AnalogBalance × CameraCalibration × ColorMatrix` for each usable illuminant.

For mosaiced DNGs identified by LibRaw as Xiaomi, the host checks for a
specific reversal of daylight WB gains. The check uses no model list. It
requires empty `cam_xyz`, no pre-applied WB or original RAW filename,
unity AnalogBalance, positive finite AsShotNeutral, and valid D65 and A
matrices in either order. CameraCalibration must be identity at A and
diagonal at D65 with green at unity and red and blue in [0.50, 0.70].

The host compares green-normalized gains relative to AsShotNeutral at
4500, 5000, 5500, 6150 and 6500 K with zero tint. At the last three
whites both normal gains must exceed the shot by over 10% and rise
together, with blue rising over 1% overall. Omitting the D65 calibration
must restore rising red and falling blue across all five, lower blue by
over 4% from 5500 to 6500 K and bring both gains within 12% of the shot
at a common probe. Only then does the WB mapping use the D65 ColorMatrix
directly. LibRaw retains its original color transform and shot gains.

This heuristic runs per file. Unusual lighting can cause missed or false
detections. The slider position and image pixels have no part in the
decision. The following samples supply regression fixtures.

| Profile | D65 red, blue (denominator 128) | Sample or calibration source |
|---|---|---|
| Mi 10S (M2102J2SC) | 75, 74 | [PR #9](https://github.com/Shayt0ny/Spektra-Studio/pull/9) and [camera 0 metadata](https://github.com/L1daye/Thyme108-RAW/blob/76725d8ca3e4f6d59dbe6dbed8c50cfa2a72b435/app/src/main/java/app/camprobe/ThymeDngWriter.java#L473-L484) |
| Mi Note 10 | 73, 74 | [Adobe Community DNG](https://community.adobe.com/questions-675/color-temperature-control-for-dngs-from-xiaomi-mi-note-10-not-working-949712) |
| MI 9 | 70, 76 | [darktable #16888](https://github.com/darktable-org/darktable/issues/16888) |
| Redmi K30 Pro | 71, 82 | [nomacs #812](https://github.com/nomacs/nomacs/issues/812) |
| POCO M3 (M2010J19CG) | 76, 81 | [raw.pixls.us #4233](https://raw.pixls.us/data/Xiaomi/M2010J19CG/IMG_20201224_141323.dng) |

The host interpolates two WB matrices in reciprocal Kelvin when both temperatures
are known and distinct. Otherwise it uses the first valid matrix.
The As Shot readout, custom gains and neutral picker share this mapping.
Without usable calibration the host omits the readout and rejects custom WB.

`as_shot` keeps the decoder's original gains. Re-entering the rounded readout
as `custom` can change pixels. Each independent As Shot axis uses the
unrounded value. Both `compatible16` and `headroom` accept custom RAW white
balance. Raster inputs reject decode white balance.

`lens_correction: true` uses the pinned Lensfun profile when the camera/lens match is unique. Missing or ambiguous profiles and non-RAW inputs are explicitly `unsupported`
(LibRaw supplies the sensor decode; bundled Lensfun supplies calibration).

Camera curve and imported LCP extensions (2026-10-30): `hello.view_options`
advertises `camera_curve` and `lcp` on supporting native hosts. `decode` also
accepts `apply_camera_curve?: boolean` (default **false**),
`camera_profile?: <DCP snapshot>` and `lens_profile?: <LCP calibration>`.

RAW decoder selection (Windows 2026-10-31): `hello.raw_decoders` advertises
`["auto","libraw","candidate"]`. `decode.raw_decoder` takes those exact names,
defaults to `auto`, and is frozen with the per-photo decode/export snapshot
(`decode.rawDecoder` in a sidecar or pair hole). `libraw` uses the unchanged
official 0.22.2 decoder; `candidate` uses the isolated, pinned candidate module.
`auto` first tries stable decoding, then retries a failed RAW decode with the
candidate. Raster decoding and GPU rendering failures do not switch decoders.
The candidate contains the public Nikon HE/HE* implementation plus fixes,
not an official LibRaw HE release. Both failures are reported; an embedded
JPEG is never substituted for editable RAW. `metadata.raw_decoder` identifies
the actual backend (`libraw-0.22.2` / `candidate-f4956c4`). The module is loaded
only beside the host, never from PATH or the current working directory. Its
private ABI is same-build only; the host copies results and the module frees
its own allocations. Distribute the matching DLL and corresponding sources.

`camera_profile {session,name?,data?:byte[]}` reads a matching installed DCP
or parses a caller-supplied DCP (max 8 MiB), validates its camera model and
returns `{profile,reason?}`. Missing installed data returns `profile:null`;
the UI retains OFF and shows an unconfigured placeholder. Unsupported DCP
matrices/illuminants, mismatched cameras and malformed tables are explicit
errors, never replaced by a generic look. The snapshot carries version 1,
name, camera, description/copyright, and the supported DCP numeric tags.

With the switch OFF, neither pixel arithmetic nor a LUT is added. With it ON:
`LibRaw linear ProPhoto → optional lens correction → DCP colour/tone in
ProPhoto (colored_raw) → spk_open → unchanged physical film/print pipeline`.
This is a creative pre-film transform; its RGB primaries stay ProPhoto but
its tone is no longer the unmodified scene-linear decode. No transfer curve
is reinterpreted as sRGB/P3, and `input_cctf_decoding` stays false. Original
preview, no-film view and film exports all use the resident chosen source.
`metadata.camera_curve` reports `{applied:true,profile,input:"colored_raw"}`.
Neutral picking reads an uncurved RAW patch on demand; curve-enabled pairs
must pick neutral on their individual files first.

`lens_profile` is an immutable version-1 normalized Adobe Camera Model
calibration (name/lens/raw flag and bounded entries with focal, aperture,
distance, crop, projection, base/green/red/blue/vignette models). Each model
retains focal normalization, centre, scale and five coefficients. It overrides
database matching only when `lens_correction:true`; JPEG LCPs are refused for
RAW. Correction runs in sensor axes, including RAW-channel TCA, and an automatic
crop preserves the output dimensions without black borders. The imported
numbers are saved per photograph; deleting the library copy does not change
other saved photographs. UI XML intake is limited to 8 MiB and rejects DTDs
and entities; native normalized LCP requests are bounded to 2 MiB/4096 entries.
Polynomial coefficients are bounded to ±1e9, matching XML intake; large values
can be valid with a large focal normalization. Adjacent focal calibrations are
interpolated in log focal length by evaluating each coordinate map and falloff
in its own normalization, then blending those physical values. The evaluated
map/crop and vignetting gain retain finite/range guards; coefficients themselves
are never clipped or rescaled to force a result.
Frame export compares both curve and lens snapshots against resident decode
and privately re-decodes on a mismatch. A failed redecode leaves the previous
editor session intact. No method writes the original RAW or imported profile.

What a file is decoded *to* (the engine develops linear ProPhoto RGB, top row first; AGENTS.md traps 11–12): RAW through LibRaw; TIFF/JPEG/PNG through their embedded matrix/TRC ICC profile (D50 colorants to XYZ to ProPhoto, as ColorSync does); without a profile, 8-bit files are sRGB and 16-bit/float TIFFs are linear ProPhoto (the macOS decoder's rule for an untagged deep TIFF). TIFF: 8/16-bit integer and 32-bit float, RGB or grey, uncompressed/LZW/deflate/PackBits, strips or tiles; not BigTIFF or CMYK. RGB LUT ICC profiles use LittleCMS; malformed profiles are rejected explicitly. HEIC/HEIF/HIF supports SDR HEVC through libheif/libde265 with ICC or NCLX; PQ/HLG is explicitly unsupported. EXR supports flat first-part RGB/Y float32 data with embedded primaries or default Rec.709; deep EXR is unsupported.

### Sessions (one per open frame)
| method | params | result |
|---|---|---|
| `open` | `{path, decode?: {raw_mode?: "compatible16"\|"headroom", white_balance?: {mode: "as_shot"\|"custom", temperature_k?, tint?}, lens_correction?: boolean}, params?: <full or partial params JSON>}` | `{session: "<sid>", width, height, kind, metadata, params, detected_input, output_color_space, timings_ms: {decode, open}}` — any other `decode` key is `unsupported` |
| `redecode` | `{session, decode, preview_long_edge?:0\|256..4096}` | as `open` (same `session` id, params kept), plus negotiated temporary-preview/cache diagnostics above; on failure the old one is untouched (R2) |
| `close` | `{session}` | `{}` |
| `render_source` | `{session,display:"srgb"\|"display-p3",long_edge?,generation?,format?:"rgba8"\|"rgba16",canonical?:boolean}` | `{image,generation,source:"decoded",temporary_preview?}` + display-encoded current decoded source; film/grade edits do not affect it. Format defaults to RGBA8; negotiated RGBA16 is little-endian UNORM16, 8 bytes/pixel. |
| `pick_neutral` | `{session,x,y,side?:"left"\|"right"}` | `{temperature_k,tint}` from calibrated RAW source, normalized whole-source coordinates and 5×5 patch. Pair requires `side`, rejects gap/edge/other-hole samples, removes that hole's exposure gain, and retains calibration on cache hits. Non-RAW is unsupported. |
| `camera_exposure_reference` | `{session}` | `{available,source:"embedded-jpeg"\|"none",source_key,ev?,reason?,sample_count?,spread_ev?}` — read-only brightness measurement for a single RAW; advertised in `hello.methods`. |
| `set_params` | `{session, delta: {...}}` | `{params}` (the delta is applied transactionally: on error the session is unchanged) |
| `get_params` | `{session}` | `{params}` |
| `solve` | `{session, target}` | `<spk_solve JSON>` |
| `render` | `{session, tier: "live"\|"preview"\|"full", reprint?: bool, format: "rgba8"\|"rgba16", display?: "srgb"\|"display-p3"\|"prophoto", progress_id?}` | `{image, tier, reprinted: bool, negative_was_cached: bool, engine_progress_id, timings_ms: {engine, render, transform}}` + pixels |
| `render_view` | `{session, tier, adjustments, geometry, display: "srgb"\|"display-p3", format?: "rgba8"\|"rgba16", long_edge?: 0, generation, progress_id?}` | `{image, tier, print_cached, generation, timings_ms: {print, post, readback, total}}` + requested display pixels |
| `scene_latitude` | `{session, request: {...}}` | `<spk_scene_latitude JSON>` |
| `overscan_geometry` | `{session}` | `<spk_overscan_geometry JSON>` |
| `preview_stock_lut` | `{session, print_stock, tier?: "preview", format, display?}` | `{image, lut: <spk_preview_stock_lut JSON>}` + pixels; the LUT's own output space (catalog `output_color_space`) is the source of the transform |
| `cancel` | `{session, progress_id}` | `{was_running}` — handled on the reader thread: the request carrying that `progress_id` is cancelled if running (`spk_cancel`) or refused with `cancelled` when it reaches the worker |
| `progress` | `{session, engine_progress_id?}` | `<spk_progress JSON>` of the session's last render (queued behind the worker, so it reports a finished render, not one in flight; live progress is the `progress` event) |

`reprint: true` uses `spk_reprint` (print-side edits only; API-SPEC §2); the host
falls back to `spk_render` and reports `reprinted: false` when the engine refuses.

`camera_exposure_reference` compares at most 8192 cached samples of the current
RAW decode (including the selected camera profile and RAW tone) with a proven
embedded camera JPEG, bounded to 768 pixels on its long edge. It linearizes the
JPEG's sRGB luminance and estimates a middle-tone exposure ratio. Missing JPEG,
insufficient unclipped samples, mismatched framing or inconsistent tone response
returns `available:false` with a reason and no EV. A bitmap thumbnail or a
decoded substitute cannot satisfy the reference. Public `thumbnail.source`
retains its existing `"embedded"` spelling. This method neither changes params
nor decodes/uploads another full RAW. `source_key` identifies the file's
path/size/mtime, decode options and source dimensions; film parameters do not
affect it. A changed source is refused rather than paired with old samples.
Clients must reject replies after a newer edit, source/session, decode or host
lifetime. Applying a successful result is a separate explicit baseline edit;
saved previews and exports never invoke this method automatically.

### Export
| method | params | result |
|---|---|---|
| `export_image` | `{session, path, format: "tiff16"\|"tiff8"\|"jpeg"\|"png", quality?: 92, color_space?: "sRGB"\|"display-p3"\|"prophoto", long_edge?, overwrite?: false, progress_id?}` | `{path, width, height, bytes, color_space}` |
| `write_image` | `{path, format, quality?, color_space, width, height, source_path?, overwrite?: false}` + rgba16 LE payload (top row first, encoded in `color_space`) | `{path, width, height, bytes, color_space, exif_copied}` (R1) |
| `export_cube` | `{print_stock, path, overwrite?}` | `{path, size}` — the baked print LUT (`spk_print_lut_table`), domain 0..1 of normalised negative density |
| `export_di` | `{session, print_stock?, path, overwrite?}` | `{path, width, height, bytes, di: <spk_export_di JSON>}` — 16-bit TIFF of normalised negative density, no ICC (it is not a colour space) |

Files carry EXIF (TIFF Exif IFD, JPEG APP1, PNG eXIf): Make, Model,
LensModel, DateTimeOriginal, ExposureTime, FNumber, ISO, FocalLength, the
written PixelX/YDimension, Orientation 1 (the pixels are upright) and
Software. `export_image` takes them from the session's file, `write_image`
from `source_path` (rebuilt from the parsed fields, not a byte copy of the
source's EXIF; maker notes are not carried). Standard self-contained EXIF
shooting values additionally retain their original type, count and rational
bytes, including exposure program/bias, 35 mm focal length, metering/flash,
original/digitized timestamps and subsecond/timezone fields, lens specifications
and camera/lens serials. Retention is limited to 16 KiB per tag and 32 KiB total;
unknown tags, MakerNote, GPS, source pointers and stale pixel dimensions are
excluded. The host rewrites output dimensions and upright orientation. An
exposure bias of zero remains present.

On Windows, PNG `probe` and `open` also fill missing shooting fields from the
installed read-only Windows property handler when a bounded Adobe XMP text
packet is present. Existing eXIf values win, including a zero exposure bias.
This covers capture date, shutter, aperture, ISO, focal length, 35 mm focal
length, exposure program and exposure bias; file modification time is never
used as a capture date. Standard uncompressed Adobe iTXt is supported. Legacy
tEXt is recognized but fields depend on the installed handler; compressed,
malformed or oversized packets are skipped, leaving missing metadata absent.
The gate limits XMP to eight packets and 1 MiB total. Pixel decode and source
files are unchanged. Windows host/candidate binaries link system `ole32` and
`propsys`, which are explicitly admitted by the strict DLL dependency check.

Files: every writer embeds an ICC profile for its `color_space` (the bundled
`io/sRGB.icc`; generated v2 matrix/TRC profiles for Display P3 and ProPhoto),
writes a hidden `.<name>.partial-<pid>-<n>` beside the destination and renames
it into place, and refuses an existing destination unless `overwrite` (§7.8
"files land whole"). PNG is 8-bit. TIFF is uncompressed, little-endian.
Legacy `export_image`'s `long_edge` downsamples in linear light (area average) after the output
transform's matrix and gamut step, before the curve.

### Complete frame export and resident views (additive, protocol 1)

#### Per-frame film bypass (`no_film`, 2026-10-28)

`hello.frame_options` includes `"no-film"` for export/proof.
`hello.view_options` includes `"no_film"` when this host implements the source
choice. A client must check that capability before promising bypass behavior;
older hosts do not implement it. `render_view`, `export_frame` and
`render_proof` accept optional `no_film: boolean`, default `false`. An explicit
non-boolean value, including null, is a `bad_request`. This is a request option,
not an engine parameter or a replacement film stock.

For ordinary output, `true` selects the current decoded **linear ProPhoto**
source instead of the film print. It encodes that source as float working RGB
and runs the same Post-Dev, output geometry, colour conversion and proof chain.
Highlights remain unclipped until the normal Layer 2 output boundary, so a
negative Post-Dev exposure can recover source values above 1. The source's own
native dimensions are reported as `image.source_width/source_height`; crop and
rotation in `geometry` still determine the output. `source_geometry` is ignored
for these requests, leaving the dormant film/date crop untouched. Film edge,
date exposure, scene-placement fit and the film's DI-view LUT are not applied.
Other supplied `params` are still validated/applied as the frozen film settings.

Bypass never populates or replaces the film-print cache and reports
`print_cached: false`. Turning it off can reuse the existing random film result.
A half-frame pair rejects ordinary bypass at both host and native-view
boundaries, including private/background exports. `export_cineon` and
`render_proof` with `format: "di"` **reject** `no_film: true` with `bad_request`: they
retain the negative, source-geometry and ungraded Cineon behavior below.

`render_view` and `export_frame` are independently advertised by `hello.methods`.
The new desktop requires `export_frame` to save an edited frame; it must show an
incompatibility message rather than silently use an incomplete legacy export.
The old `render`, `export_image` and `write_image` contracts remain available.

`hello.view_formats:["rgba8","rgba16"]` advertises the additive high-precision
view transport. `render_view.format` defaults to `rgba8` for older clients;
`rgba16` is little-endian display-encoded RGBA UNORM16, eight bytes per pixel,
and its `image.row_bytes` is `width * 8`. The desktop requests 16 bits only
when advertised and the active GPU is not AMD/Radeon, keeps exact codes in a WebGL2 RGBA16UI texture and performs
interpolation in float. Where `drawingBufferStorage` and
`EXT_color_buffer_float` actually accept RGBA16F, the SDR drawing buffer is
float16; otherwise it falls back to RGBA8 without prematurely rounding the
source texture. This is not HDR, nor a claim that a monitor outputs 10 bits.
The AMD/Radeon compatibility path requests RGBA8 for both processed views and
decoded source views. `desktop/src/host/previewFormat.ts` owns this decision;
display-cache descriptors use the same policy, including original and
processed snapshots, so old RGBA16 keys cannot warm the AMD-safe path.
The active native GPU name is used, falling back to the capability GPU name
only when needed; CPU/build strings do not determine display precision.
NVIDIA/Intel retain advertised RGBA16. This is a client display policy, not a
change to native format capabilities or the wire schema.
Navigation/histogram/thumbnail and export-proof targets remain RGBA8.
The print/export computations
and exported bit depth are unaffected by the display buffer choice.

`hello.export_spaces` advertises the supported recipe wire names: `sRGB`,
`display-p3`, `prophoto`, `adobe-rgb`, `rec2020`. The latter two are Adobe RGB
(1998) and ITU-R BT.2020 with their own transfer functions and generated ICCs
from the baked colour-space primaries, not merely different profile labels.

`export_frame` accepts JSON only (nonempty binary payloads are rejected):

```json
{"session":"s1", "source_path":"D:/photos/example.ARW",
 "params":{"output_color_space":"ProPhoto RGB","output_cctf_encoding":true},
 "decode":{"raw_mode":"compatible16"},
 "adjustments":{}, "geometry":{},
 "path":"D:/exports/example.jpg", "format":"jpeg", "quality":92,
 "color_space":"display-p3", "long_edge":0, "overwrite":false,
 "progress_id":"unique-export-job"}
```

`params` is a complete engine parameter snapshot in the existing flat wire
format, including the enabled feature gate. `adjustments` and `geometry` use
the desktop sidecar schema (camelCase); omitted fields receive neutral defaults.
`format` is `jpeg`, `png`, `tiff8` or `tiff16`. A session can be omitted if
`source_path` is supplied; the host decodes and opens one private session,
exports without a preview, and releases it on success, cancellation or error.
When a supplied session has different effective decode options from the
snapshot, the host privately reopens its source so a pending white-balance edit
cannot be omitted. The editor session is preserved. A matching session reuses
its full print or negative cache.

Processing order for both new methods is: encoded ProPhoto RGBA16 print on GPU
-> float32 ProPhoto encoded-domain post adjustments (middle grey 0.3857)
-> geometry and 16-bit quantization -> resize and 16-bit quantization
-> output conversion -> one CPU readback. `export_frame` retains CAM16 output
gamut compression with **lightness compression disabled** because the print
already applied its lightness shoulder. As on Mac, the target chroma knee
also runs on same-space ProPhoto exports. This corrects the former Windows
double-shoulder / same-space bypass; legacy methods retain their old processing.
`render_view` uses ordinary display conversion. `long_edge`
limits the final cropped result; zero keeps its native dimensions. The print
cache depends on session, source size and film/print parameters. Grade,
geometry, size and display changes reuse it and do not generate new grain.

An optional `scene_placement` carries target-independent copied placement
intent (highlight/shadow pullback, rolloff, maximum lift, norm and percentiles).
After applying the source/decode/film snapshot, the host obtains that target's
`scene_latitude` fit and applies its complete `params_delta` before rendering.
An invalid or incomplete fit rejects the job; it never silently drops the edit.

### Export soft proof (`render_proof`, additive, protocol 1)

Advertised independently in `hello.methods`. Accepts the same immutable source,
params/decode, adjustments/geometry, format, color_space and long_edge snapshot
as `export_frame`, plus `proof_long_edge` (integer 1–4096), `display` (`srgb` or
`display-p3`), `generation`, and `progress_id`. It accepts no image payload and
does not require or write a target path. `format:"di"` uses the dedicated
Cineon contract below and requires `export_cineon` capability as well.

The shared export chain runs at **the recipe's actual file dimensions**, then
quantises to its chosen 8/16-bit codes. Only then does the GPU downsample for
the proof and convert from the file's encoding to the requested display.
The host returns bounded RGBA8 pixels tagged with their actual display space:
`{image,generation,file_width,file_height,color_space,bit_depth,print_cached,
compression_simulated:false,stats,timings_ms}`. `stats` contains `pixels`,
`moved_fraction` (CAM16 knee acted), `outside_fraction` (pre-knee chroma exceeds
the target), and `clipped_fraction` (any encoded channel at/past 0 or 1).
These count **file pixels before proof downsampling**, matching the Mac counter
definitions. `color_space` names the file; `image.color_space` names the display.

The depth quantisation follows the actual Windows file. Mac's proof currently
keeps its UNORM16 texture until ImageIO's eventual depth conversion; this Windows
proof deliberately includes the selected file-depth quantisation. JPEG proof
is **before lossy compression**, as on Mac: it does not simulate JPEG artifacts.
Only bounded display pixels cross IPC. Full-tier film cache, private-session
lifetimes, snapshot semantics and cancellation follow `export_frame`.
Clients debounce recipe edits, cancel obsolete jobs, verify `generation`, and
hide the old image while a new proof is pending. Missing capability is an explicit
message; the editor canvas is never substituted as an export proof.

### Cineon Digital Intermediate (`export_cineon`, additive, protocol 1)

This independently advertised method accepts the same frozen session/source,
decode, film parameters, scene placement intent, geometry, path, overwrite and
progress ID as `export_frame`. The host keeps the current editor pipeline and
finished print intact, reuses its negative when valid, and runs a separate DI
print pipeline. It always writes native-size 16-bit Cineon in ProPhoto primaries;
the recipe's ordinary colour-space, resize, format and Post-Dev fields do not
change these log codes. Committed crop/rotation remains part of the photograph.

The main TIFF page has **no ICC**, and EXIF ColorSpace is Uncalibrated (65535).
An sRGB-tagged reduced second page shows the codes through the shipped DI view
LUT. Both exact bundled `.cube` files (to ProPhoto RGB and to Rec.709) are copied
beside the TIFF once per directory, without replacing existing different files.
The response adds `encoding:"cineon"`, `primaries:"ProPhoto RGB"`,
`color_space:"untagged Cineon"`, and `view_luts:[paths]`; binary payload is empty.
Legacy `export_di` still means normalized density and is **not** this method.

`render_proof` with `format:"di"` runs the same file-size Cineon/geometry path on
the GPU, then the bundled view LUT before display conversion/downsampling. It
returns `encoding:"cineon"`; ordinary output-gamut statistics are inapplicable
and are not shown. Only the bounded proof image is read back. The ordinary DI
editor and regular image exports likewise apply the shipped LUT **before**
ProPhoto Post-Dev, at float precision with Mac's binary16 LUT storage and
UNORM16 stage boundaries. A missing/malformed table is an explicit error.

`render_view`, `export_frame`, `render_proof`, and `scene_latitude` accept
an optional `source_geometry` with the same geometry shape. Its complete
crop/angle/quarter-turn/flip state is applied atomically with `params` before
metering and film exposure; `{}` resets all source geometry fields. Film
Edge/date use this held crop, with identity post geometry. The float source
resampler retains RAW headroom, and crop size becomes the physical film gate.
`render_source` and neutral sampling always use the unchanged decoded original.
Omitting `source_geometry` preserves the current state for legacy clients.

`render_view.image` also reports `source_width`, `source_height`, `processed:true`
and the applied `geometry`. Source dimensions are the full-resolution film
canvas (including Film Edge), independent of preview tier or display scaling. The client must skip its old post-processing and
must not crop the result a second time. `generation` is echoed for stale-result
rejection. Fit previews can use a full-source print with a bounded output size;
100% views request native output, subject to the canvas texture-size limit.

`export_frame` returns `{path,width,height,bytes,color_space,print_cached,
exif_copied,timings_ms}` and **zero binary payload bytes**. `timings_ms` contains
`print`, `post`, `readback`, `encode_write`, and whole-call `total`; private opens
also include `source:{decode,open,raw?}`. Open/redecode's optional `raw` diagnostics
contain `open`, `unpack`, `process`, `convert`, `total` (milliseconds),
`openmp_enabled`, and `workers`. Engine upload is included in `open`, separate
from decode. UI logs separately measure request and first-display latency.

Batch clients freeze snapshots before starting and submit them in order; they
do not select each frame in the editor. `cancel` can use an empty `session` plus
a unique `progress_id` for a private export. Queued work is refused; active RAW
decode/encode checks cancellation at the next safe boundary. A cancelled encode
does not rename its temporary file into place. Current execution is serial;
no second RAW decode or GPU render is started concurrently.

JPEG uses accurate integer-DCT libjpeg-turbo with SIMD for Q1–95. Q96–100 retain
the previous floating-DCT encoder because integer-DCT substitution failed the
high-quality fidelity gate; sampling remains 4:2:0 at Q<=90 and 4:4:4 above 90.
PNG uses libpng plus zlib-ng at compression level 3, RGB8 lossless. Both stream
rows to the atomic temporary file and preserve ICC/EXIF. TIFF retains its
existing bit depth and uncompressed default; the complete-frame path
writes it in bounded chunks without constructing a second full-file buffer.

Before a private batch source is decoded, the host may suspend existing editor
image caches to an owned temporary file. The exact source, negative and print
bytes, aliases and pipeline state are preserved; no random effects are
regenerated. The editor restores lazily before its next source-touching call.
Closing it removes the snapshot without restoring it. A temporary-file failure
returns `io_error` and retains either the original GPU data or a recoverable
disk snapshot. Cancellation and failed private exports retain the editor.
Temporary files use delete-on-close lifetime on Windows. This lowers peak
residency at the cost of disk I/O and one restoration when returning to editing;
it does not add concurrent RAW decoding, GPU rendering or CPU encoding.

Events: `{"event": "progress", "session", "progress_id", "fraction", "stage"}`
(stages `render`, `transform`/`encode`, `done`; emitted only for requests that
carry a `progress_id`).

Errors: `decode_failed` (unreadable/unsupported file), `not_found` (no such
file or session), `bad_request` (a malformed parameter, or the engine's
`SPK_ERR_USER`/`INVALID_ARG` — including the refused features in
`capabilities.backend.unsupported_features`), `unsupported` (an unknown method
or decode key), `engine_error`, `cancelled`, `io_error`, `internal`.

If the engine cannot start (no Vulkan driver), the host still answers `hello`
with `backend.available: false` and `backend.error`, and every engine method
fails with `engine_error`; `probe` and `thumbnail` still work.

Lavapipe (Mesa's CPU Vulkan) works as a fallback device: the engine accepts its
unfused `fma` and, after a probe at start-up, storage buffers past its
advertised 128 MiB range; both are stated in `backend.math_mode`.

## 4. Packaging layout

The host build stages a self-contained directory per platform:

```
build/host-linux-x64/            build/host-win-x64/
  spektralab-host                  spektralab-host.exe   (static libstdc++/winpthread)
  engine/                          engine/
    <baked resources>                <baked resources>
    vulkan/*.spv                     vulkan/*.spv
    io/sRGB.icc                      io/sRGB.icc
  licenses/                        licenses/
```

`desktop/` packaging copies the matching directory into the app's
`resources/host/` (renamed to Tauri's sidecar names by the frontend's
packaging). The Tauri core (Rust) launches
`resources/host/spektralab-host[.exe] --resources resources/host/engine`.
In development, `SPEKTRALAB_HOST_DIR` overrides the directory.


### TIFF lossless compression and embedded preview (F16)

`hello.tiff_options` advertises `lzw` and `preview-page`. `export_frame` accepts
`tiff_compression: "none" | "lzw"` (default `none`) and `embed_preview: boolean`
(default `false`) for TIFF only. Invalid values and non-default TIFF options on
JPEG/PNG fail explicitly. The frontend checks these capabilities before writing;
old recipes retain their uncompressed/no-preview behavior. The legacy writers
keep their previous defaults.

LZW is TIFF early-change, MSB-first, independently restarted per strip, using a
bounded dictionary/output slab. It never builds a full compressed image in RAM.
A preview is IFD1 with NewSubfileType=1, long edge at most 2048, 8-bit RGB and the
same ICC as the actual file: bilinear resampling/quantization of those exact file
codes, not a second film render. Requested previews exist even for small files.
Both pages use the selected compression. Directory and strip offsets are patched
in the temporary seekable file before the existing atomic commit.

`export_cineon` accepts the same compression option but always embeds its
2048-edge sRGB view preview; its primary remains untagged 16-bit Cineon codes.
Neither TIFF option changes the file-resolution soft proof's pixel processing.

### Desktop settings, diagnostics and optional agents (F17/F18)

The Memory settings page reads the existing `memory_report` ledger serially,
at most once per two seconds while visible. It reports engine GPU allocations,
decoded sources, negative/print caches, reusable buffers, and separately the
bytes suspended to temporary files. These are not process RSS, total driver
VRAM or an operating-system memory limit. No duplicate sampler is presented as
the engine's ledger. Windows currently uses serial GPU/RAW work, bounded transfer
buffers and idle reclamation; Mac's unified-memory reserve/working-set override
is not exposed as a fictitious Windows cap.

The Tauri `frame_cache_status`, `frame_cache_configure({capBytes})` and
`frame_cache_clear` commands control only checked display-cache entries. The UI
allows 0–64 GiB (0 disables caching), shows actual usage/path and refreshes after
configuration or clearing. The store's 64 MiB per-entry limit and source/engine
fingerprints remain enforced by Rust. Original images, sidecars and exports are
not cache entries. Browser-only development explicitly reports these native
controls as unavailable.

Diagnostic copying and ZIP saving are user initiated. The default report includes
app/engine versions, GPU/API, negotiated methods/formats and the engine memory
ledger. The ZIP also carries settings, previous-session clean-exit status and
the newest five owned logs (at most the last 4 MiB per file). By default, paths,
arguments and the host stderr tail are omitted from the summary; entire log
records containing paths or image filenames are omitted conservatively. An
explicit opt-in includes them. No image pixels are included and nothing is
uploaded. ZIP entries use CRC32, UTF-8 names and store-only compression. The
destination must be a new `.zip`; a synced temporary is atomically published
without overwriting an existing file. An unwritable destination reports failure.

Native commands `diagnostics_get`, `diagnostics_set({settings})`,
`diagnostics_clear_logs` and `diagnostics_save_bundle({path,summary,includePaths})`
back these controls. Settings are `{level:"error"|"info"|"debug",per_node,
export_job_log,days,megabytes,files,directory}`. Retention defaults to 7 days,
100 MB and 20 files; supported ranges are 1–365 days, 10–10000 MB and 1–500
files. The oldest owned files are removed at startup, after changes and every
60 seconds while the host is idle. The exact active log is preserved; older
rotations can be removed. Only regular owned files are candidates; foreign
names, symlinks and reparse entries are excluded, and a linked log-directory
root is rejected. Cleanup failures remain visible. Changing the directory
applies on the next app launch; existing logs are not moved or deleted.

Core log level applies immediately; host verbosity and per-node instrumentation
apply at the next engine restart. The visible warning explains the synchronization
and diagnostic overhead. With instrumentation enabled, `render_view` and
export/proof log the actual `spk_progress` node timings; normal operation does
not pay for those timings. Optional per-export job logs (off by default) save
the frozen request, completed result and complete host-call duration beside the
output, without image data. Job-log write failure does not turn a successfully
saved photograph into a failed export. Windows keeps its existing bounded
allocation/idle strategy and does not claim a Mac process-footprint sampler or
an operating-system hard memory cap.

The update button makes an anonymous, no-cookie/no-cache, five-second request
to the official GitHub releases endpoint, only after a click. It examines the
latest 30 public stable releases and requires an uploaded, nonempty Windows x64
asset (explicit Windows/win64 and x64/amd64 naming, supported archive/installer
extension) and official repository release/download URLs. Mac-only, ARM,
source/debug, draft and prerelease assets do not qualify. Comparable release
tags are `spektralab-vX.Y.Z`, `vX.Y.Z`, or their `-windows[-x64]` variants.
No match is **not** "up to date"; network/HTTP/version failures are shown as
failures. Available updates only open the release page; no download, install,
or restart occurs automatically. CSP permits only the GitHub API in addition
to existing local connections.

Agents settings uses `agent_access_get` and `agent_access_set({enabled})` to
display and change explicit local access (off by default). The response is
`{enabled,runtime_available,executable,command,mcp_config}`. Missing bundled
runtime is shown as unavailable. `agent_cli_install` returns the exact managed
wrapper path; `agent_cli_uninstall` only removes the owned wrapper. The UI does
not modify PATH. MCP configuration is copied only on request. Moving the app
requires reinstalling the wrapper so its absolute target remains valid.

## Half-frame pair source and immutable export

`open_pair {path,pair,params}` and `update_pair {session,pair,params}` use the
stored HalfFramePair schema. An update preserves the session ID and leaves the
negative cache intact when only per-hole print/Post-Dev settings change. Source
changes compose sequentially decoded, bounded binary16 hole caches into one
linear ProPhoto strip with an unexposed gap. Fresh and cached hole samples use
the same quantisation. Automatic exposure is measured per hole; the composite
is not metered globally. Pair `solve both` solves the paper without measuring
the gap as scene content.

Open/probe replies and every `render_view` carry `pair_info`: left/right source
dimensions, availability/error, metadata and optional metered EV, plus two
normalised gate rectangles for the current display canvas. Partial sources can
be previewed, but direct export and proof require both holes to be readable.
Export/proof requests include the frozen pair recipe; a source snapshot that
differs from the editor is composed privately and does not discard its cached
negative. Per-hole print trims and Post-Dev run in the engine on the same
negative, preserving grain; Cineon exports intentionally bypass print layers.
Automatic per-hole readings include `metered_for`, an opaque token of the real
file stamp, decode, source geometry and metering intent. The pair recipe saves
it as `meteredFor` with `meteredEV`; matching finite readings survive reopening
and private export after placement changes. Invalid/stale tokens are measured
again. Computed reading adoption does not invalidate the existing negative;
a genuinely different validated reading does change its source signature.

A pending `scene_placement` on a pair includes its selected source-hole
`region:[x0,y0,x1,y1]`. For the right hole, `scene_placement_side:"right"` maps
the fit's active/knee/room fields to the B curve while retaining shared norm,
rolloff and max-lift. An invalid fit fails instead of silently exporting an
unfitted or wrong-hole edit.

## User CLI and MCP

RAW filename recognition is shared with the desktop importer, including ARI,
BAY, K25 and GPR. Recognition only selects LibRaw; support for a particular
camera and compression variant still depends on the bundled decoder. Unsupported
variants return a decode error rather than being treated as a supported format.

The bundled agent layer is a distinct user protocol, documented in
`AGENTS-CLI.md`. It exposes the pinned Mac's twelve strict tools and edit schema,
reuses TypeScript snapshot/wire/export helpers, and uses this native host for
all image operations. A persistent MCP workspace retains one host/session.
The app's `--agent-files` mode reuses the native SidecarStore and serves only
status, access-checked begin/end, sidecar load/save, saved recipe reads, and
the two pixel-affecting app rendering preferences. Each tool freezes the latter
once; only a missing preference file permits the shared defaults.
An OS lease excludes simultaneous GUI batches/agent operations and dies with
the owner process. A UI timeout ends only its wait: the native operation keeps
the lease until its reply or confirmed child exit. Restart kills and reaps the
old host before starting a replacement; late replies are isolated by generation.
Cancel, ping and shutdown remain available while that lease is held.
The GUI receives `{revision,paths,all}` change journals
(last 64 unique paths; `all` persists after overflow), checks on focus/timer and
protects unsaved snapshots from overwriting external sidecar edits.

Full exported images never pass through the agent's JSON transport. MCP image
content is limited to requested small JPEG previews, whose temporary files are
removed after reading. Source photographs and occupied explicit preview paths
are protected. Access is off initially, rechecked on every tool, and revoking
it affects the next call without restarting MCP.

### Studio local masks (Windows 1.0.0-win.1; additive protocol 1)

`hello.view_options` advertises `local_masks`. `render_view`, `render_proof`
and `export_frame` accept optional `adjustments.localMasks`, persisted in the
same adjustments object and copied into frozen batch/private export snapshots.
Missing/empty means the previous pixels and render path. The global
`adjustments.enabled:false` bypasses local adjustments as well.

Each of at most eight masks has `id` (unique nonempty string, <=80 chars),
`name` (<=100 chars), `kind` (`linear`, `radial`, `brush`), `enabled` and
`inverted` booleans, `amount`/`feather` in [0,1], normalized `start`/`end`
points `{x,y}` in [0,1], `radius` in [.002,.4], `strokes`, and `adjustments`.
The local grade contains eight required numbers: `exposure` [-3,3],
`contrast`/`brightness` [-50,50], `saturation`/`temperature`/`tint`/
`highlights`/`shadows` [-100,100]. No local curves or film parameter changes.
The renderer ignores UI identity/name and rejects malformed render values.

Coordinates refer to the complete rendered print (including a film gate if
present), before final crop/rotation/flips. Linear coverage decreases from
start to end, centered at their midpoint; feather spans the fraction of this
distance. Radial start is the center and end sets ellipse radii, with minimum
.005 per axis; feather is the soft fraction of each radius. Brush strokes
store normalized `points` (1..1024), `radius` relative to the shorter print
side, and boolean `erase`. Max 128 strokes/mask, 8192 points across all masks.
Derived brush coverage uses a fixed 1024-pixel long edge, bilinearly sampled
at every print pixel; addition uses max coverage, erasing min(coverage,1-stamp).
It is independent of preview/export size. UI raster data is never serialized.

After global Layer 2, each mask blends an encoded-ProPhoto local grade into
the previous result, in list order, then the common geometry/output transform
runs. Inversion precedes amount. Native GPU preview, navigator/histogram,
proof and saved files therefore share the same local grade. Print cache and
measured material data are unchanged. No AI segmentation; creation UI is for
single photographs. Pair rendering can carry the frozen adjustments but the
mask authoring controls are disabled in pair mode. Old Mac top-level `masks`
remain unmodeled/preserved and are not reinterpreted as Studio masks.

Regression: `engine/tests/host_local_masks.py` fails on the previous host
(`local mask was ignored`) and covers all three shapes, erasing/inversion,
inactive masks, crop+turn+flip, film/no-film, Post-Dev bypass, TIFF8/16 proof
equality, private exports, bad requests and print-cache isolation.

## Research instant paper / authored ink (source work, 2026-11-03)

`hello.view_options` adds `instant_paper`, `instant_framing` and `instant_output`. `render_view` accepts optional
boolean `instant_paper` (default true). False returns the photo alone for
crop editing and automatic tone measurements. File/proof exports always
apply the instant output stage, with the user-selected border state. The loaded profile's
`support: integral_reflection` selects this stage; clients cannot supply a
paper stock or colour palette to the renderer. No-film and ordinary stocks
retain their previous output. Legacy 35 mm overscan/date and separate
print/DI are rejected for integral profiles before mutating session params.

Optional `adjustments.instantNotes` contains `mini` and/or `polaroid600`:
`{allowImage:false, strokes:[{color:"gold", tip:"paint", width:1,
points:[[8,76,.85],[40,77,1]]}]}`. Width/XY use physical mm; pressure is
0.1..1. Colour is gold/silver/black; tip fine/paint/chisel; width 0.2..3 mm.
At most 128 strokes per format, 2048 points per stroke, 8192 points and
5000 mm travelled per format. Coordinates must be finite and inside the
paper. Malformed render data is rejected; UI decoder drops invalid layers.
Ink defaults to the white margin, with explicit `allowImage` for photo
signing. It belongs to the output object, independent of Post-Dev enable.

Optional `adjustments.instantFraming` is a per-format object, e.g.
`{mini:{x:0.6,y:0.4,zoom:2,turns:1,flipH:true}}`. Each placement requires
finite x/y in 0..1, zoom in 1..8, integer clockwise quarter-turns in 0..3,
and boolean flipH. Missing placement uses .5/.5/1/0/false. Focus coordinates
are in the rotated/mirrored photo, after ordinary source geometry. The
renderer clamps the focus to keep the physical window covered. Paper and
handwriting stay fixed. Invalid selected-format data is rejected; the UI
decoder drops invalid format entries. Photo-only `instant_paper:false`
bypasses this placement too. Export/proof always use it. UI composition uses
two bounded snapshots on entry and local rAF Canvas2D during gestures, then
commits framing and optional source-crop reset as one undo step on Save.

Optional `adjustments.instantOutput` is per format:
`{mini:{border:false,resolution:800,mtf:false}}`. Missing settings preserve
border=true, resolution=0 (source detail), mtf=false. Border/mtf must be
booleans; resolution is 0 or an integer 256..4096. MTF=true is supported
only for historical `polaroid600`, not Instax or ordinary stocks. These
output settings apply even when Post-Dev enabled=false. They change neither
the loaded material profiles nor the film/print cache.

Border=false returns the selected rectangular image window with the same
focus, turns, mirror and photo processing. It does not use the
`instant_paper:false` editing bypass. Margin ink is hidden but remains saved;
image signing is included when allowImage=true. Source dimensions describe
the selected window, and clients retain identity processed geometry. The
writing/framing dialogs temporarily request border=true without saving it.

Resolution limits only the image-detail working long edge, not final file
dimensions. The framed image is area-integrated in linear ProPhoto before
resampling and compositing the unaffected paper/ink. Optional T-600 MTF uses
the pre-2008 sheet p.3 two-Gaussian fit (.746956 at sigma .061629 mm,
.253044 at .197801 mm), at up to 32 working px/mm. The fit is approximate
over 0..3 lp/mm (max absolute MTF residual ~.0081); higher frequencies are
extrapolated and no modern 600/i-Type/camera calibration is implied.

The paper stage runs after photo grade/local masks/geometry and before output
resize/colour conversion. It fills the fixed window using the selected
focus/zoom/orientation without stretching, composites premultiplied ink in
linear ProPhoto, and leaves ungraded photo pixels unchanged when detail processing is off. Neutral opaque
paper includes deterministic millimetre surface relief, cut edges and a
recessed window seal; mini and legacy T-600 have separate surface parameters.
This is a fixed-light appearance approximation, not measured gloss/BRDF. The bounded
CPU ink ROI has deterministic pigment/fixed-light finish, then one GPU paper
pass; no external border images or Python runtime. Frame `source_width` /
`source_height` describe the complete paper at native scale. Clients display
that output with identity processed geometry, while preserving the original
photo geometry for editing. Lighttable uses reflection/front light for the
complete paper and ink, never the transmission lamp.

Published mini overall/window dimensions: 54x86 / 46x62 mm. Legacy T-600:
88.9x107.95 / 79.375x79.375 mm. Top placement is inferred (mini ~7 mm from
official illustration; T-600 equal top/side), not measured factory tolerance.
Paper gloss/texture, chemistry and metallic BRDF remain uncalibrated. See
`WINDOWS_MATERIAL_STUDIES.md` and `engine/resources_research/NOTICE.md`.
Native gates: `gpu_vulkan_instant_paper.cpp`, `host_instant_paper.py`.
See `WINDOWS_INSTANT_DETAIL.md` for manufacturer sources and reference scope.

## Windows renderer selection (2026-11-10)

One Windows application offers GPU or CPU on every launch. Before selection,
`host_state` reports `{phase:"choosing",preferred:"on"|"off"}`; neither
native renderer is initialized. `gpu_acceleration_set({mode})` accepts only
`on` (GPU) or `off` (native CPU FP64), persists the preference, and starts
the selected host. Old stored Auto/Hybrid preferences migrate to On; a stored
Off preference remains Off. The launcher still requires a choice each time.
Restart requests do not bypass the choosing state.

There is one `HostManager`, one framed request namespace, and only
`host-state` / `host-event` channels. Settings switches save pending edits,
then stop and reap the old host before starting the other. Batch export or
unresolved/unsaved edits refuse a switch. The earlier `cpu_host_*` commands,
private CPU event channels and background refinement controller are removed.
There are no separate CPU-only/Hybrid/65-cube product build features.

GPU keeps CPU binary64 setup and uses hardware GPU FP32 image processing for
previews, proofs and files. CPU passes `--cpu`, enables native binary64 image
processing, and disables hardware output; it retains the original film,
print and scan node ordering. Startup validates the selected processor and
precision instead of trusting a saved label. GPU initialization failure stops
the failed process before starting CPU, with the actual device and reason
reported to the UI. No secondary CPU process refines a live GPU preview.

Rust-enriched `hello.acceleration` reports `mode`, `processing_device`,
`reason` and the existing `cpu_export` availability marker. The marker does
not select a separate export worker. Actual engine details remain in
`hello.capabilities.backend`, including working precision and render core.
The native host's top-level `hello.backend.api` is `cpu` or `vulkan`.

View/file requests use the selected host and retain its process-local session
ID when applicable. Files freeze source path, decode/pair, physical params,
adjustments and geometry before queuing. `export_frame`, `render_proof`
and `export_cineon` require the frozen `source_path`. Host switches invalidate old sessions and pending render
generations before re-opening the current source. Native cancellation still
checks node/chunk boundaries, including independent IIR lines.

### Runtime device-memory recovery (2026-11-22)

On Windows, a failed GPU render reporting `VK_ERROR_OUT_OF_DEVICE_MEMORY`
(`VkResult -2`) or the native compatible-heap memory-budget error transitions
the shared worker to native CPU FP64. The GPU process is stopped and reaped
before CPU startup; no concurrent GPU/CPU pipelines are retained. System commit
shortages, host-memory errors (`VkResult -1`), cancellation, file failures and
device-lost errors are not classified as device-memory recovery.

The editor retains its current in-memory sidecar and reopens the selected
source on `host-state: ready`. A complete frozen `export_frame`, `render_proof`
or `export_cineon` request is replayed once without its expired process-local
`session`. Source/decode/pair, physical parameters, adjustments, geometry,
seed, original dimensions, encoding/ICC, quality and overwrite policy are
retained. CPU output is selected; Cineon omits the output-processor override.
Subsequent files during recovery also use private frozen source requests so
an old GPU session ID cannot alias an unrelated CPU session. No resolution
reduction or material-profile modification is performed.

Successful replay adds the desktop-only result field
`render_fallback: {from:"gpu",to:"cpu",reason:string}`. Native processing and
output-device fields still report the actual renderer. `hello.acceleration`
keeps the user's GPU preference and reports CPU plus the reason. An explicit
GPU/CPU selection resets recovery. The UI shows compact CPU status and puts
details in a help bubble. CPU FP64 and GPU FP32 do not promise bit identity.

The original request deadline covers readiness, recovery and replay. An
expired caller does not abandon a half-completed host transition. A tracked
progress-ID cancellation received during recovery prevents replay; after
replay begins it is forwarded as `session:"", progress_id` to the private CPU
job. A repeated memory failure on CPU is returned without a retry loop.

### Stable stochastic effects in both choices

`hello.view_options: stochastic_seed` advertises optional uint32
`stochastic_seed` on view/file requests. It seeds glare and non-exact grain;
exact grain retains its original stream. Omission preserves the native old
behavior. Seed changes invalidate the applicable cache.

The desktop derives the seed for both renderer choices using FNV-1a over the
UTF-16 code units of the lowercased, slash-normalized source path, with initial
value 2166136261 and multiplier 16777619 modulo 2^32. Preview and frozen file
requests share it, so comparing processors does not also choose a new random
realization. This does not claim GPU FP32/CPU FP64 pixel equality or alter
material data. Both choices retain the shared desktop grain-chroma output
repair; the physical negative and raw C ABI model stay at their own boundary.

### Developer-only native CPU print-table experiment

Production defaults `SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65=OFF`, compiling
out the lookup body and its capability declaration. Desktop launch also
removes inherited `SPEKTRAFILM_CPU_PRINT_LUT`, and CPU startup refuses a
backend advertising the print approximation. A stale environment setting
cannot silently replace the CPU original pipeline.

A developer native host explicitly built with
`SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65=ON` may additionally opt in using
`SPEKTRAFILM_CPU_PRINT_LUT=65` before process start. It samples native density
-> scan XYZ into a 65³ cube-root table and uses FP64 local cubic interpolation.
Later glare/gamut/scanner/output stages retain their positions. Enlarger
defocus, overscan, masks, DI/inversion, striped runs and diagnostic stage dumps
retain precise processing. Domain admission and cache identity remain explicit.

Such experimental CPU processes advertise
`capabilities.backend.experimental_features: ["cpu_print_lut65"]`, optional
`print_approximation`, and distinct `math_mode`. Float64 storage is not a
claim of bit-exact physical parity with the table enabled. This remains a
native development experiment, not a settings toggle or packaged edition.
Historical quality measurements: `WINDOWS_CPU_PRINT_LUT65_20261109.md`.
Current user-visible behavior: `WINDOWS_UNIFIED_RENDERING_20261110.md`.

## Optional research-film spatial detail (source work, 2026-11-03)

`hello.view_options: material_detail` advertises per-stock
`adjustments.materialDetail: {stock:{resolution:0,mtf:false}}`. Only the five
non-instant added research films are eligible: Double-X 5222, Phoenix Gen 1,
Ortho Plus 80, Velvia 50 and Delta 3200. Resolution is 0 or an integer
256..8192; default 0/false keeps the original path. MTF=true is accepted only
for Double-X and Velvia 50; no curves are invented for the others. Instants
use their separate `instantOutput` contract. All settings are independent of
Post-Dev enabled and leave material profile arrays and params unchanged.

The loaded engine stock and current-tier film-plane mm/pixel are trusted
internal inputs, not caller-provided host fields. The engine restores source
shape/overscan pitch even on print-cache hits, so switching live/full/live
does not reuse the previous tier's scale. Source crop/turn/mirror retain the
physical pixel pitch; final output resizing does not redefine the negative.

Optional processing area-integrates the selected image in linear ProPhoto,
applies a three-Gaussian signed approximation (up to 128 working px/mm),
and returns to the same file dimensions before output colour conversion.
The signed PSF retains published mid-frequency contrast enhancement and can
overshoot edges; it is an output research approximation, not complete
emulsion/camera/scanner parity. Existing couplers and USM can compound it.
No-film/ordinary stocks keep their existing pixels. Single-photo use only.
`Research-spatial-response.json` records source hashes, chart nodes, units,
fit residuals and unmeasured tails. See `WINDOWS_INSTANT_DETAIL.md`.


## Windows upstream feature negotiation — 2026-11-22

`hello.capabilities.backend.upstream_20261122` enables the fields documented
in API-SPEC §21. Native params_schema (including defaults/ranges) is the
authoritative wire. New scene curves, masks, watermarks, lens/diffusion/leak
controls are available on native Vulkan and CPU64. The host installs scene
mask planes before rendering a matching stamp. Portable PNG logos are embedded
RGBA8 assets; finished logos travel in adjustments, negative logos in the
SHOOT field scene_watermarks. Recipes and private batch sessions keep these
assets, with no dependency on an original PNG path. Cineon requires the
negative-stage logo. See API-SPEC §21 for bounds and stage ordering.

Custom RAW white_balance optionally supports independent temperature_as_shot
and tint_as_shot booleans, resolved from the target camera metadata. The
existing transport/schema version remains 1; capability negotiation protects
older hosts.
