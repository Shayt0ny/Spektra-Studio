# Native CPU FP64 · Windows 1.1.0 revision

The subsequent GPU export revision defaults the GUI to CPU binary64 setup
and GPU FP32 image processing, sharing preview/export caches. Off and the
explicit CPU reference path retain the calculations documented here.
Current policy, measurements and precision limits: `WINDOWS_GPU_EXPORT.md`.

The revised Windows application uses native C++ binary64 for CPU processing.
`spektralab-host --cpu` needs no graphics driver, Vulkan loader, Mesa or Python.
The earlier 1.1.0 ZIP/installer/source archives remain untouched as the FP32
comparison build. New artifact names include `FP64`; the requested app version
remains 1.1.0.

## Calculation and storage

The existing topology, measured profiles, research materials, optional cast
correction and AMD fixes remain. A build-time generator compiles the engine's
54 production kernels into native double operations, with unsupported syntax
failing compilation. There is no runtime shader compiler. CAM16 uses the full
host inverse, and IIR uses the original scalar double recurrence. Fast math and
implicit FMA contraction are disabled. Up to eight persistent CPU threads are
reused, leaving headroom on smaller processors.

Windows allocation admission retains 256 MiB of system commit headroom and
releases idle cache storage before refusing an oversized allocation. Allocation
failures report a recoverable render error instead of silently changing precision.

The subsequent CPU export memory repair materializes scratch storage only
when its type is known, avoids redundant float32 images on double reuse, and
reclaims idle storage before retrying allocator failures. The generated 24 MP
export regression and unchanged precision/device policy are recorded in
`WINDOWS_CPU_EXPORT_MEMORY.md`.

The public decoded-input ABI is float32 and is widened before processing. Host
setup constants retain their original double values. Film exposure, density,
DIR, grain, halation, enlarger, paper, scanner and output transfer functions run
in binary64. Original baked LUT storage is retained; widening a half-precision
source table would not add measured information. The existing UNORM16 print
cache between physical processing and Layer 2 remains an explicit boundary.

Negative copies and temporary on-disk session residency preserve double
storage. Residency streams bounded chunks, records plane type and restores
aliases; packed pixels remain integers. In-place proof packing keeps the
floating input alive until the packed output has been written.

CPU capabilities report `processing_device: cpu`, `working_precision: float64`,
`render_core: native-cpu-fp64` and `gpu_available: false`. The Windows app and
CLI use the CPU host for final export/proof. Auto/Off/On is still the optional
GPU preview policy. Hardware preview remains FP32 and retains the AMD display
and math workarounds. No material response was changed to hide rendering error.

## Reference checks

The test-only upstream checkout is andreavolpato/spektrafilm at
`3bb2c2d2801ff68b92019cf1dbcbb133d60832bc`, with colour-science 0.4.6.
`engine/tests/cpu64_reference.py` takes explicit reference/library/resources
and output paths. It refuses missing or stale stage exports. Python and its
dependencies are not included in the product.

Sixteen generated RGB/green/neutral cases cover exposure, AE, encoded input,
DIR, gamma, preflash, filters, scanner correction/blur, lens blur, halation,
Gold, Portra, 5219 and sRGB/ProPhoto output. A separate 1200×900 generated frame
exercises the bare chain and spatial halation. Seven physical/output taps
agree at approximately 1e-15 absolute precision; tested 16-bit physical output
codes match the upstream reference exactly.

Pixel comparisons disable grain and glare. The port retains its Philox grain
stream rather than NumPy's stream, so random textures are not claimed to be
pixel-identical to Python. Glare is random. Intentional product differences
recorded in AGENTS.md remain, including print-exposure compensation policy and
halation amount semantics. This restores double calculations, not every
stochastic realization or upstream default.

`cpu64_host.mjs` exercises 42 film/paper recipes, 39 distinct results, all eight
added research materials, actual PNG16 exports, default stochastic processing
and rejection of the withdrawn experimental grain model. No personal photos
are used. The independent 5219 trial is excluded from production builds.

## Interaction

Completed intermediate previews are shown during slider, curve and colour
wheel gestures, avoiding starvation when edits arrive faster than rendering.
Session/decode/display guards remain. CPU gestures use an 800-pixel physical
live tier; release restores the saved preview size, applies the final edit and
then schedules full detail. Transient previews are not saved to photo recipes
or the persistent display cache. Exports always use the full source.

Sliders coalesce pointer updates to animation frames. Curve histograms are
memoized by the output image. Full refinement waits until the gesture ends.
The continuous-drag regression was demonstrated failing with intermediate
presentation disabled, then passing with final-edit convergence and tier
restoration enabled.
