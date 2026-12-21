# ARCHITECTURE.md

How SpektraLab is put together: a SwiftUI app with a C++ Metal render engine
compiled into it. Written for someone about to change the pipeline, the app or
the release. Current as of **1.3.0, 2026-10-04**.

§0 is the map. §1 is the physical model, §2–§4 the engine's runtime, §5 build
and release, §6 cost, §7 the macOS app, §8 the engine in detail, §9 how the app
is verified. Other documents cite these numbers (§3, §7.3, §7.5, §8.2–§8.8), so
they stay put; new material goes in new subsections.

---

## 0. The product, end to end

```
  ┌─ SpektraLab.app ── one arm64 binary, 32 MB, macOS 15+ ────────────────┐
  │  SwiftUI + AppKit + Metal · English / 简体中文                         │
  │                                                                       │
  │  Import/      RAW + TIFF decode (Core Image) → linear ProPhoto float  │
  │  Session      all state · @Observable · @MainActor                    │
  │  Renderer     the canvas: Layer 2, geometry, histogram                │
  │  Export/      recipes · soft proof · batch · ImageIO writers          │
  │  Agent/       CLI + MCP front doors onto the same Session (RFC-026)   │
  │  Diagnostics/ log · memory arena · SQLite-indexed disk cache          │
  │  EngineClient ── actor · JSON params in · MTLTexture out              │
  │        │  spk_engine.h, a hand-written extern "C" surface             │
  │        ▼                                                              │
  │  ┌─ engine/ ── C++20, compiled into this target ──────────────────┐   │
  │  │  core/      setup maths: colour, profiles, curves, couplers,   │   │
  │  │             CAM16, the Hanatos LUT, print LUTs                  │   │
  │  │  gpu/       a five-verb interface + its Metal backend           │   │
  │  │  shaders/   MSL → spektrafilm.metallib (built by build.sh)      │   │
  │  │  pipeline/  the node sequence, the session, the C ABI           │   │
  │  └─────────────────────────────────────────────────────────────────┘   │
  │  Resources/engine/    baked constants, 28 profiles, 8 print LUTs      │
  │  Resources/Licenses/  four licence texts, shown in About              │
  └───────────────────────────────────────────────────────────────────────┘
```

- **One process.** No pipe, no subprocess, no Python at run time. The engine
  takes pixels and returns an `MTLTexture` the canvas draws, zero-copy
  (RFC-014). The Python implementation it was ported from lives upstream and
  is only the oracle for the parity harnesses (§8.6).
- **Parameters cross as JSON; pixels do not.** `EngineClient.call` takes a
  `Method` and Codable types (`transport_version` and `schema_version` are
  both 1). Renders go through `EngineClient.render`, because a texture cannot
  travel through a `Decodable`.
- **The engine returns pixels, never files.** `Exporter.swift` writes every
  file through ImageIO (§8.8).
- **Three front doors, one implementation.** The window, `SpektraLab cli`
  and `SpektraLab mcp` drive the same `Session` and save to the same sidecar
  (§7.9).

**Who owns what.** `CONTRACT-frontend-backend.md` §1 governs the wire: a field
name, tier name, file layout or version number is a wire change even when it
looks like a refactor.

| topic | read |
|---|---|
| the engine: what was built, what parity measures | `rfc/RFC-014-native-cpp-engine.md` §8 |
| the wire and version negotiation | `CONTRACT-frontend-backend.md`, `API-SPEC-callable-render-service.md` |
| the colour chain | §7.5, `rfc/RFC-018` |
| memory | §4, `rfc/RFC-019`, `rfc/RFC-020` |
| scene latitude · contrast mask · effect strengths | `rfc/RFC-023`, `RFC-024`, `RFC-025` |
| agents | §7.9, `rfc/RFC-026` |
| traps that cost real debugging time | `AGENTS.md` |

---

## 1. The physical model

```
scene light → [camera+film] → latent image → [development] → negative dye densities
            → [enlarger+paper] → latent print → [development] → print dye densities
            → [scanner/viewing] → output RGB
```

One rule governs changes to this model:

> 不要为了修 rendering problem 去污染 material model。
>
> **Do not pollute the material model to fix a rendering problem.** Profiles
> describe what film and paper can do; they are not where scene placement,
> output headroom or grading live. A scene wider than the materials can
> separate is mapped before it reaches them (RFC-023); a print that needs
> headroom uses the output-side EDR stage; a final look is Layer 2. Fix the
> stage that owns the decision.

Colour is **spectral**: 380–780 nm in 5 nm steps, 81 wavelengths. Density
curves are 256 samples of log exposure from −3 to 4. Three transforms carry it:

**(a) RGB → film exposure.** Hanatos 2025 spectral upsampling
(`core/hanatos.cpp`). RGB → XYZ (CAT16 to the film's illuminant) → brightness
`b = X+Y+Z` and chromaticity `xy` → a triangle-to-square warp into a unit
square. A 192×192×81 table of spectra is collapsed **at setup** against the
film's sensitivity into a 192×192×3 `tc_lut`; per pixel it is a bicubic lookup
times `b`. The 81-wavelength axis never touches the image here.

**(b) Exposure → density.** Characteristic curves, then DIR couplers (a 3×3
donor→receiver inhibition matrix on silver density, spatially diffused,
subtracted from log exposure, re-interpolated against back-solved curves),
then grain.

**(c) Density → light → response.**

$$\text{out}_m = \sum_{\lambda} I(\lambda)\,S_m(\lambda)\;10^{-\left(\sum_k c_k D_k(\lambda) + D_{\text{base}}(\lambda)\right)}$$

Run twice: printing (S = paper sensitivity, I = enlarger) and scanning
(S = CIE 1931 CMFs, I = viewing illuminant). The kernel keeps the spectral
axis in registers — 3 values in, 3 out — and never materialises a per-pixel
spectrum.

---

## 2. Runtime structure

`engine/src/pipeline/pipeline.cpp` runs a **sequence of named nodes**, one per
physically distinct effect (RFC-003). The labels are the reference's, because
they are what timings and bisections report. A node whose parameters make it
the identity is skipped.

```
preprocess  decode_input · input_cast · geometry · crop_rescale · auto_exposure
filming     expose.scene_latitude (RFC-023) · expose.upsample · expose.exposure
            · expose.boost · expose.lens_blur · expose.overscan (RFC-032)
            · expose.halation · expose.log
            · develop.curves · develop.dir_couplers · develop.grain
printing    expose.enlarger_spectral · expose.contrast_mask (RFC-024)
            · expose.print_exposure (incl. pre-flash) · develop.print_curves
            · overscan.film_present
scanning    scan_spectral · xyz_to_rgb · gamut_compress · cctf · edr · glare
            · scanner_blur · unsharp · bw_correction · overscan.light
```

- **The film edge is three nodes** (§8.10): the exposure of the film outside
  the gate (edge print, fog, leaks, the date) before halation, so it blooms and
  develops with the picture; the film's presence in the print; and the scan's
  own light through the holes and past the film, last of all, after the
  scanner's blur and unsharp mask.

- Three entry/exit pairs are used: RGB → densities (`run_film`), densities →
  RGB (`run_print`), and both for a full render.
- `preprocess.decode_input` is dormant: Core Image decodes first (§7.5).
- A slide film (`scan_film`) has no print stage.
- **Print Effects** (`FilmParams.printEffects`) is a wire gate over every
  print-side effect except the colour transform: glare, pre-flash, the
  contrast mask.

A **session** holds one opened frame and its last negative. A `print`-layer
edit reprints from the cached negative; a `shoot`-layer edit rebuilds it
(§8.5). Tiers are `live` (the user's preview long edge), `preview` and `full`
(the frame's own pixels); the names are wire (contract §1.2.3).

---

## 3. Stage classification

| class | stages | shape |
|---|---|---|
| **pointwise** | upsampling, scene latitude, boost, curves, both spectral integrals, gamut compression, XYZ→RGB, CCTF | fused elementwise; no halo; LUT-able |
| **spatial** | lens blur, halation, DIR diffusion, contrast mask, scanner blur, unsharp | separable convolutions; tiling needs halos |
| **stochastic** | grain, **glare** | counter-based RNG for reproducibility |

Glare being stochastic is the source of the default nondeterminism
(`AGENTS.md` trap 1). Halation's unbounded support is what stops the full
render from being tiled.

**Gamut compression is a look.** `gamut_compress` is a CAM16-UCS roll-off — a
Reinhard shoulder on lightness (identity below 70) and a chroma knee against
the destination's `C_max`, hue preserved. The lightness half touches real
highlights; changing it changes the picture.

**Windows output policy (2026-11-11).** Desktop destination conversion shares
`view::kOutputGamutPolicy`: chroma knee `[0.7, 0.995, 6]`, lightness off, for
decoded-source display, mapped editor output and file/proof output on CPU/GPU.
It preserves ordinary chroma before the target-gamut boundary roll-off. This
override is after physical processing; the public engine's `[0, 1, 6]` default,
measured materials, physical caches and unconverted RGBA16 remain unchanged.
Proofing displays the quantised file without another chroma mapping; Cineon
codes and the finished-code writer bypass this policy. Rebuilt host/resource
fingerprints invalidate persisted display pictures without changing recipes.

---

## 4. Memory model

- **Buffers are reused only when free *and* idle**: last handle dropped, and
  the command buffer that last named it completed (§8.3). The pipeline flushes
  at node boundaries.
- **Dead buffers are disposed, not just pooled** (RFC-020). Buffer classes
  P/F/R are released as the graph passes them; a 102 MP Hasselblad frame
  peaks at 13.7 GB in 1.0.3, from 23 GB. The render is the peak, not Core
  Image.
- **One full-resolution render at a time.** Interactive renders are at the
  preview edge; the native render runs once after edits settle (§7.3).
- **Exports run one frame at a time** (§7.8) for the same reason: two full
  renders at 100 MP do not fit.
- **The arena accounts, it does not own** (RFC-019). `Diagnostics/MemoryArena`
  registers every large holding with an evict closure against two settings:
  a reserve left for the machine and a working-set cap for the app.
- **A disk cache below RAM** (RFC-019 §8). `DiskCacheStore` keeps decodes and
  finished prints under `~/Library/Caches/com.hanze.spektralab/store/`: payload
  files in hashed folders, one SQLite index (`index.sqlite`, system
  `libsqlite3`) ranking entries GDSF-style by recompute cost, hits and age.
  The file is complete before its row is written; a row without a file is
  garbage, a file without a row is swept at launch. Default cap **8 GB**,
  settable. Finished prints reach it through `PrintWriteback`, a bounded
  FIFO that drops the oldest past ~500 MB — a dropped entry only costs a
  re-render.
- **Export never enlarges.** `OutputSize.pixels(for:)` returns no resample at
  or above the frame's own long edge.

RSS cannot see the Metal pool. Measure with `footprint -p <pid>`: on a live
session ~75 % of the app's footprint is `IOAccelerator` — pixels on the GPU —
and the code is ~8 MB of it.

---

## 5. Build and release

```
engine/build.sh bundle     compile the kernels, rsync engine/resources into the app
Tools/gen-project.py       generate the Xcode project (run after adding any file)
xcodebuild …               the app, with the engine's C++ compiled into it
Tools/package.sh           archive → export → verify → floor → DMG → notarise → spctl
```

- **Kernels are compiled by `engine/build.sh`, not Xcode**, with safe math and
  `-mmacos-version-min=15.0` (§8.4). A metallib stamped for any other macOS is
  refused; one built for the host shipped once in 0.3.
- **`engine/resources/` is tracked** (15 MB of baked output). Regenerating it
  needs the Python reference upstream. The metallib is the one untracked file.
- **The floor is checked on the artefact**: `LSMinimumSystemVersion` 15.0,
  every Mach-O arm64 with `minos` ≤ 15, every metallib ≤ 15.
- **Versions** live once, in `Tools/gen-project.py` (`MARKETING_VERSION`,
  `BUILD_NUMBER`).
- **Signing.** Hardened runtime, empty entitlements, ad-hoc signed. Releases
  are GitHub prereleases as zips; the notes carry the `xattr` quarantine
  command. `package.sh` exits 1 without a Developer ID, by design.
- **Updates.** Settings ▸ General checks GitHub's latest release on request
  (RFC-021). The app contacts nothing else, ever.
- **Licences.** `Tools/bundle-licenses.sh` copies GPL-3.0, CC BY-SA 4.0 and
  Apache-2.0 into the bundle; `LicensingTests` and the pre-build phase check
  they are readable where About reads them.

---

## 6. Where the time goes

At 45 MP on an M3 Max a live reprint is ~0.01 s and a full render ~0.87 s
(§8.7). The largest cost on the open path is Core Image rendering the RAW to a
float bitmap, not the engine.

The model is **spatial-dominated**: halation and DIR diffusion were the two
largest nodes in the reference's 12.9 s 45 MP profile, and neither fuses.
Per-node engine timings need `SPEKTRAFILM_NODE_TIMINGS=1` (§8.9).

---

## 7. The app (`modern_UI/Spektrafilm`)

SwiftUI for panels, AppKit for windows and keys, Metal for the canvas.

```
Model/        Session · Params (Layer 1, the wire) · Adjustments (Layer 2) ·
              Geometry · Sidecar · StockCatalog · Latitude · ToneMask
Import/       Library · ImageDecoder (Core Image) · FramePipeline · ThumbnailCache
Canvas/       Renderer · Shaders.metal (layer2 · geometryResample · histogram ·
              canvasFragment) · ColourManagement · overlays
Service/      EngineClient (§8) · RenderScheduler (sent-vs-wanted coalescing) ·
              EngineMessage (engine errors in words a user can act on)
Export/       ExportPage · ExportRecipe · Exporter · SoftProof
Agent/        AgentTools (the one tool table) · AgentWorkspace · AgentCLI · MCPServer
Panels/ Controls/ Windows/ Theme/   the interface, drawn to the v4 layout
Localization/ English · 简体中文 (enum display names stay English; tests pin them)
Diagnostics/  Log · JobLog · MemoryArena · MemorySampler · DiskCacheStore
```

### 7.1 The window (v4, 2026-09-26)

Three regions and a filmstrip. Which rail a control is on says what moving it
costs.

| region | sections | runs in |
|---|---|---|
| **Film and Print** (left) | Navigator · Half-Frame Pair (on a pair) · Settings Clipboard · Film · Film Edge · Date Back · Print · Crop · Enlarger | the engine; Crop is geometry (below) — except under a film edge, where it is the negative (§7.11) |
| **Parameters ▸ Pre-Dev** (right) | Latitude · Input / Camera · Film Format · Scene Placement | the engine, except Camera's white balance and lens correction, which are the **decode**. On a pair these are the picked frame's (§7.12) |
| **Parameters ▸ Post-Dev** (right) | White Balance · Exposure · Curve · Color Balance | **Layer 2**, one draw |
| canvas, top right | histogram · tier badges | reads, never writes |
| filmstrip | one cell per frame | — |

Costs, precisely:

| change | costs |
|---|---|
| Camera Temperature · Tint · Lens Correction | a re-decode (`CIRAWFilter`), then a render |
| anything else on Film and Print or Pre-Dev | a `params_delta` and a render |
| Post-Dev | one draw |
| Crop · Straighten · turns · flips | one draw — geometry sits **after** the engine; `Exporter` applies it to the returned print |
| Original (⎵ held) | one draw — shows the decode instead of the print |

- **Film Format is not metadata.** Format, side and length become one number
  — the frame's long edge in mm — and the engine divides its µm quantities by
  it. Call the same photograph 35 mm and its grain is coarser, correctly.
  Cropping does not change it unless `recalculateEffectsAfterCrop` is on.
- **Three white balances, three stages.** Camera's is the decode's (kelvin);
  Post-Dev's is Layer 2's, on the scan; the enlarger's filter pack is what
  **Solve** solves. Two stages never share a name.
- **Latitude** reads the scene histogram *after* Scene Placement's curve
  (`spk_scene_latitude`'s `placed_fractions`) and says why when it cannot
  measure, rather than going blank.
- **The interface scales** (`ui2.interfaceScale`); label columns scale with
  the type.

**Windows panel layout (2026-11-14).** RAW, Pre-Dev and Post-Dev each remember
their tool order. Drag a title or use its menu to move a tool; Layout offers
solo panels, expand/collapse all and default order. These are workspace
preferences only; reordering never changes processing order, photo recipes or
history. The Film Exposure slider edits film compensation again (trap 30),
while the measured/frozen pre-scene baseline remains a separate readout.
The optional camera-preview reference measures cached current RAW samples
against a proven embedded JPEG and explicitly freezes its EV into that baseline,
preserving film compensation. Source/decode provenance is saved with undo;
changing the decode marks it stale without silently replacing the gain.
Exports use the frozen recipe. See `desktop/HOST-PROTOCOL.md` for refusal and
source-identity rules.

**Windows Studio workspace (2026-11-14).** The left resource rail now has
Materials, Looks and History pages, with the same navigator fixed above them.
The right rail retains RAW / Pre-Dev / Post-Dev as processing stages; its compact
histogram stays above the scrolling tools. The canvas histogram is hidden while
that graph is open and returns when the inspector is collapsed. Default tools
put film exposure and finished-image exposure first in their respective stages;
saved custom orders still win. Tooltips/details carry secondary explanations,
while errors remain visible. Resource tab, tool order and solo mode are restored
by Reset All Layout. Folder import uses the existing selection dialog with a
remembered All / RAW-only scope; explicitly picked files retain their selection.
The Focus photo button shares Ctrl+B's side-panel toggle and never edits a
recipe. Material sliders use wrapping labels above their tracks so long English
labels remain usable at the 1100×680 minimum window and 130% interface scale.
UI details and verification: `WINDOWS_STUDIO_WORKSPACE_20261114.md`.

### 7.2 The two layers

| | Layer 1 | Layer 2 |
|---|---|---|
| what | film, paper, camera, enlarger, placement, mask | exposure, curves, colour balance, WB on the scan |
| where | the **engine** | a **Metal kernel in the app** |
| cost | ~14 ms at the 2560 default, ~0.12 s native | sub-millisecond |

A Layer 1 edit sends a `params_delta` and waits for pixels; a Layer 2 edit
never leaves the app. Putting a control on the wrong side is the difference
between a slider that tracks the mouse and one that does not.

`FilmParams.wire` is the one place Layer 1 field names live, each tagged
`shoot` or `print`. `ParamsTests.testWireNamesMatchTheServiceSchema` and
`parity_schema.py` pin them: **a rename fails a test instead of silently
rejecting every delta.**

### 7.3 Resolution: two states, not a ladder

- **Preview:** every interactive edit renders at the preview long edge — 3840,
  2560 (default), 1920 or 1080 — the engine's `live` tier.
- **Original:** a render at the frame's own pixels, started 400 ms after the
  edit stops and shown when it lands. One alive at a time.
- **Zoom selects neither** (2026-09-12). The canvas is soft above the preview
  edge until the original lands — the `preview` badge — and `full` means the
  frame is on the canvas at its own size, at any zoom.

**Windows refinement cancellation (2026-11-11).** The single selected native
host gives each idle full-size editor request a unique `progress_id`. A new
parameter gesture, edit, photo selection or RAW/crop transition cancels that
request at native node/output checkpoints. The scheduler retains its occupied
slot until the actual reply settles, then catches up with the latest edit.
A cancellation request also rejects a late successful frame and its cache
write, even when a gesture has not changed the recipe yet. Host restarts retire
the old task/epoch without forwarding its token to the replacement process.
Live gesture previews remain coalesced; cancellation does not introduce another
host or change physical processing, output quality or the material data.

**Windows RAW gesture timing (2026-11-11).** Held RAW controls update their
numbers and draft recipe without starting decode, rendering or canonical
refinement. Release applies one full-resolution snapshot, then displays its
result; discrete typed/menu/reset edits retain their existing debounce.
This covers white balance, RAW light, HSL, curves, colour wheels and histogram
gestures. `rawDraftPending` keeps export/proof aware of the unapplied draft,
while the control remains editable. One gesture creates one undo entry.
Captured photo/session/host ownership rejects old pointer/release callbacks,
and a previous native reply cannot process held values or overwrite the new
draft. Post-Dev retains continuous coalesced gesture previews.

45 MP, grain and glare off: a live reprint is 6.2 ms at 1600, 13.7 ms at 2560,
121.7 ms at 8192.

### 7.4 What the app does not do

- **No display transform.** The canvas layer is tagged ProPhoto RGB and
  ColorSync converts for the display (§7.5).
- **No post-print editing beyond Layer 2.** The product edits the physical
  process; retouching belongs to other software.
- **No masks, for now.** Built, withdrawn behind `FeatureFlags.masks = false`
  pending a redesign; the flag also stops sidecar masks reaching the kernel.

### 7.5 The colour chain, end to end

**Windows 5219 experiment (2026-11-04).** The opt-in DiVERE-style density scan
replaces the paper, emits ordinary working RGB and shares the gamut/output
chain. Its colour step is calibrated on the complete model-derived scan at
the stock's reference light, independently of the selected scene-light
reconstruction. It does not copy a scanner's Status M matrix into printing
density or change material resources. Details, synthetic diagnostics and
limitations: `WINDOWS_5219_DIVERE.md`; wire: API-SPEC “5219 calibrated density-scan
experiment”. Existing captures in `screenshots/` show the released interface.

RFC-018. One working space, exactly one conversion per destination.

| # | stage | space |
|---|---|---|
| 1 | RAW decode (Core Image) | linear ProPhoto float32 |
| 2 | engine ingest | `io.input_color_space = "ProPhoto RGB"`, no decode |
| 3 | engine interior | **no RGB space** — spectra → log exposure → density → print density → scan |
| 4 | gamut compression | CAM16-UCS into ProPhoto RGB |
| 5 | engine output | **ProPhoto RGB, CCTF encoded** — the working space |
| 6 | Layer 2, curves, geometry | ProPhoto RGB encoded |
| 7a | canvas | layer tagged ProPhoto RGB; **ColorSync** converts to the display |
| 7b | export | one output transform: CAM16 into the recipe's gamut, then its TRC; tagged, written, **no Core Graphics conversion** |
| 7c | soft proof | the same transform, at the file's own resolution |

- **No RGB working space inside the engine.** ProPhoto is the ingest and output
  colorimetry, not an intermediate.
- **Whatever goes in, ProPhoto comes out**, so every other space is a
  compression of the output — which is why the gamut mapping belongs to the
  export, not the display.
- **The app reads the resolved output space** from the `open` reply
  (`Session.workingSpaceName`) and never assumes it (`AGENTS.md` trap 28).
- **The one trade:** the canvas clips out-of-display colour (ColorSync, matrix
  profile) where the export rolls it off — 0.0012 % of a neutral frame. The
  file is the thing that does not move.
- **The TIFF default is Display P3**, which costs ~11 % chroma irreversibly
  before grading starts. Choose ProPhoto in the recipe for a file you will
  grade further.

### 7.6 State: what lives where

**Windows editing workflow (2026-11-05).** Per-photo automatic recipe/history
persistence defaults on and has a General settings switch. Turning it off
keeps subsequent edits in per-path session memory (including switching photos)
without replacing disk recipes; a restart reads the existing saved version.
Re-enabling schedules the current photo's save. The existing revision-conflict
guard, close flush and atomic native writer remain in use. Ratings (0..5) and
manual tags share the record-only local library across canvas, filmstrip,
library and contact-sheet context menus; linked filters include rating.
They are independent of the edit-memory switch and never rewrite originals.
Settings Clipboard adds an explicit Post-Dev colour group, excluding spatial
masks, instant handwriting and framing. Optional residual cast correction and
the corrected native RAW/scan tone chain are specified in
`desktop/HOST-PROTOCOL.md`; the 5219 inversion trial remains separate.
Validation and compatibility notes: `WINDOWS_EDITING_WORKFLOW.md`.

**Windows decode scheduling (2026-11-03).** RAW lens correction and camera
white balance use one re-decode at a time. Edits made during that request
replace the wanted decode; obsolete replies cannot publish metadata or
source pixels. Source and film previews resume after the latest successful
decode. A failed decode retains its error and previous source; further film
edits may reprint that input but cannot write a display cache under the
rejected decode recipe. Automatic Lensfun matching and an imported Adobe RAW
LCP are explicit source choices, shared by the RAW and Pre-Dev controls.
Removing a library LCP leaves a photograph's frozen calibration intact.
Slider pointer moves coalesce to one update per animation frame and release
flushes the final pointer position. This changes scheduling, not render math.

**Windows material shortcuts and tutorial (2026-11-03).** A collapsed left-rail
section offers built-in film/print pairs and up to 32 named local combinations.
Each saves only material IDs and the print/scan/DI stage, applies through the
session as one undoable edit, and preserves RAW, exposure, effects and grading.
The offline bilingual tutorial is a lazy-loaded read-only dialog, with materials
and settings pages, search and manufacturer reference links. Its store is separate
from photographic history; keyboard and native-menu photo actions are blocked
while it is open. The Tutorial menu follows Help, with a header shortcut too.
Imported LCP focal interpolation evaluates each endpoint in its own normalization
before blending coordinates/falloff; long-zoom polynomial coefficient size alone
does not imply invalid mapping. Host crop and gain guards still apply.

**Windows adaptive scene fit (source work, 2026-11-03).** The explicit Pre-Dev
action measures the current scene and medium, calculates an exposure shift and
fits only actual overflow using existing scene-placement math. Keep-exposure mode
preserves intentional lighting. It preserves RAW, stocks, effects and Post-Dev;
no input classifier or new shader participates. The candidate is computed locally
from a read-only probe, stamped against source/edits, and committed as one undo.
Repeat application is bounded/idempotent; unsupported/flat/unreachable cases retain
edits. See `WINDOWS_ADAPTIVE_SCENE.md`. This work is not packaged until requested.

**Windows physical edge/date restoration (source work, 2026-11-03).** The
1.0.6 desktop-only neutral decoration pass is withdrawn. Film-edge markings and
date/data imprints again enter as exposure before film development, matching
1.0.5 and the original `overscan.metal` stage order. Gate penumbra and
scene-dependent gate flare remain active. The developed print goes through
Layer 2 and the shared view/proof/export output path; there is no decoration
alpha composite or second neutral print cache. Custom date/time glyphs and
controls, compensated FP32 and grain-chroma repairs remain. See
`WINDOWS_PHYSICAL_EDGE_RESTORE.md`; no release package has been made.

**Windows material studies (2026-11-03, source work).** Seven explicitly
provisional profiles live in `engine/resources_research/`, with an offline
generator, source hashes, named proxies and calibration limits. Existing material
files are not replaced. Desktop selectors add a separate test group, red TEST
badges and a Shayt0ny/unofficial-test notice below the selected material; the
collapsed studies panel also offers controlled trial recipes. Instant profiles
use `support: integral_reflection`: effective reflection-density studies through
the existing positive-film spectral path, always with `scan_film` and without a
second print/DI, roll-film edge or date back. Native live updates reject
incompatible stages before mutation. No new grain or reagent-diffusion model.
Instant cards have an independent Windows output stage after photo geometry:
published overall/window sizes, per-format photo focus/zoom/turn/mirror,
neutral opaque paper with procedural surface/edge/window relief and
bounded millimetre handwriting. CPU rasterization covers only the ink ROI;
one Vulkan pass composes paper and linear-ProPhoto ink before final resize /
output conversion. Photo-only crop and tone analysis bypass that object.
The browser displays complete cards with identity geometry and maps local
mask editing back through the physical image window. Lighttable reuses frozen
recipes/pictures and lights paper from the front independently of its lamp;
loupe and saved files carry the same handwriting. Interface adds one paper
section and lazy composition/writing dialogs; gestures are local rAF/cached Canvas2D until
Save, one undo step. This does not claim calibrated paper gloss or metallic
BRDF. Contract and numerical bounds: desktop/HOST-PROTOCOL.md.
See `WINDOWS_MATERIAL_STUDIES.md`; the first seven studies shipped in Windows
1.0.9-win.1. Subsequent framing/surface work and Ortho Plus 80 / Velvia 50 /
Delta 3200 studies shipped in Windows 1.0.10-win.1.
Warmtone / ART 300 and the paired trial shortcut were subsequently removed
at the user's request. Known retired recipe IDs recover to a compatible paper;
the current catalogue has eight studies. Resource staging removes stale files.

Windows 1.0.11 adds per-format `adjustments.instantOutput`: optional
border removal, image-detail limit and historical T-600 MTF. The default is
identity; the selected image window is area-integrated/filtered in linear
ProPhoto at bounded resolution, then the original-resolution paper and ink
are composited. Hidden-border views still bake framing and remain reflective
on the lighttable; margin ink stays saved. This work is not in the existing
1.0.10 archives. See `WINDOWS_INSTANT_DETAIL.md` and HOST-PROTOCOL.md.
Five added non-instant films also expose optional per-stock `materialDetail`.
Only Double-X / Velvia 50 have signed MTF chart fits; the others have manual
detail limits. The engine supplies current-tier negative-plane mm/pixel even
on cached renders. Paper / film scales are separate, source profiles stay
unchanged, and absent settings use the original path. Signed output fits do
not recover the complete emulsion/camera/scanner chain.

The same release separately corrects C/Y dye-chart transcription errors in
the provisional Instax profile and the historical T-600 profile borrowing its
dye proxy. Their H-D dye concentrations are recomputed from the same original
channel-density readings. This is an intentional material-data correction,
independent of the opt-in spatial processing; the other 40 profiles are
unchanged. Neither paper white nor Polaroid colour is fully calibrated.
Evidence and limits: `WINDOWS_INSTANT_COLOUR_AUDIT.md`.

| what | where | survives |
|---|---|---|
| a frame's edits (params, adjustments, geometry, state) | one sidecar per frame in `~/Library/Application Support/SpektraLab/Sidecars/`, named `<file>-<sha256(path)[:16]>.spektra.json`; a moved or renamed file is recognised by a stored fingerprint. Old sidecars beside the image are migrated there on first read | everything |
| app settings, layout, interface scale | `UserDefaults` (`ui2.*`, `diag.*`) | everything |
| decodes and finished prints | the disk cache (§4) | until evicted; deleting it costs speed, never work |
| the session log | `~/Library/Logs/SpektraLab/` (RFC-016), settable | its retention settings |
| an export's job log | `<file>.joblog.jsonl` beside it — **opt-in** since 2026-09-26 (Settings ▸ Diagnostics) | — |

Nothing is written into the photo's folder except exports. A develop writes
the sidecar and changes the exposure meter's input, so a test opens a **copy**
of a fixture, never the fixture.

### 7.7 Surfaces that show the frame

Every surface that shows a frame shows the canvas's frame. This is the rule
the navigator broke while every suite was green (§9).

| surface | shows | from |
|---|---|---|
| canvas | the output: geometry applied at draw | `Renderer` |
| navigator | the cropped, turned frame only — it is a map of the canvas | the thumbnail through `Geometry.outputToSourceTransform` |
| filmstrip, export strip, export grid | the **whole** photograph, the outside of the crop under an 82 % mask, turned and flipped (Capture One's behaviour) | `CropMaskedThumbnail`, with `Session.thumbnailGeometry(for:)`: the live geometry for the open frame, the saved one for the rest |
| histogram | **known defect:** counts the uncropped print — `encodeHistogram` reads the Layer 2 texture before geometry | pinned by `SurfaceAgreementTests` |
| exported file, agent preview | the output, via `Exporter.filePixels` | pinned by `SurfaceAgreementTests` |

`ThumbnailCache` holds the **uncropped** print thumbnail on purpose; each
surface applies the geometry itself.

**Windows independent Lighttable (`desktop/src/lighttable/`).** Entry defaults
to `FilmDesk`: a display-only physical lightbox, with up to twelve film pieces
per tray, camera thumbnails, and a 2048 px loupe. Preview source is shown in
the foldable table-tools area, never over photograph pixels. First-use developed
preview requires positively identified memory/CPU/GPU capacity; unknown or low
capacity defaults to camera previews. Explicit choices persist separately.
The selected developed view uses the frozen recipe through the
existing private proof renderer, including masks, crop, turn and flip. Only
the selected piece requests that render; the loupe shares its image lease.
Table placement rotation is an extra view transform, with inverse hit testing
for the loupe; quarter turns and optional scatter tilts share the same angle,
bounds and occlusion test. Scatter is a bounded, one-shot layout calculation;
there is no physics loop. It never changes photo geometry. Lamp brightness and decorative
film edges never enter rendered/exported pixels. `preview.ts` shares leases
with the other review modes; `ReviewImagePool` serializes producers, cancels
offscreen requests and trims idle images to its 64 MiB target. `desk.ts` bounds
local layout preferences to eight trays. Review marks and layouts are separate
from editor history, sidecars and file output. See `WINDOWS_LIGHTTABLE_DESK.md`.
Film pieces can be independent, joined into strips or mixed. Strip geometry
lives in local desk state; dragging moves the entire unit and splitting leaves
visible gaps. Ctrl-selection joins chosen pieces without changing image recipes.
Drag updates are coalesced to animation frames, while developed selection waits
until the drag ends. Camera previews remain visible during development and after
a failed developed request. Lighting is a neutral-white static diffuser with
edge falloff and contact shadows, with no full-scene lighting loop.
The Windows Apple Graphite theme uses opaque graphite inspector groups, cool-blue
control emphasis, and a separate application navigation header. Its neutral
photo surround is display-only; it never enters image or export pixels. RAW,
Pre-Dev and Post-Dev keep their processing stages despite the inspector layout.
Lightbox diffusion and falloff are static CSS backgrounds below the photos;
neither the theme nor lighting backgrounds enter native rendered pixels.

### 7.8 Export

**Current Windows branch (2026-11-10).** One application asks for GPU or CPU
on every launch and starts only the chosen native host. Settings switches
save edits and stop/reap the old host before starting the other. Previews,
proofs and files share the selected host and its session/cache; GPU startup
failure falls back serially to native CPU FP64. CPU retains the original
physical node order, with the 65³ print approximation compiled out by default.
Both choices retain the shared desktop grain-chroma output repair. Independent
optical diffusion is off by default and acts before film development; silver
paper grades use existing filter/exposure packs. New-photo defaults, capture
information and app-only photo removal are documented in
`WINDOWS_UNIFIED_RENDERING_20261110.md`. The hybrid and edition descriptions
below are historical records, superseded by this policy.

**Windows optional hybrid rendering (2026-11-09).** `hybrid` keeps the primary
GPU host available for interactive requests and starts a separate native CPU
FP64 host lazily for full-tier refinement and file jobs. GPU and CPU sessions
and caches never cross processes. A CPU result replaces the displayed frame
only if selection, recipe generation, host epoch and requested display size
still match; the navigator/histogram read that adopted frame, and the selected
filmstrip thumbnail is refreshed from the CPU source. Hybrid displayed frames
are not persisted under GPU display-cache identities. Edits cancel obsolete
CPU work at native node/chunk boundaries. File requests freeze source/decode,
params and view processing before queuing, prefer CPU cache reuse when the
source matches, and always execute on CPU. Unknown/insufficient available RAM
defers optional refinement, not explicit file output. A per-source optional
stochastic seed stabilizes glare without changing material data or arithmetic.
The ordinary default remains On; the separate `hybrid-default` validation
build defaults to Hybrid. Details: `WINDOWS_HYBRID_RENDERING_20261109.md`.

The subsequent user-authorized 65³ experiment is opt-in only via
`SPEKTRAFILM_CPU_PRINT_LUT=65`. It approximates negative density -> scan XYZ,
then retains glare, gamut/spatial/output nodes in their existing order. Cubic
lookup is bounded by the actual negative; incompatible spatial/DI paths fall
back to precise computation. It is advertised as an experimental approximation,
including in display-cache device identity. No measured profile is changed.
Default CPU remains precise. Scope, measurements and limits are in
`WINDOWS_CPU_PRINT_LUT65_20261109.md`.

**Windows CPU edition (2026-11-09).** A separate Tauri `cpu-only` build pins
host launch and output to native CPU FP64; the normal build's default GPU
policy is unchanged. It uses the same existing film/print/scan nodes and
double intermediates. The optimization is bounded, cost-aware scheduling:
independent IIR lines are scheduled by line length rather than mistaken for
single cheap pixels, and larger CPUs are no longer capped at eight workers.
Each line retains its recurrence/pass order and every pixel retains its
arithmetic. No spektralionkk 65³ print LUT or prior draft LUT replaces the
physical calculation. The pinned upstream, deterministic stage checks,
stochastic limitations and real-photo timing scope are recorded in
`WINDOWS_CPU_PIPELINE_20261109.md`.

**Windows style/history/analysis integration (2026-11-09).** The style library
stores bounded version-1 reusable groups independently of photo sidecars.
Material combinations change the existing film/paper fields; looks change
only captured groups. Capture WB, crop, local masks and handwriting are not
part of a style. Visible style cards request private 64..512 px native source
forks through `render_style_preview`, not the editor's mutable render session.
Generation/source/decode/edit keys reject stale replies; thumbnails are
browsing feedback, never file proofs. XMP/lrtemplate imports report mapped,
approximate and unsupported fields before saving a style. Creative `.cube`
tables are embedded encoded-sRGB Layer 2 data, with one native implementation
for preview/proof/export. Physical profiles remain unchanged.

The Windows histogram samples the transformed displayed output, including
film edges, in the selected display space. In the RAW tab its five drag
regions update the existing pre-film RAW tone fields; in Post-Dev they update
Layer 2. One drag is one undoable gesture. Display clipping overlays never
enter output readback/files and do not claim sensor-mosaic clipping detection.
Photo history version 2 reads version 1, adds action names and twelve bounded
named snapshots, and stays outside portable recipes/render identity.
Pick/reject/clear flags share canonical library metadata, independently of
multi-selection, stars, colour tags and editing history.

The generated-chart diagnostic calls `self_test` on private tiny sessions,
checks native CPU and the currently selected GPU, and writes/reads owned
temporary PNG/TIFF files. It never opens a user's photograph.

**Windows 1.1.0 GPU revision.** GPU acceleration defaults to On; explicit
Off/Auto settings persist. CPU binary64 prepares material curves, colour
transforms and setup tables; Automatic/On use GPU FP32 for image processing
in previews and full-resolution exports/proofs. They share the selected host
and its decode/negative caches. The previous FP64 package forced CPU exports;
GPU arithmetic is not claimed to equal full-chain FP64. Off or GPU startup
failure uses native C++ binary64 for image processing;
typed chunked residency preserves double negatives across frame switches.
The preserved first 1.1.0 packages used FP32 Mesa software Vulkan instead.
Automatic/Off/On displays the actual processor. Frozen export recipes retain
the selected host's session ID. A developer CPU-physical/GPU-output path can
cross the existing RGBA16 print boundary once, leaving physical doubles
unchanged. The AMD RGBA8 display workaround remains. The macOS and Linux
paths are unaffected. Precision, original-source comparison, packaging and
validation limits: `WINDOWS_CPU_FP64.md`, `desktop/HOST-PROTOCOL.md`.

**Windows subsequent RAW feedback work.** The host may retain one bounded
immutable full decode plus its reduced interaction base (768 MiB combined),
before camera-profile/RAW-tone processing. Tone-only edits reuse it; source
identity and all lower-level decode settings participate in the key. A
temporary source carries separate actual/native dimensions for spatial
effects, is never accepted as full engine input, and is promoted before
full/source-sensitive/file operations. Canonical processing retains the
original full-resolution operation order. The UI's decode-busy state ends at
the matching canvas draw, with host/decode generations rejecting old replies.
Display-cache reads/writes have bounded scheduling; pixel I/O is outside the
cache commit lock and a family/LRU index replaces repeated directory scans.
This work ships separately in Windows 1.0.12; existing 1.0.11 archives stay unchanged. Wire and tests:
`desktop/HOST-PROTOCOL.md`, `WINDOWS_RAW_PREVIEW_FEEDBACK.md`.

- **A recipe** is format, depth, colour space, long edge, naming and folder
  (`ExportRecipe`). The export page proves the file at its own resolution
  before it is written (soft proof, §7.5 row 7c) — measured identical to the
  file, pixel for pixel.
- **Batch is a loop, one frame at a time** (`ExportPage.run`): select →
  `ensureDeveloped` → `Exporter.export` → next. No queue, no parallelism, no
  database: one full render's peak, not N.
- **The batch holds the frame.** The exporter writes *whatever frame is open*,
  so while `Session.batchExporting` is set every person's way of changing the
  open frame or the picked set is a no-op, the editor takes no hits, and agent
  tools that touch a frame are refused. `select` itself is the run's own door.
- **Windows background browsing (2026-11-09).** A window-level task store
  keeps frozen serial exports, progress, cancellation and outcomes alive while
  the export page is hidden. Library/Lighttable may open in read-only mode:
  only cached image blobs are used, without render/probe/sidecar work or
  photo-metadata writes. Missing cached images remain unavailable. Review
  stays read-only until closed/reopened; the task widget is also mounted inside
  its modal so Details/Stop remain operable. Editor changes, imports and window
  close remain protected by the existing batch/workspace lease. Concurrent
  editing and independently owned export sessions are future work.
- **Stop** cancels between frames; a frame being written is finished whole.
- **Files land whole.** `Exporter.write` finalises to a hidden
  `.<name>.partial-*` and moves it into place, so a crash never leaves a
  truncated file that a `.skip` recipe would keep as "already exists".
- **The source EXIF rides through** as a side channel; ImageIO rewrites the
  pixel dimensions to the file's own. Only typed shooting values ever make
  pixels — the date back's text and the gate's f-number (`ShootingData`,
  RFC-033, answer E10); the dictionary itself never reaches the engine.

### 7.9 Agents (RFC-026)

```
SpektraLab             the window
SpektraLab cli <cmd>   one tool call, JSON out   (installed as `spektralab`)
SpektraLab mcp         a Model Context Protocol server on stdio
```

- **Parity by construction.** All three run `Session` in the same binary:
  open is `Session.open`, process is `solveNow`, export is `Exporter.export`,
  edits land in the same sidecar. There is no second implementation to drift.
- **`AgentTools` is the one table** of tools, arguments and commands; the CLI
  and MCP are two encodings of it.
- **Off by default.** Every tool is refused until Settings ▸ Agents turns
  access on, and while a batch export runs.
- A patch is validated whole before anything is applied; ranges are the
  interface's ranges.

### 7.10 Keys

Capture One's single-key shortcuts (V/H/C tools, ←/→ frames, `,`/`.` zoom,
Y compare) are menu items, and AppKit offers a key to the menu **before** the
focused text field — measured: a modifier-free ← fired "next frame" from
inside a field. `TypingKeyGuard` is a local key monitor that sends typing keys
(characters, arrows, delete) straight to a focused editable text view.
⌘/⌃ combinations and Return, Enter, Esc, Tab still reach the menu.

### 7.11 Film Edge and Date Back (RFC-032, RFC-031)

- **The film is the canvas.** With a film edge on, the engine is handed the
  decode **cut by the crop** and returns the whole film canvas — gate, rebate,
  holes. The crop is therefore in the negative: `FilmParams.cutsFrame`
  is the one question ("is the engine's frame cut?"), `Session.canvasGeometry`
  is the identity while the film shows, and the crop tool frames the decode
  over the film print (`filmEdgeFraming`). The date alone, under a crop, a turn
  or a flip, cuts the frame the same way.
- **Formats** are the engine's table (`overscan.cpp` `kFormats`): 135, 135
  half, XPan, 645, 6×6, 6×7, 6×8, 6×9, 6×12, 6×17. The gate's shape, the edge
  print and the frame number are per stock, measured on the owner's strips;
  the edge text is the film's own words (`Session.edgeText`), never its
  marketing name, and the engine prints no maker's name of its own.
- **A re-decode holds the film.** A white balance change, or a pair's frame
  moved, re-decodes the frame; the bare decode is another shape with no film,
  so it is not put over a film canvas a develop is about to replace
  (`Session.holdsFilmCanvas`). Without a film edge the new decode is shown at
  once, as before.
- **The print stamp carries the framing** (`Session.printStamp`), because the
  same parameters with another framing is another picture.

### 7.12 The half-frame pair

- **A pair is a file**, `.spektrapair` JSON under `Sidecars/Pairs`, and its URL
  is a filmstrip `Frame`. It references two frames; it does not own them.
  Its look is an ordinary sidecar for that URL.
- **Its decode is composed** (`PairComposer.decode`): each frame decoded with
  its own white balance, framed by its own geometry, placed under its hole
  (`Hole.placement`: scale, x, y, quarter turns) on one piece — the gap black
  — no longer than one frame. Each hole is rendered once and kept, keyed on
  everything its pixels depend on; the display side is the files' embedded
  previews. One decode and one engine session, as for any frame.
- **One meter reading per hole.** The engine's meter would read both pictures
  and the gap as one scene, so each hole is metered alone and its gain applied
  to the piece (`PairComposer.exposed`; the engine's auto exposure is exactly
  a gain of 2^EV), with the engine's own meter off.
- **Per-frame print.** One negative is printed up to three times in one actor
  call (`EngineClient.renderLayers`), graded, and cut together by a Metal
  kernel (`Renderer.compositePair`). While no frame prints or grades for
  itself (`pairIsLayered`), the piece is one print and none of this runs.
  A native render is kept under a stamp that carries the frames' own prints.
- **The rails act on the picked frame** (`focusSide`): meter, Film Exposure,
  white balance and lens correction (written to the frame's own sidecar —
  the shot is the frame's in every pair and alone), Scene Placement
  (`scene_latitude_split` and the `_b_` fields), the Enlarger and Post-Dev,
  with a *Frame / + Film* scope. With the film picked, the Enlarger moves
  every frame's own print with it. A section never vanishes on a pair.
- **A crop gesture is one write.** A drag, a scroll, a pinch or a slider shows
  the frame's framed preview under the hole at once (`PairDrag`), is written
  when it rests — one undo step, one save, one develop — and stays up until
  that develop lands. The zoom holds the point under the pointer; the piece's
  size does not depend on a placement's scale.

### 7.13 The library: order, selection, sync

- **Order is the folder's.** A thumbnail dragged over another takes its place
  (`Session.moveFrame`); the order is one small file per folder under
  `Sidecars/Order` (`FrameOrder`), laid over the listing on open. Frames it
  does not name stay after their neighbour.
- **One door for dropped files** (`Session.dropped(files:)`): files from
  outside are opened (one file is "edit this"); the strip's own thumbnail is
  ignored; a file of the open folder goes on the canvas with the folder still
  around it.
- **Select all and Sync** (⌘A, Settings Clipboard ▸ Sync to N) write the ticked
  groups from the current frame to the picked set through the clipboard's own
  rules; there is no batch undo.

---

## 8. The native engine

RFC-014, implemented 2026-09-10. Read `rfc/RFC-014-native-cpp-engine.md` §8
before changing any of this.

### 8.1 Layout

```
engine/include/spektrafilm/spk_engine.h   the whole C ABI
engine/src/core/        setup maths — no GPU, no pixels, testable alone
engine/src/gpu/         gpu.hpp (the interface) + the Metal backend
engine/src/shaders/     the kernels; built by build.sh, not Xcode
engine/src/pipeline/    pipeline · scene_latitude · contrast_mask · blur · engine (the C ABI)
engine/tools/           bake_resources.py
engine/tests/           seven parity harnesses, three C++ drivers, the math guard
engine/build.sh         lib | dylib | metallib | tests | bundle | all
```

The engine compiles **into the app target**; `Tools/gen-project.py` lists its
translation units, so a new `.cpp` needs the generator or it is silently not
compiled (a link error, not a missing-file error).

### 8.2 The C ABI

1. **Nothing throws.** Every entry point is `noexcept`; failure is a negative
   `spk_status` plus `spk_last_error`.
2. **Ownership never crosses**, with one exception: `spk_result.texture` is
   returned **+1**, because the app caches textures and a texture the engine
   reused would silently become a different photograph. Swift takes it with
   `takeRetainedValue()`.
3. **Parameters are JSON** — except `spk_print_lut_table`, which hands out an
   engine-owned pointer to 431 kB of float32 for the `.cube` writer.

A C ABI rather than Swift's C++ interop: ABI-stable, narrow, and callable from
`ctypes`, which is what lets the parity harnesses drive the **shipping binary**.

### 8.3 The GPU layer

Five verbs — alloc/upload, dispatch, flush, read, texture — and nothing above
`gpu.hpp` names Metal.

**Buffer lifetime is the part to understand first.** A pooled buffer
(`gpu::BufferRef`) is handed out again only when **free** (last handle dropped)
and **idle** (its last command buffer completed). The first version checked
only the first: 25 of 27 render-parity cases wrong, no crash, no error.
Reclaiming only at frame end instead cost 6.4 s and 3.2 GB at 24 MP against
0.4 s — which looks exactly like a CPU fallback and is not one.

### 8.4 The kernels

MSL, compiled by `engine/build.sh` into `spektrafilm.metallib`, **not** by
Xcode: the app sets `MTL_FAST_MATH = YES` for its canvas, and inheriting it
drifts `exp` and fma contraction past the float32 bar, silently.
`spk_math_probe` computes `a*b - a*b` — exactly 0 under fast math — and
`spk_engine_create` refuses to start if it is; `check_math_guard.sh` proves the
guard can fire.

### 8.5 Caches, and why a slider is fast

| what | why it is expensive | keyed on |
|---|---|---|
| CAM16 `C_max` table | ~830,000 CAM16 inversions | output colourspace |
| Hanatos `tc_lut` | 192×192×81 contraction + a ray-polygon remap | stock **and the sensitivity array** |
| the session's negative | the whole film side | invalidated by a `shoot`-layer edit only |

The `shoot`/`print` tag on every wire field is therefore a correctness
concern: a `print` edit reuses the negative, a `shoot` edit must not.

### 8.6 Parity: what is measured

All seven harnesses drive the shipping binary through `spk_ctypes.py` against
the upstream Python oracle.

The Windows opt-in `grain_model=film` experiment is independent of that
oracle. It lays physical-coordinate cloud tiles at the film-density seam,
integrates transmittance over each pixel footprint, and preserves a private
session coating across tiers. Standard remains the default. Its local Vulkan
gate covers tone, skew, neighbour correlation, resolution, model switching
and bypasses; see `WINDOWS_FILM_GRAIN_EXPERIMENT.md`. No material arrays or
baked resources change, and this is not a new Python/Metal parity claim.
Its desktop chroma finish uses a wider color-only footprint for correlated
dye clouds, preserving each pixel's encoded working-space luminance. The
Standard finish is unchanged; pair layers finish before composition. This
is output appearance, not a change to the film's density distribution.

| harness | holds | result |
|---|---|---|
| `parity_setup.py` | 227 setup quantities | 0 failed, 86 bit-exact |
| `parity_schema.py` | wire schema + digested params, 6 stock pairs | identical (one recorded `KNOWN`) |
| `parity_render.py` | 27 configurations, 1 MP | 0 failed, max 2.3e-5 |
| `parity_session.py` | every wire field on a *live* session | 0 failed |
| `parity_grain.py` | grain mean/std/skew at 9 densities | 0 failed |
| `parity_exposure.py` | the meter's four modes | — |
| `parity_lut.py` | 8 print tables, LUT apply, DI normalisation | tables bit-exact, max 8.0e-6 |

The render bar is **measured**: 3e-5 absolute, because the validated Python
Metal core itself reaches 1.9e-5 on the same frame. Do not tighten it to
float32 epsilon; do not loosen it without saying what you measured.
`parity_session.py` exists because a fresh session per case never took the
user's path — open once, move sliders — and that gap hid a bug that broke
twelve print-layer fields. `build.sh dylib` does not rebuild the C++ drivers:
rebuild them, or three harnesses grade a stale engine green.

### 8.7 Speed and size, measured

45 MP, warm, M3 Max:

| tier | first | reprint | LUT flip |
|---|---|---|---|
| live 1600 px | 0.13 s | 0.01 s | 2.0 ms |
| preview 3400 px | 0.25 s | 0.04 s | 9.5 ms |
| full 7800×5800 | 0.87 s | 0.17 s | 47 ms |

Opening a 24 MP RAW is ~2.0 s, ~1.6 s of it Core Image.

**The bundle is 32 MB, and ~3 MB of it is code.** 15 MB is engine data
(constants — mostly the float16 Hanatos spectra and the 3.45 MB of print
LUTs — plus 5.8 MB of profiles), 13 MB is `Assets.car` (the Icon Composer
icon's SVG layers, which `actool` keeps so the system can compose light, dark
and tinted renderings), 3.3 MB the executable (app + engine), 148 kB the
canvas metallib. Everything else is a system framework: Metal, SwiftUI, Core
Image, ImageIO, CryptoKit, `libsqlite3`.

### 8.8 Export methods

| method | the engine does | Swift does |
|---|---|---|
| `export` | `spk_reprint` at the full tier | Layer 2, geometry, the file (ImageIO) |
| `preview_stock_lut` | the negative through the trilinear kernel | draws or writes it |
| `export_di` | the negative normalised by the LUT's axes, and the table | the 16-bit TIFF and the `.cube`, one folder |

**No file writer in the engine**, by design: ImageIO already writes the formats
and owns the colour tagging. The DI TIFF is **device RGB, not a colour** — its
channels are film densities the `.cube` indexes — and `PrintLUTTests` asserts
it carries no profile. The package is one folder of exactly two files.

### 8.9 Node timings measure encode time unless you ask

Dispatches batch into one command buffer, so a timer around a node measures
*encoding*. `progress.node_times` is empty unless `SPEKTRAFILM_NODE_TIMINGS=1`,
which flushes per node. An empty field is honest; a plausible wrong number is
not.

### 8.10 The film edge, and what a unit of the filters is

- **`overscan.cpp` + `shaders/overscan.metal`** hold the formats, the layout
  (`OverscanLayout`), the CPU raster of the edge print and the kernel's
  parameter block (`P_*`, mirrored in both files). `spk_overscan_geometry`
  returns where the gates are, normalised, so the app never guesses. A hole's
  edge has the softness a scan shows (σ 17 µm plus the pixel).
- **Native-only wire fields** go immediately before `preview_long_edge`, in
  `params.cpp` **and** `tests/parity_schema.py` in the same order, and their
  API-SPEC section is edited in the same commit (§13 the film edge and date,
  §14 the filters).
- **`filter_shift_scale`.** The oracle's `y_filter_shift` / `m_filter_shift`
  are −1…1, added to a pack in CC units (neutral ≈ 55 / 65): one CC end to
  end, 0.014 stop, invisible. The scale says what a unit is; default 1 is the
  reference, the app sends 40. A control that is wired is not thereby visible:
  its *end* is measured against the neutral (`EnlargerFilterTests`).

---

## 9. Verification

```
SpektrafilmTests      the full suite — ~550 tests, ~350 s with fixtures
SpektrafilmFrontend   everything but the real-negative class — ~7 s
engine/tests/         parity harnesses (§8.6), gpu_smoke, check_math_guard.sh
```

- **Read the duration, not the failure count.** Without the camera fixtures
  (`tests/` symlink, gitignored — the right target differs per checkout) the
  suite skips 25 cases and still reports `0 failures`, in ~18 s.
- **A green unit is not a correct surface.** Each unit of the navigator was
  right and it showed the wrong picture. `SurfaceAgreementTests` puts a crop
  and a quarter turn on the frame, reads a surface, and compares it with the
  canvas; a new surface that shows the frame belongs there. Known defects are
  pinned with `XCTExpectFailure(strict: true)`, so the marker cannot outlive
  the bug.
- **A guard must be seen to fire.** New regression tests are shown red on the
  old behaviour first; harness-level tests carry a control that reproduces the
  bug without the fix (`TypingKeyGuardTests`, `check_math_guard.sh`).
- **A change is judged while it happens.** A canvas that is correct before and
  after an edit can still show the wrong thing in between (the bare decode
  over a film canvas; a zoom with no picture until its develop). Those tests
  sample the canvas *during* the change
  (`testTheFilmCanvasStaysUpWhileItsFrameIsDecodedAgain`).
- **A snapshot is of its own window.** `--snapshot` draws the canvas through an
  offscreen stand-in; the scene's window has one too and must not draw
  (`snapshotCapture`), or the capture is a blank canvas at another zoom.
  `--pair-layer` and `--pair-zoom f s` put a pair in a given state.
- **In-process tests cannot see the window.** `Tools/snapshot.sh` cannot see a
  `CAMetalLayer`; `Tools/capture-live.sh` photographs the real window and is
  the only capture that proves the canvas draws. Neither sees a stall; the
  canvas log (`SPEKTRAFILM_CANVAS_LOG=1`) does.


### Windows upstream additions (2026-11-22)

The fixed upstream 360db893 feature set adds 96 product film profiles and
portable Vulkan/CPU64 nodes for recovered negative hue, qualified minilab
printing, four named diffusion families, lens aberrations, light-leak types
and seeds, scene curves/masks and cine film gates. Film profile arrays remain
material data. UI physical extensions negotiate with upstream_20261122;
old recipes keep optical printing unless the new look is explicitly enabled.

Source-anchored masks and negative PNG signatures enter before film exposure
and spectral reconstruction. Finished PNG signatures enter the common view
after crop/instant-paper layout and resize, before output colour conversion.
The same processed frame feeds canvas, navigator, thumbnails, proof and export.
Embedded assets survive sidecar save, explicit clipboard copying and frozen
batch snapshots. Full engine wire and bounded asset contracts are API-SPEC §21.
Favorites are local picker preferences and never alter a photo recipe.
RAW and finish exposure/temperature/tint/curves can each be copied separately.

Windows validation and provenance: WINDOWS_UPSTREAM_PARITY_20261122.md.
