# Optional native 65³ CPU print table — 2026-11-09

> Current status, 2026-11-10: the unified application uses the precise CPU
> pipeline. Production builds default
> `SPEKTRALAB_EXPERIMENTAL_CPU_PRINT_LUT65=OFF`, and desktop launch clears the
> old environment opt-in. Developer native hosts require that build option
> explicitly ON as well as the environment flag. The separate trial-edition
> features described below are historical and have been removed from the
> current application. Measurements remain records of those earlier trials.
> See [current unified behavior](WINDOWS_UNIFIED_RENDERING_20261110.md).

The user subsequently authorized trying a 65³ print table provided appearance
is preserved. It is now an opt-in native experiment, with the precise default
retained. It is not bit-exact and is not yet a normal Settings choice.

An independent `hybrid-default,cpu-print-lut65` trial build enables the table
only in CPU workers, while retaining GPU interaction. It has separate app
identity `app.spektralab.hybrid-lut65-20261109`; enriched
`hello.acceleration.cpu_print_lut65` identifies the trial policy. Settings
warns of small possible differences and the quality badge includes `65³`.

## Implementation and use

Set `SPEKTRAFILM_CPU_PRINT_LUT=65` in the environment before starting the new
native host/application. Absence preserves the precise original computation.
The flag affects only native CPU; GPU remains unchanged. A running process
must be restarted to change the mode safely. It does not edit photo recipes
or measured material data, and adds no Python runtime dependency.

The table replaces only negative CMY density -> scanned XYZ, including paper
exposure/development. It samples the existing native FP64 spectral stages.
Glare, XYZ conversion, CAM16 gamut compression, scanner blur, sharpening,
EDR and output encoding retain their original nodes and order. Film exposure,
halation, couplers and grain run before the lookup and remain unchanged.

The table stores cube-root XYZ as float32, with FP64 local cubic interpolation
over four nodes per axis. It occupies about 3.14 MiB plus a bounded temporary
grid. Density bounds come from the current actual negative, rounded outward;
there is no clipping to a guessed profile range. Table reuse requires matching
resolved params and an enclosing domain. Lookup uses 65536-pixel tiles and the
existing cancellation-aware native workers, retaining double output planes.

Active enlarger defocus, physical overscan, contrast-mask work, DI/research
inversion, striped processing and diagnostic stage dumps retain their precise
path. Nonfinite samples also decline lookup. This is intentional: enlarger
blur happens before paper development and cannot be moved to the end.

`hello.capabilities.backend.experimental_features` includes `cpu_print_lut65`
when requested, with `print_approximation` explaining the approximation and
fallback. `math_mode` also distinguishes the experimental process so desktop
display-cache keys cannot collide with precise CPU results. Storage/arithmetic
remain binary64, but this is explicitly not full-chain FP64 parity.

The separate validation executable in `build/hybrid-render-20261109` was built
for the precise hybrid path, without this flag. No installer/archive is made.
The opt-in trial is built independently into `build/hybrid-lut65-20261109`;
the precise version is not replaced.

## Evidence and limits

The independently implemented test harness samples the native density -> XYZ
stage and retains the real native glare/gamut/scanner/output stages. Five
640x480 synthetic density sets cover Portra, altered exposure/filters, dark
printing with stronger glare, Tri-X and Provia. Local cubic passed the chosen
screening limits: mean DeltaE00 <=0.1, p99 <=0.5, max <=1, equal-density ramp
max <=0.15. Trilinear failed one ramp check (0.166), so it was not adopted.
These are experiment thresholds, not a guarantee for every photograph/profile.

The cubic runs measured mean DeltaE00 <=0.0068, p99 <=0.0322, max <=0.295;
warm print-stage speedup was about 2.47–3.91x. Baking took 66–155 ms. These
small-fixture timings exclude I/O, film development and table upload/readback;
they do not predict whole-RAW acceleration.

The host test `host_cpu_print_lut65.py` exercised the actual optional route,
required nonidentical approximate pixels (so an exact fallback cannot give a
false pass), and found mean/p99/max DeltaE00 0.00715 / 0.0286 / 0.0615.
TIFF pixels agree with file proof; display/file rounding differed by at most
one 16-bit code. Active enlarger defocus was byte-identical to the precise
host, confirming fallback rather than reordered blur.
The final host gate also changes print exposure to require a new compatible
table and confirms physical overscan output is byte-identical to precise CPU.

The requested `DSC09029.ARW` private copy was tested at 6656x9984 with Portra
400 / Portra Endura. The old and new arms share seed 1254007329; glare is
disabled for comparison, other physical effects retained. Complete TIFF pixel
comparison found mean absolute 16-bit channel difference 3.20 codes, maximum
87. A deterministic stride sample of 523256 output pixels found mean/p99/max
DeltaE00 0.00733 / 0.02365 / 0.06472. This is very small measured difference,
not zero error or exhaustive colorimetric measurement of all 66 MP.

This run took 2.88 s open, 43.69 s full physical processing plus bounded
1707x2560 display return, then 19.17 s cached full TIFF output. An earlier
precise run took 57.53 s and 15.69 s respectively. They were separate runs
on a desktop with other apps, not a controlled paired performance claim.
The cached TIFF cost was not improved by the print LUT because its print was
already cached. No spektralionkk executable was benchmarked on this machine.

Owned reports: `build/print-lut65-cubic-20261109/quality-report.json`,
`build/print-lut65-photo-20261109/report.json`. Source hash stayed unchanged.
Broader camera/material/wide-gamut and live-window comparison remain before
making this a default. The precise CPU path stays available throughout.

Final core gates: CTest 69/69 (including interpolation endpoint/domain unit
checks), fixed-upstream CPU oracle 16 cases with identical 16-bit codes,
actual optional-host color/proof/fallback check passed. Frontend 749 passed /
one existing real-host skip. Desktop normal/cpu-only had each passed 40 tests
with one ignored; the separate trial's desktop feature checks are recorded
with its build. These counts do not replace broad visual acceptance.

The trial desktop feature gate passed 40 tests / one ignored. Its independent
window started with the updated native host and rendered the requested RAW
at full physical size. With both validation apps holding large RAW sessions,
the real window logged insufficient system commit capacity for another Vulkan
source preview; developed GPU output subsequently landed. The precise window
also exposed its memory-deferred CPU badge. Do not quote these simultaneous
window runs as speed measurements or claim complete live-window acceptance.

## Reference

The CPU table idea was reviewed from Donji-zzZ/spektralionkk commit
`bbc71529bc3d2b060b413a955cd4f491561d1e6c`, `app/spektralionkk/fastprint.py`.
That implementation bakes through linear output RGB and uses trilinear lookup;
this native experiment instead stops at XYZ and uses local cubic so the
existing glare/gamut/spatial order is retained. No Python implementation or
external material data was copied into the runtime.
