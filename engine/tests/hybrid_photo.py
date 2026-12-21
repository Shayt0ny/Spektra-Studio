"""Owned-copy RAW integration: GPU feedback, cancellable CPU and exact CPU file.

Run without other builds/benchmarks. No sidecars or source writes. Glare is
disabled only so the final file can be compared to the previous CPU result.
"""
import argparse
import hashlib
import json
import threading
import time
from pathlib import Path
from host_smoke import Host
from host_proof import good, tiff_pixels


def main():
    parser = argparse.ArgumentParser()
    for name in ('host', 'resources', 'input', 'output', 'reference-host'):
        parser.add_argument('--' + name, type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    source = str(args.input.resolve())
    initial = hashlib.sha256(args.input.read_bytes()).hexdigest()
    rows = []

    def record(stage, **details):
        rows.append(dict(stage=stage, **details))
        print(json.dumps(rows[-1]), flush=True)

    hosts = [Host([str(args.host.resolve()), '--resources', str(args.resources.resolve()), *flags])
             for flags in ([], ['--cpu'])]
    gpu, cpu = hosts
    params = dict(film_stock='kodak_portra_400', print_stock='kodak_portra_endura',
                  glare_active=False, preview_long_edge=1920)
    try:
        for name, host in zip(('gpu', 'cpu'), hosts):
            hello, _ = good(host, 'hello')
            assert hello['capabilities']['backend']['processing_device'] == name
            record(name + '_backend', backend=hello['capabilities']['backend'])
        opened = []
        for name, host in zip(('gpu', 'cpu'), hosts):
            start = time.perf_counter()
            result, _ = good(host, 'open', dict(path=source, params=params))
            opened.append(result)
            record(name + '_open', ms=(time.perf_counter() - start) * 1000,
                   width=result['width'], height=result['height'])
        assert opened[0]['width'] == opened[1]['width']
        assert opened[0]['height'] == opened[1]['height']
        # Match the first stochastic film seed of the previous native binary.
        # The old host has no view-seed field, so its reference arm performs
        # exactly one film render. The new arm pins that same realization.
        mask = (1 << 64) - 1
        seed = (0x243F6A8885A308D3 + 0x9E3779B97F4A7C15) & mask
        seed = ((seed ^ (seed >> 30)) * 0xBF58476D1CE4E5B9) & mask
        seed = ((seed ^ (seed >> 27)) * 0x94D049BB133111EB) & mask
        seed = (seed ^ (seed >> 31)) & 0xffffffff
        view = dict(tier='full', long_edge=2560, display='srgb', format='rgba16', stochastic_seed=seed)
        start = time.perf_counter()
        shown, pixels = good(gpu, 'render_view', dict(view, session=opened[0]['session']))
        assert shown['image']['source_width'] == opened[0]['width']
        assert shown['image']['source_height'] == opened[0]['height']
        record('gpu_first_native_render_display', ms=(time.perf_counter() - start) * 1000,
               image=shown['image'], timings=shown.get('timings_ms'))
        del pixels

        # One reader per pipe. Main sends cancel but lets the render reader
        # consume its own reply before reading the cancellation response.
        outcome = {}
        def cpu_render(progress):
            start = time.perf_counter()
            try:
                outcome['reply'] = cpu.call('render_view', dict(view, session=opened[1]['session'], progress_id=progress))
            except Exception as error:
                outcome['error'] = error
            outcome['ms'] = (time.perf_counter() - start) * 1000

        worker = threading.Thread(target=cpu_render, args=('obsolete-refine',))
        worker.start()
        good(gpu, 'set_params', dict(session=opened[0]['session'], delta=dict(exposure_compensation_ev=.25)))
        start = time.perf_counter()
        _, feedback = good(gpu, 'render_view', dict(view, session=opened[0]['session']))
        assert feedback and worker.is_alive(), 'CPU should still be working during GPU feedback'
        record('gpu_edit_while_cpu_busy', ms=(time.perf_counter() - start) * 1000)
        del feedback
        start = time.perf_counter()
        cancelled = cpu.send('cancel', dict(session=opened[1]['session'], progress_id='obsolete-refine'))
        worker.join(timeout=120)
        assert not worker.is_alive() and 'error' not in outcome, outcome
        assert outcome['reply'][0].get('error', {}).get('code') == 'cancelled', outcome['reply'][0]
        cancel_header, _ = cpu.wait(cancelled)
        assert cancel_header.get('ok'), cancel_header
        record('cpu_cancel', ms=(time.perf_counter() - start) * 1000)
        outcome.clear()

        start = time.perf_counter()
        final, pixels = good(cpu, 'render_view', dict(view, session=opened[1]['session'], progress_id='cpu-final'))
        record('cpu_final_display', ms=(time.perf_counter() - start) * 1000,
               image=final['image'], timings=final.get('timings_ms'), sha256=hashlib.sha256(pixels).hexdigest())
        del pixels
        start = time.perf_counter()
        output = args.output / 'cpu-final.tif'
        result, _ = good(cpu, 'export_frame', dict(session=opened[1]['session'], source_path=source,
                         params=params, path=str(output.resolve()), format='tiff16', color_space='srgb',
                         output_processor='cpu', stochastic_seed=seed, adjustments={}, geometry={}))
        export_ms = (time.perf_counter() - start) * 1000
        assert result['processing_device'] == 'cpu' and result['output_processor'] == 'cpu'
        digest = hashlib.sha256(tiff_pixels(output)).hexdigest()
        # Product stochastic grain advances when a render starts, including a
        # cancelled one. Comparing it to an older run with a different number
        # of previews is invalid. Pin the same realization in independent arms.
        reference = Host([str(args.reference_host.resolve()), '--resources', str(args.resources.resolve()), '--cpu'])
        hosts.append(reference)
        reference_output = args.output / 'previous-cpu.tif'
        good(reference, 'export_frame', dict(source_path=source, params=params,
             path=str(reference_output.resolve()), format='tiff16', color_space='srgb',
             output_processor='cpu', adjustments={}, geometry={}))
        expected = hashlib.sha256(tiff_pixels(reference_output)).hexdigest()
        assert digest == expected, 'Hybrid CPU final differs from the previous deterministic CPU result'
        record('cpu_cached_tiff16', ms=export_ms, sha256=digest, exact_previous_cpu_pixels=True)
        assert hashlib.sha256(args.input.read_bytes()).hexdigest() == initial
        (args.output / 'report.json').write_text(json.dumps(dict(passed=True, source_unchanged=True,
            source_sha256=initial, glare_disabled=True, stochastic_seed=seed, rows=rows), indent=2))
    finally:
        for host in hosts:
            if host.p.poll() is None:
                try:
                    good(host, 'shutdown')
                    host.p.wait(timeout=20)
                except Exception:
                    host.p.kill()


if __name__ == '__main__':
    main()
