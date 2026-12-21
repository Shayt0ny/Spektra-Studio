#!/usr/bin/env python3
"""Portable display-sRGB LUT: real native canvas/proof/file and CPU/GPU checks.

Own generated input only; no camera files or runtime Python dependency.
"""
import argparse
from pathlib import Path
import struct
import tempfile
from host_smoke import Host, write_png
from host_proof import good, tiff_pixels


def lut(kind='1d', amount=100):
    return dict(version=1, name='Owned blue', kind=kind, size=2, inputSpace='srgb',
                domainMin=[0, 0, 0], domainMax=[1, 1, 1], table=[0, 0, 1] * (8 if kind == '3d' else 2), amount=amount)


def exercise(host, root):
    source = root / 'owned.png'
    write_png(str(source), 48, 32)
    params = dict(auto_exposure=False, grain_active=False, glare_active=False, halation_active=False)
    opened, _ = good(host, 'open', dict(path=str(source), params=params))
    view = dict(session=opened['session'], tier='full', display='srgb', generation=1,
                no_film=True, geometry=dict(quarterTurns=1, flipH=True, crop=dict(x=.125, y=.125, width=.75, height=.75)))
    _, original = good(host, 'render_view', view)
    creative = dict(view, adjustments=dict(creativeLut=lut()))
    shown, pixels = good(host, 'render_view', creative)
    assert pixels != original, 'creative LUT was ignored by native render_view'
    assert (shown['image']['width'], shown['image']['height']) == (24, 36)
    hello, _ = good(host, 'hello')
    assert 'creative_lut' in hello['view_options']
    _, zero = good(host, 'render_view', dict(view, adjustments=dict(creativeLut=lut(amount=0))))
    assert zero == original, '0% LUT changed pixels'
    identity = lut('3d')
    identity['table'] = [float(c) for b in range(2) for g in range(2) for r in range(2) for c in (r, g, b)]
    _, same = good(host, 'render_view', dict(view, adjustments=dict(creativeLut=identity)))
    assert same == original, 'identity LUT changed pixels'
    _, off = good(host, 'render_view', dict(view, adjustments=dict(enabled=False, creativeLut=lut())))
    assert off == original, 'Post-Dev bypass retained creative LUT'
    base = dict(creative, source_path=str(source), params=params, proof_long_edge=128,
                long_edge=0, color_space='sRGB', format='tiff8')
    proof, proof_pixels = good(host, 'render_proof', base)
    assert proof_pixels == pixels, 'canvas and exact sRGB proof differ'
    path = root / 'creative.tif'
    good(host, 'export_frame', dict(base, path=str(path)))
    assert tiff_pixels(path) == bytes(v for i, v in enumerate(pixels) if i % 4 != 3), 'LUT file differs from proof'
    # Exercise the wide-gamut output too. The native direct-process regression
    # owns the independent primary oracle before the export gamut compressor.
    photo = root / 'photo.tif'
    good(host, 'export_frame', dict(base, color_space='prophoto', format='tiff16', path=str(photo)))
    values = list(struct.iter_unpack('<H', tiff_pixels(photo)))
    assert values and len(set(values)) >= 3
    for malformed in (dict(lut(), size=65), dict(lut(), table=[0, 0, 0]),
                      dict(lut(), inputSpace='log'), dict(lut(), domainMax=[0, 1, 1])):
        response, payload = host.call('render_view', dict(view, adjustments=dict(creativeLut=malformed)))
        assert not response.get('ok') and not payload, 'invalid table silently accepted'
    _, restored = good(host, 'render_view', view)
    assert restored == original, 'LUT request mutated original session source'
    good(host, 'close', dict(session=opened['session']))
    return dict(pass_=True, backend=hello['capabilities']['backend'], width=proof['file_width'], height=proof['file_height'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True)
    parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    args = parser.parse_args()
    host = Host([args.host, '--resources', args.resources] + (['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-creative-lut-') as folder:
            print(exercise(host, Path(folder)), flush=True)
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown')
            host.p.wait(timeout=20)
