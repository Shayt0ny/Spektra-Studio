"""Sequential GPU/precise CPU RAW acceptance, with an owned source copy.

Only one native worker is alive at a time. Disable glare and fix the source
seed for comparisons; grain, halation and couplers retain their defaults.
"""
import argparse
import hashlib
import json
import time
from pathlib import Path
from host_smoke import Host
from host_proof import good, tiff_pixels

parser = argparse.ArgumentParser()
for name in ('host', 'resources', 'input', 'output'):
    parser.add_argument('--' + name, type=Path, required=True)
parser.add_argument('--reference-tiff', type=Path)
args = parser.parse_args()
args.output.mkdir(parents=True, exist_ok=True)
digest = lambda data: hashlib.sha256(data).hexdigest()
initial = digest(args.input.read_bytes())
rows = []
params = dict(film_stock='kodak_portra_400', print_stock='kodak_portra_endura',
              glare_active=False, preview_long_edge=1920)
for processor in ('gpu', 'cpu'):
    worker = Host([str(args.host.resolve()), '--resources', str(args.resources.resolve()),
                   *(['--cpu'] if processor == 'cpu' else [])])
    try:
        hello, _ = good(worker, 'hello')
        backend = hello['capabilities']['backend']
        assert backend['processing_device'] == processor, backend
        if processor == 'cpu':
            assert backend['working_precision'] == 'float64'
            assert 'cpu_print_lut65' not in backend.get('experimental_features', [])
        started = time.perf_counter()
        opened, _ = good(worker, 'open', dict(path=str(args.input.resolve()), params=params))
        open_ms = (time.perf_counter() - started) * 1000
        request = dict(session=opened['session'], source_path=str(args.input.resolve()),
                       tier='full', stochastic_seed=1254007329, generation=1)
        started = time.perf_counter()
        shown, pixels = good(worker, 'render_view', dict(request, long_edge=2560, display='srgb', format='rgba16'))
        render_ms = (time.perf_counter() - started) * 1000
        assert shown['image']['source_width'] == opened['width']
        assert shown['image']['source_height'] == opened['height']
        assert max(shown['image']['width'], shown['image']['height']) == 2560
        assert pixels
        del pixels
        filename = args.output / (processor + '.tif')
        started = time.perf_counter()
        saved, _ = good(worker, 'export_frame', dict(request, path=str(filename.resolve()),
                         format='tiff16', color_space='srgb'))
        assert saved['processing_device'] == processor, saved
        export_ms = (time.perf_counter() - started) * 1000
        codes = tiff_pixels(filename)
        row = dict(processor=processor, backend=backend, width=opened['width'], height=opened['height'],
                   open_ms=open_ms, first_full_display_ms=render_ms, cached_full_tiff_ms=export_ms,
                   tiff_pixel_sha256=digest(codes), file_bytes=filename.stat().st_size)
        if processor == 'cpu' and args.reference_tiff:
            reference = tiff_pixels(args.reference_tiff)
            assert codes == reference, 'precise CPU pixels changed from the previous accepted native CPU'
            row['matches_previous_precise_cpu'] = True
        rows.append(row)
        print(json.dumps(row), flush=True)
        good(worker, 'shutdown')
        worker.p.wait(timeout=20)
    finally:
        if worker.p.poll() is None:
            worker.p.kill()
            worker.p.wait(timeout=20)
    assert digest(args.input.read_bytes()) == initial, 'test source changed'
result = dict(passed=True, sequential_workers=True, source_unchanged=True,
              source_sha256=initial, glare_disabled=True, rows=rows)
(args.output / 'report.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
