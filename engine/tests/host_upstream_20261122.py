"""Owned chart through the real host: new physical effects and material loading."""
import argparse
import base64
import json
import os
from pathlib import Path
import struct
import tempfile
from host_smoke import Host, write_png, write_tiff16
from statistics import mean, pstdev
from host_proof import good, tiff_pixels


def minilab_shadows(host, folder):
    # Relative to 18% linear grey. Sample interiors, never patch boundaries.
    levels = [i / 4 for i in range(-28, 1)]
    colours = [(1, 1, 1), (1.5, 1, .66), (.6, 1.2, .5), (1.2, .2, .1), (.2, 1, .16),
               (.1, .2, 1.2), (1.2, 1.1, .28), (.24, 1., 1.1), (1.2, .8, 1.1), (.6, .75, 1.1)]
    size = 32
    width = size * len(levels)
    path = folder / "print-steps.tif"
    chart = b"".join(b"".join(struct.pack("<3H", *(round(65535 * .18 * 2**ev * c) for c in rgb)) * size
                               for ev in levels) * size for rgb in colours)
    write_tiff16(path, width, size * len(colours), chart)
    params = dict(film_stock="kodak_portra_400", print_stock="kodak_portra_endura",
                  auto_exposure=False, grain_active=False, glare_active=False, halation_active=False)
    opened, _ = good(host, "open", dict(path=str(path), params=params))
    sid = opened["session"]

    def steps(active, grain=False):
        good(host, "set_params", dict(session=sid, delta=dict(minilab_active=active, grain_active=grain)))
        _, raw = good(host, "render_view", dict(session=sid, generation=1, tier="full",
                                               format="rgba16", display="srgb", adjustments={}, geometry={}))
        def patch(row, col):
            return [sum(struct.unpack_from("<3H", raw, 8 * (y * width + x))) / (3 * 257)
                    for y in range(row * size + 8, row * size + 24)
                    for x in range(col * size + 8, col * size + 24)]
        return [[patch(row, col) for col in range(len(levels))] for row in range(len(colours))]

    optical, table = steps(False), steps(True)
    for row, ramp in enumerate(table):
        values = list(map(mean, ramp))
        for i, (a, b) in enumerate(zip(values, values[1:])):
            assert b >= a - .05, ("shadow inversion", row, levels[i], a, b)
    for i, ev in enumerate(levels):
        if ev <= -5:
            assert abs(mean(optical[0][i]) - mean(table[0][i])) < .1
    assert abs(mean(optical[1][-1]) - mean(table[1][-1])) > .05, "table bypassed in mid-tones"
    # Print constants must be refreshed on every new run, including
    # returning to neutral after a live exposure or filter adjustment.
    good(host, "set_params", dict(session=sid, delta=dict(print_exposure=1.3, y_filter_shift=.1)))
    shifted = steps(True)
    assert shifted != table, "minilab ignored live exposure"
    good(host, "set_params", dict(session=sid, delta=dict(print_exposure=1, y_filter_shift=0)))
    assert steps(True) == table, "stale minilab constants after resetting exposure"
    noisy = steps(True, True)
    noise = max(pstdev(patch) for patch in noisy[0][:5])
    assert noise < .5, ("excessive black grain", noise)
    assert steps(False) == optical, "optical print changed after switching modes"
    good(host, "close", {"session": sid})
    print("PASS ten shadow ramps, optical floor, mid-tones and black grain", noise, flush=True)


def exercise(host, folder, stocks):
    source = folder/'upstream-chart.png'
    write_png(source, 96, 64)
    hello, _ = good(host, 'hello')
    print('Backend:', hello['backend'], flush=True)
    minilab_shadows(host, folder)
    base = dict(film_stock='kodak_portra_400', print_stock='kodak_portra_endura',
                auto_exposure=False, grain_active=False, glare_active=False, halation_active=False,
                scanner_white_correction=False, scanner_black_correction=False, scanner_unsharp_amount=0)
    opened, _ = good(host, 'open', dict(path=str(source), params=base))
    sid = opened['session']
    request = dict(session=sid, tier='full', generation=1, format='rgba16', display='srgb', adjustments={}, geometry={})
    def render(delta=None):
        if delta is not None:
            good(host, 'set_params', dict(session=sid, delta=delta))
        info, pixels = good(host, 'render_view', request)
        assert len(pixels) == info['image']['width']*info['image']['height']*8
        values = struct.unpack('<'+'H'*(len(pixels)//2), pixels)
        rgb = [v for i, v in enumerate(values) if i % 4 != 3]
        assert max(rgb) > min(rgb), 'chart became a flat output'
        return pixels
    baseline = render()
    for on, off in [
        (dict(negative_hue_active=True), dict(negative_hue_active=False)),
        (dict(minilab_active=True), dict(minilab_active=False)),
        (dict(diffusion_filter_active=True, diffusion_filter_family='black_pro_mist', diffusion_filter_strength=.7), dict(diffusion_filter_active=False)),
        (dict(lens_aberrations_active=True, lens_field_curvature_um=60, lens_lateral_ca_r=2), dict(lens_aberrations_active=False)),
        (dict(leak_kind='band', leak_amount=1, leak_rate=1, leak_seed=1234), dict(leak_kind='off')),
        (dict(leak_edge=1, leak_seed=1234), dict(leak_edge=0)),
    ]:
        changed = render(on)
        assert changed != baseline, f'control had no pixel effect: {on}'
        assert render() == changed, f'fixed recipe did not reproduce: {on}'
        assert render(off) == baseline, f'disabling did not restore the optical baseline: {off}'
        print('PASS', next(iter(on)), flush=True)
    mask = dict(id='scene-1', name='', kind='radial', enabled=True, amount=1, inverted=False, feather=.5,
                start=dict(x=.5, y=.5), end=dict(x=.95, y=.95), radius=.06, strokes=[],
                adjustments=dict(exposure=1, contrast=0, brightness=0, saturation=0, temperature=0, tint=0, highlights=0, shadows=0))
    changed = render(dict(scene_layers=json.dumps([mask], separators=(',', ':'))))
    assert changed != baseline
    assert render() == changed
    assert render(dict(scene_layers='')) == baseline
    print('PASS source-coordinate scene mask and stable cache', flush=True)
    samples = 64
    curve = ','.join(str((i/(samples-1))**.8 if row == 0 else i/(samples-1)) for row in range(5) for i in range(samples))
    assert render(dict(scene_curve=curve)) != baseline
    assert render(dict(scene_curve='')) == baseline
    print('PASS pre-film scene curve', flush=True)
    for fmt in ('8_super', '16_super', '35_4perf', '65_5perf', '65_15perf'):
        render(dict(overscan_active=True, overscan_follow_crop=True, overscan_format=fmt))
        print('PASS cine edge', fmt, flush=True)
    render(dict(overscan_active=False, overscan_format='135'))
    mark = dict(id='logo', name='Owned test logo', enabled=True, x=.6, y=.6, size=.35, angle=27,
                opacity=.7, color='', asset=dict(width=2, height=2,
                rgba=base64.b64encode(bytes([255,0,0,255,0,255,0,128,0,0,255,0,255,255,255,255])).decode()))
    # Alpha zero must preserve the whole image, including encoded black values.
    transparent = dict(mark, asset=dict(width=2, height=2, rgba=base64.b64encode(bytes([255,255,255,0]*4)).decode()))
    request['adjustments'] = dict(watermarks=[transparent])
    assert render() == baseline
    request['adjustments'] = dict(watermarks=[mark], enabled=False)
    finished = render()
    assert finished != baseline and render() == finished
    request['adjustments'] = {}
    negative = render(dict(scene_watermarks=json.dumps([mark], separators=(',', ':'))))
    assert negative != baseline and negative != finished and render() == negative
    assert render(dict(scene_watermarks='')) == baseline
    print('PASS transparent PNG, rotated linear-alpha composition, finished and negative stages', flush=True)
    export = dict(session=sid, params=base, source_path=str(source), adjustments=dict(watermarks=[mark]),
                  geometry=dict(crop=dict(x=.1,y=.1,width=.8,height=.8), quarterTurns=1),
                  color_space='sRGB', display='srgb', format='tiff16', long_edge=53, proof_long_edge=128)
    proof, rgba = good(host, 'render_proof', export)
    dest=folder/'watermarked.tif'
    good(host, 'export_frame', dict(export,path=str(dest)))
    raw=tiff_pixels(dest)
    codes=bytes((v*255+32767)//65535 for (v,) in struct.iter_unpack('<H',raw))
    assert codes == bytes(v for i,v in enumerate(rgba) if i%4!=3), 'watermark proof/export diverged'
    print('PASS rotated/cropped watermark proof equals saved TIFF', flush=True)
    invalid_di=folder/'invalid-logo.cin'
    failed,data=host.call('export_cineon',dict(export,path=str(invalid_di)))
    assert not failed.get('ok') and not data and not invalid_di.exists()
    assert 'negative' in failed['error']['message'].lower(), failed
    print('PASS Cineon requires the negative-stage signature',flush=True)
    before, _ = good(host, 'get_params', dict(session=sid))
    for bad in [dict(scene_watermarks='[{}]',print_exposure=2),dict(scene_layers='[{}]',print_exposure=2)]:
        failed, data=host.call('set_params',dict(session=sid,delta=bad))
        assert not failed.get('ok') and not data
        after,_=good(host,'get_params',dict(session=sid))
        assert before==after,'invalid embedded recipe partially changed the session'
    print('PASS invalid scene / logo recipes leave the session unchanged',flush=True)
    good(host, 'close', dict(session=sid))
    if stocks:
        product = Path(__file__).resolve().parents[1]/'resources_product/profiles'
        checked = 0
        for path in sorted(product.glob('*.json')):
            profile = json.loads(path.read_text(encoding='utf-8'))
            info = profile['info']
            if info.get('stage') == 'printing' or path.stem == 'cinestill_800t':
                continue
            paper = 'ilford_multigrade_iv_rc' if info.get('channel_model') == 'bw' else 'kodak_portra_endura'
            params = dict(base, film_stock=path.stem, print_stock=paper, scan_film=info.get('type') == 'positive')
            item, _ = good(host, 'open', dict(path=str(source), params=params))
            result, pixels = good(host, 'render_view', dict(request, session=item['session']))
            assert pixels and any(pixels), path.stem
            good(host, 'close', dict(session=item['session']))
            checked += 1
        print('PASS product films:', checked, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True)
    parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    parser.add_argument('--stocks', action='store_true')
    args = parser.parse_args()
    if args.cpu:
        os.environ['SPEKTRAFILM_GPU_OUTPUT'] = '0'
    host = Host([args.host, '--resources', args.resources]+(['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-upstream-') as temp:
            exercise(host, Path(temp), args.stocks)
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown')
            host.p.wait(timeout=20)
