# 5219 density scan experiment — 2026-11-04

This opt-in output is based on the density inversion used by
[Kaixi2004/DARKTABLE-DIVERE](https://github.com/Kaixi2004/DARKTABLE-DIVERE)
and [V7CN/DiVERE](https://github.com/V7CN/DiVERE).
It is not an independently measured 5219 scanner profile or a claim of
agreement with a particular commercial LUT. The stock/profile resources are
unchanged. Original photographic and print paths remain available.

## What was implemented

Select Kodak Vision3 500T, then **5219 scan experiment → DiVERE density
inversion**, or the matching output in the Print picker. One frame, film
edge/date back off. The choice, input light and density contrast are saved,
undoable, copied with Film and Paper, and sent to previews and frozen exports.
Old sidecars default off; an old host without the experimental capability
receives no new fields. Screenshots in `screenshots/` remain the released UI;
they have not been replaced with this experiment.

The negative goes through the film's target-paper spectral sensitivity with
its known base removed wavelength by wavelength. Its neutral response is
calibrated with the existing DI neutral-wedge machinery. The calibrated
relative density goes through DiVERE's equation:

    log10(positive) = pivot + (density - pivot) * gamma - dmax
    pivot = 0.7
    dmax = pivot * (1 - gamma) - log10(0.184)

This uses the engine's own **printing-density basis**. DiVERE's default
Status M → printing-density matrix is not copied onto these channels: they
are already in printing density and no scanner sensor was involved. Its
paper presets and AI WB are not enabled. This adapts the method; it does not
claim bit-for-bit equivalence to darktable's full negative-scan workflow.
The neutral correction is profile-derived. The scan-output RGB matrix is
fitted on the complete developed/inverted model at reference light, within
Pointer's gamut and a fixed sRGB fit gamut, not on the user's photograph or
the current input RGB representation. No material measurements are edited.

The output is normal working RGB through the usual gamut mapping and CCTF.
There is no second paper, print glare, EDR, scanner sharpening or scanner blur.
Print brightness and filter-shift controls act as the established DI-style
scan exposure/channel offsets. Density gamma changes contrast around a fixed
grey anchor. Film exposure, grain, halation and DIR remain film operations.

## Input light and limits

`balanced` interprets the existing white-balanced scene estimate under the
stock's reference illumination. `T` explicitly chooses that same reference.
`D65` reconstructs standard daylight from the balanced RGB while keeping the
film's spectral sensitivity and neutral scan calibration at its reference.
Thus daylight's cast survives the scan instead of being recalibrated away.

This does **not** undo every camera WB/profile decision or reconstruct a
unique scene spectrum from three RGB values. RAW continues to use its existing
decode; JPEG/TIFF remain rendered inputs. The light choice is an assumption,
not inferred as fact from EXIF. No measured Wratten 85 transmission is added.
A sensor-level scene-light reconstruction and real 5219 ECN-2 chart/scan
validation remain separate research work. ISO is not changed as metadata.

## Synthetic diagnosis of the green shift

Use synthetic linear sRGB, not personal files. With 5219 + 2383, 0 EV,
auto exposure/grain/glare/halation off, pure green [0,1,0] produced:

| Boundary | Values | Units |
|---|---|---|
| Input | 0, 1, 0 | linear sRGB |
| Scan | 0.29026, 0.36056, 0.02645 | XYZ under viewing illuminant |
| Before gamut | 0.37160, 0.39543, -0.02828 | linear sRGB |
| After gamut | 0.36868, 0.38858, 0.01747 | linear sRGB |
| Output | 0.64113, 0.65656, 0.14038 | encoded sRGB |

The strong yellow-green shift exists before gamut compression. Compression
also changes the out-of-gamut blue component; it is not the sole source.
This establishes where to investigate, **not** that a real film/print should
preserve a digital primary, nor which material profile is inaccurate.

Midgrey alone is insufficient: legacy 5219 + 2383 also shows shadow/highlight
channel crossover. No global WB change is applied as a workaround.

The `product_defaults` override disables print exposure compensation but
keeps normalization. At 0 EV, true/false gave bit-identical synthetic output;
at ±2 EV they differed in print brightness and colour. The override is real
but cannot explain this default 0 EV green shift on its own.

## Verification

`spk_divere_5219` uses only synthetic grey/green/blue patches. It checks neutral
wedge/channel separation, daylight cast preservation, T/balanced agreement,
absence of a second paper/EDR/glare pass, density-gamma grey anchoring,
legacy-off identity, encoded/linear input invariance and sRGB/ProPhoto input
representation invariance. At the measured build these were bounded by 1 and
20 UNORM16 codes respectively; the independently rounded baked RGB matrices
are not exact numerical inverses. This does not establish colour accuracy for
every exposure or for extreme primaries with physical effects disabled. It failed against the
old DLL with `unknown parameter 'divere_inversion'`, then passed on the new
engine. Frontend checks cover schema/wire, old hosts, persistence, mode
isolation, stage switching and copied settings.

Set `SPEKTRAFILM_STAGE_DUMP_DIR` to a new output directory for per-stage float
files. Names contain sequence, stage, width, height and channels. Data are
packed, row-major float32 RGB/XYZ/density in the named units. Do not compare
CMY, log exposure and XYZ triplets as if they were the same display space.
Diagnostics read back GPU results and never substitute a CPU render.

On Windows, `engine/tests/diagnose_green.ps1` generates the synthetic input,
normal-print/neutral-scan/daylight comparisons, PNG swatches and stage dumps.
The native test exercises the normal DIR-enabled film model; disabling DIR
remains a separate, deliberately nonstandard material experiment. Its extreme
red hue still needs further work and real-film validation. Paper-latitude
fitting is disabled in the new scan, rather than reporting unused paper data.
