# Windows editing workflow · 2026-11-05

The independent `output/5219-trial` build is retained. Its alternative
inversion/scene-light workflow is not added to the normal product selector.
No film or paper measurement data is changed by this work.

## User controls

- Post-Dev → Cast removal / 去色罩／偏色校正, initially collapsed and disabled.
  A known neutral patch or manual ±0.3 D channel offsets sets a correction;
  Strength mixes its log-density gain. It preserves linear Y before output
  gamut limitations. It corrects a developed positive, not scanner-negative
  inversion. RAW WB, chosen film and paper remain independent.
- General → Remember edits for each photo, on by default. RAW, materials,
  Post-Dev, geometry and undo history reopen from the existing atomic sidecar
  store. Off retains subsequent changes in session memory across selection,
  but does not replace disk recipes; restart restores the last saved recipe.
  On again saves the current photo. Previous saved work is not deleted.
- Right-click the canvas, strip, library or contact-sheet card for 0–5 stars,
  custom tags and Show in folder. Library rating filters and tag search share
  the same persisted record. Metadata is saved independently of the edits switch.
  Album/source refresh preserves it. These are local catalogue records, not
  embedded EXIF/XMP metadata. Existing explicit pair-hole menus retain priority.
- Copy Settings includes an independently selectable Post-Dev colour group;
  photo-specific masks, instant writing, framing and crop do not travel with it.

## Tone audit and fixes

Regression tests demonstrated that old Shadows +100 turned pure black into
encoded RGB 0.25/0.25/0.25, and additive channel lifting diluted chroma.
Negative contrast at the schema extreme could reverse a ramp. The old
ProPhoto exposure used gamma 2.2 despite working in ProPhoto gamma 1.8.
All three are corrected in the CPU reference, native Vulkan and legacy WebGL
grade; native local-mask tone follows the same equations.

Shadows/Highlights now change their respective regions, preserve black,
mid-grey and white, and scale channels together. Contrast is monotone and
endpoint preserving. Whites/Blacks act on separate ends; the UI's positive
values brighten. Brightness remains under a secondary disclosure. Exposure
range is ±5 EV, contrast and tone ends ±100. RAW/Post-Dev add Vibrance; RAW
also gains global Saturation. Vibrance favors muted colours without claiming
Adobe's skin protection. Zero settings and disabled cast retain identity.

A second regression demonstrated a RAW ramp reversal when extreme contrast,
shadow/highlight and endpoint changes were summed from one input. Those
individually monotone EV maps are now composed sequentially, preserving
linear HDR headroom and channel ratios. RAW decoding, camera calibration,
lens/WB order and film-side scene placement remain in their owning stages.
Pre-Dev keeps explicit physical exposure/scene-fit controls instead of
duplicating Post-Dev tonal sliders that could unintentionally change film exposure.

Existing recipes with nonzero tone controls intentionally use the corrected
equations and may need fine tuning; their saved numeric edits remain intact.
Adobe documents its Basic controls as image adaptive. These improvements
align region/endpoint behavior and everyday controls; they do not claim to
reproduce Adobe's proprietary processing, recover clipped JPEG data, or prove
a film colour response more realistic.

Reference: [Adobe tone-control procedure](https://helpx.adobe.com/lightroom-classic/desktop/help/tone-control-adjustment.html).

## Verification

- Three Post-Dev regressions and the combined RAW-ramp regression were shown
  failing before their corresponding corrections.
- `spk_vulkan_view`: actual GPU endpoint/monotonicity/chroma and density/Y
  oracle, disabled identity, working-space exposure, cache, geometry, proof
  and RGB8/RGB16 file paths.
- `spk_host_raw_tone`: synthetic linear HDR, RAW colour, neutral bypass,
  combined tone monotonicity, saturation/vibrance, input bounds.
- `editing_workflow_host.mjs`: creates its own ramp/pure-green PNG, runs the
  real framed host, checks trial hidden/off identity/repeatability, decodes the
  actual PNG16 file and compares with display pixels. Observed maximum error:
  **0 of 65535 codes** for the generated chart and frozen tested recipe.
- Desktop unit integration gate: **695 passed, one existing real-host fixture
  case skipped**; no claim that mocked RAW input validates a real camera decoder.
- Browser end-to-end checks cover switching/restart, memory off/on behavior,
  RAW and Post-Dev controls, undo, nested context menus, metadata restart and
  linked filters. Only generated/mock fixtures are used.

No personal photographs are used. No upstream Python parity or macOS Xcode
suite is available in this Windows checkout; native Windows numeric/file
gates are the evidence for the changed rendering path.

The subsequent full CPU export and three-mode GPU preview implementation ships
with these changes in 1.1.0. Precision is explicitly FP32 for physical kernels,
with CPU double setup/final colour; see `WINDOWS_CPU_RENDERING.md`.
