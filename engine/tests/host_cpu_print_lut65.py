"""Native optional fast-print route: colour QA, frozen files and exact fallback.

Uses oracle numpy/colour only for comparison, never in the application.
"""
import argparse
import json
import os
from pathlib import Path
import tempfile
import numpy as np
import colour
from host_smoke import Host, write_png
from host_proof import good, tiff_pixels

parser = argparse.ArgumentParser()
parser.add_argument('--host', required=True)
parser.add_argument('--resources', required=True)
args = parser.parse_args()
previous = os.environ.pop('SPEKTRAFILM_CPU_PRINT_LUT', None)
exact = Host([args.host, '--resources', args.resources, '--cpu'])
os.environ['SPEKTRAFILM_CPU_PRINT_LUT'] = '65'
fast = Host([args.host, '--resources', args.resources, '--cpu'])
if previous is None:
    os.environ.pop('SPEKTRAFILM_CPU_PRINT_LUT', None)
else:
    os.environ['SPEKTRAFILM_CPU_PRINT_LUT'] = previous

try:
    with tempfile.TemporaryDirectory(prefix='spk-print65-') as folder:
        source = Path(folder) / 'owned.png'
        write_png(str(source), 320, 240)
        sessions = []
        params = dict(auto_exposure=False, grain_active=False)
        for host in (exact, fast):
            opened, _ = good(host, 'open', dict(path=str(source), params=params))
            sessions.append(opened['session'])
        hello, _ = good(fast, 'hello')
        assert 'cpu_print_lut65' in hello['capabilities']['backend']['experimental_features']
        views = []
        for host, session in zip((exact, fast), sessions):
            _, pixels = good(host, 'render_view', dict(session=session, tier='full', display='srgb', format='rgba16', stochastic_seed=42))
            views.append(pixels)
        assert views[0] != views[1], 'test never exercised the approximation'
        def rgb(data):
            return np.frombuffer(data, dtype='<u2').reshape(-1, 4)[:, :3] / 65535
        space = colour.RGB_COLOURSPACES['sRGB']
        def lab(data):
            return colour.XYZ_to_Lab(colour.cctf_decoding(rgb(data), function='sRGB') @ space.matrix_RGB_to_XYZ.T, space.whitepoint)
        delta = colour.delta_E(lab(views[0]), lab(views[1]), method='CIE 2000')
        assert delta.mean() <= .1 and np.percentile(delta, 99) <= .5 and delta.max() <= 1, (delta.mean(), delta.max())
        frozen = dict(source_path=str(source), params=params, format='tiff16', color_space='srgb',
                      stochastic_seed=42, adjustments={}, geometry={}, output_processor='cpu')
        file = Path(folder) / 'owned.tif'
        good(fast, 'export_frame', dict(frozen, session=sessions[1], path=str(file)))
        saved=np.frombuffer(tiff_pixels(file),dtype='<u2').reshape(-1,3)
        _,proof=good(fast,'render_proof',dict(frozen,session=sessions[1],proof_long_edge=320,display='srgb'))
        expected=((saved.astype(np.uint32)*255+32767)//65535).astype(np.uint8)
        assert expected.tobytes()==np.frombuffer(proof,dtype=np.uint8).reshape(-1,4)[:,:3].copy().tobytes(),'file proof differs from TIFF'
        view_file_codes=int(np.abs(saved.astype(np.int32)-np.frombuffer(views[1],dtype='<u2').reshape(-1,4)[:,:3].astype(np.int32)).max())
        assert view_file_codes<=2,('view/file codes',view_file_codes)
        changed=[]
        for host,session in zip((exact,fast),sessions):
            good(host,'set_params',dict(session=session,delta=dict(print_exposure=2)))
            _,pixels=good(host,'render_view',dict(session=session,tier='full',display='srgb',format='rgba16',stochastic_seed=42))
            changed.append(pixels)
        changed_delta=colour.delta_E(lab(changed[0]),lab(changed[1]),method='CIE 2000')
        assert changed_delta.max()<=1,'print exposure reused an incompatible density table'
        # Enlarger blur is before paper development. The optional route must
        # preserve that whole exact stage, rather than blurring the final RGB.
        fallback = []
        for host, session in zip((exact, fast), sessions):
            good(host, 'set_params', dict(session=session, delta=dict(enlarger_lens_blur=2)))
            _, pixels = good(host, 'render_view', dict(session=session, tier='full', display='srgb', format='rgba16', stochastic_seed=42))
            fallback.append(pixels)
        assert fallback[0] == fallback[1], 'enlarger blur did not use exact fallback'
        bordered=[]
        for host,session in zip((exact,fast),sessions):
            good(host,'set_params',dict(session=session,delta=dict(enlarger_lens_blur=0,overscan_active=True,
                 overscan_follow_crop=True,overscan_format='135',overscan_frame_seed=1234,overscan_camera_seed=17)))
            _,pixels=good(host,'render_view',dict(session=session,tier='full',display='srgb',format='rgba16',stochastic_seed=42))
            bordered.append(pixels)
        assert bordered[0]==bordered[1],'physical film edge did not use exact fallback'
        print(json.dumps(dict(passed=True, de00_mean=float(delta.mean()), de00_p99=float(np.percentile(delta, 99)),
                              de00_max=float(delta.max()), file_matches_proof=True,view_file_max_codes=view_file_codes,
                              exposure_cache_invalidated=True,enlarger_blur_exact=True,overscan_exact=True)), flush=True)
finally:
    for host in (exact, fast):
        if host.p.poll() is None:
            good(host, 'shutdown')
            host.p.wait(timeout=20)
