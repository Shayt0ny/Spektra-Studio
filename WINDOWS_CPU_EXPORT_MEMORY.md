# CPU FP64 export memory repair · Windows 1.1.0

This revision keeps the CPU film/paper/grading/export path and preview GPU
policy. It adds no export precision/device switch and changes no film data.

## Failure and repair

A generated 6000 × 4000 RGB chart, full resolution, grain and halation on,
glare off, shadows/highlights/vibrance/chroma reduction and a quarter turn
reproduced `not enough memory for CPU rendering` in the preserved FP64 host
when only that test process was limited to 3072 MiB of commit by a Windows
job. Other applications and the machine's page-file settings were untouched.

The executor eagerly created float32 zero storage for every new temporary.
Reusing a double temporary cleared its length but retained its capacity,
then allocated a redundant float32 image. Widening also tested the full
allocation size even when double capacity was already present. Reclamation
at the initial ABI allocation missed later widening allocations and allocator
failures caused by process limits rather than global commit exhaustion.

Scratch buffers now start as logical zeroes and materialize the required
integer or double representation on first use. Reuse retains at most one
representation. Allocation checks count additional capacity; an allocation
failure releases unused pooled storage and retries once, retaining all live
inputs and persistent caches. Explicit reads, partial copies and on-disk
residency preserve zero initialization and binary64 values. A genuinely
unaffordable live working set still returns a recoverable memory error.

The same 24 MP export completes under the same 3072 MiB process limit with
the repair, producing a 4000 × 6000 PNG16 through CPU film and CPU output
processing. This is a bounded regression, not a claim that every image or
effect fits in 3 GiB. The unchanged FP32 GPU preview executor is not used to
substitute for final double calculations.

CPU file/proof output colour conversion also reuses the executor's bounded
worker pool instead of running all pixels on one thread. Each tile stays at
16384 pixels, workers write disjoint pixels and combine integer statistics;
per-pixel double arithmetic and rounding order stay unchanged. No additional
thread pool, full image copy or GPU requirement is introduced.

## Reproduction

`engine/tests/cpu64_precision.cpp` checks that large double temporary reuse
does not retain a second float32 image, implicit-zero reads, partial writes,
exact arithmetic and typed residency. The old allocator fails the duplicate
storage check; the repaired allocator passes.

The opt-in full-size fixture uses Node and the native test wrapper built by
CMake as `spk_cpu64_memory_limit.exe`; no Python or personal photographs are
needed. From the repository root in PowerShell:

```powershell
$env:CPU_TEST_HOST = (Resolve-Path build/beta/engine/host/spektralab-host.exe).Path
$env:CPU_TEST_LIMIT_MIB = '3072'
node engine/tests/cpu64_export_memory.mjs `
  build/beta/engine/spk_cpu64_memory_limit.exe `
  build/beta/engine/resources output/cpu64-export-memory-check
```

The wrapper inherits protocol handles and constrains only the child it
creates. Closing it terminates that child. `CPU_TEST_WIDTH`/`CPU_TEST_HEIGHT`
may select other generated dimensions. Results, the owned chart, output
PNG16 and a report are stored in the requested output directory. The fixture
has a 30-minute request deadline for slow CPUs and does not benchmark speed.

The separate upstream reference comparisons still disable stochastic stages;
they do not claim NumPy and Philox grain realizations are pixel-identical.
`engine/tests/cpu64_export_parallel.mjs` compares 1 and 8 CPU workers across
five PNG16 output spaces, rotated/cropped geometry, soft-proof pixels and
integer gamut statistics. Its input must be a generated chart of at least
16384 pixels so that the parallel output path really runs.
