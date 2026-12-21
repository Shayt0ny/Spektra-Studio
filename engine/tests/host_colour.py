"""Destination chroma policy across source/view/legacy/file/proof; owned ramps.

Standard library only. No camera decode or film appearance is the oracle for
neutral and moderate-chroma source pixels. Physical defaults have a separate
assertion in gpu_vulkan_view.cpp.
"""
import argparse
import colorsys
import os
from pathlib import Path
import struct
import tempfile
import zlib

from host_smoke import Host
from host_proof import good, tiff_pixels


def ramp(path):
    width, height = 257, 9
    pixels = bytearray()
    for y in range(height):
        for x in range(width):
            t = x / (width - 1)
            if y == 0:
                rgb = (round(255*t),)*3
            elif y == 1:
                v = 48 + round(160*t)
                rgb = (v+12, v, v-12)
            else:
                rgb = tuple(round(255*c) for c in colorsys.hsv_to_rgb((y-2)/7, t, .8))
            pixels.extend(rgb)
    rows = b''.join(b'\0' + pixels[y*width*3:(y+1)*width*3] for y in range(height))
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind+data) & 0xffffffff)
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                     + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b''))
    return width, height, bytes(pixels)


def rgb(rgba, sixteen=False):
    if sixteen:
        return tuple(v for i, (v,) in enumerate(struct.iter_unpack('<H', rgba)) if i % 4 != 3)
    return bytes(v for i, v in enumerate(rgba) if i % 4 != 3)


def diff(a, b):
    assert len(a) == len(b)
    values = [abs(x-y) for x, y in zip(a, b)]
    return max(values), sum(values)/len(values)


def exercise(host, folder, cpu):
    hello, _ = good(host, 'hello')
    if cpu:
        assert hello['backend']['api'] == 'cpu'
    source = folder / 'neutral-moderate-saturated.png'
    width, height, wanted = ramp(source)
    params = dict(auto_exposure=False, grain_active=False, glare_active=False, halation_active=False,
                  scanner_unsharp_amount=0)
    opened, _ = good(host, 'open', dict(path=str(source), params=params))
    sid = opened['session']
    base = dict(session=sid, tier='full', generation=1, long_edge=0, adjustments={}, geometry={})
    outputs = {}
    for display in ('srgb', 'display-p3'):
        for sixteen in (False, True):
            fmt = 'rgba16' if sixteen else 'rgba8'
            shown, image = good(host, 'render_view', dict(base, no_film=True, display=display, format=fmt))
            assert (shown['image']['width'], shown['image']['height']) == (width, height)
            _, decoded = good(host, 'render_source', dict(session=sid, display=display, long_edge=0, format=fmt))
            maximum, mean = diff(rgb(image, sixteen), rgb(decoded, sixteen))
            assert maximum <= (8 if sixteen else 2), ('source/view destination policies disagree', display, fmt, maximum, mean)
            outputs[display, sixteen] = image
    srgb = rgb(outputs['srgb', False])
    neutral, moderate = srgb[:width*3], srgb[width*3:width*6]
    assert diff(neutral, wanted[:width*3])[0] <= 2, 'output added a lightness shoulder'
    assert diff(moderate, wanted[width*3:width*6])[0] <= 2, 'moderate source chroma was compressed'
    assert diff(srgb[width*6:], wanted[width*6:])[0] >= 2, 'saturated ramp did not exercise destination roll-off'

    # File-size proof and actual file codes share exactly one mapping. Display
    # conversion of the quantised proof adds no second destination knee.
    for space in ('sRGB', 'display-p3', 'prophoto', 'adobe-rgb', 'rec2020'):
        display = 'display-p3' if space == 'display-p3' else 'srgb'
        for sixteen in (False, True):
            fmt = 'tiff16' if sixteen else 'tiff8'
            path = folder / f'{space}-{fmt}.tif'
            request = dict(base, source_path=str(source), params=params, no_film=True,
                           color_space=space, format=fmt, display=display)
            written, _ = good(host, 'export_frame', dict(request, path=str(path)))
            if cpu:
                assert written['output_processor'] == 'cpu', written
            raw = tiff_pixels(path)
            codes = tuple(v for (v,) in struct.iter_unpack('<H', raw)) if sixteen else raw
            proof, image = good(host, 'render_proof', dict(request, proof_long_edge=4096))
            assert proof['stats']['pixels'] == width*height
            assert proof['image']['width'] == width and proof['image']['height'] == height
            if space in ('sRGB', 'display-p3'):
                maximum, mean = diff(codes, rgb(outputs[display, sixteen], sixteen))
                assert maximum <= (8 if sixteen else 1), ('view/file disagree', space, fmt, maximum, mean)
                file8 = bytes((v*255+32767)//65535 for v in codes) if sixteen else codes
                assert rgb(image) == file8, ('proof remapped file chroma', space, fmt)
            small, _ = good(host, 'render_proof', dict(request, proof_long_edge=31))
            assert small['stats'] == proof['stats'], 'gamut statistics used proof dimensions'

    # No-display legacy RGBA16 exposes physical codes without new mapping.
    # Its converted output shares the product policy with the native view.
    _, physical = good(host, 'render', dict(session=sid, tier='full', format='rgba16'))
    _, working = good(host, 'render', dict(session=sid, tier='full', display='prophoto', format='rgba16'))
    assert physical == working, 'unmapped physical RGBA16 contract changed'
    for display in ('srgb', 'display-p3'):
        _, legacy = good(host, 'render', dict(session=sid, tier='full', format='rgba16', display=display))
        _, native = good(host, 'render_view', dict(base, format='rgba16', display=display))
        maximum, mean = diff(rgb(legacy, True), rgb(native, True))
        assert maximum <= 8 and mean < .25, ('legacy/native destination policy disagrees', display, maximum, mean)

    # write_image receives finished codes, including same-space ProPhoto.
    # It remains a writer rather than applying the product knee again.
    for space, pixels in (('sRGB', outputs['srgb', True]), ('prophoto', physical)):
        path = folder / f'finished-{space}.tif'
        header, _ = host.call('write_image', dict(path=str(path), width=width, height=height, format='tiff16', color_space=space), pixels)
        assert header.get('ok'), header
        assert tuple(v for (v,) in struct.iter_unpack('<H', tiff_pixels(path))) == rgb(pixels, True)
    good(host, 'close', dict(session=sid))
    print('PASS output policy: neutral/moderate/saturated ramps, source/view, five-space 8/16-bit file/proof, legacy physical/converted pixels and finished-code writer; '
          + ('CPU FP64' if cpu else 'GPU'), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True)
    parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    args = parser.parse_args()
    if args.cpu:
        os.environ['SPEKTRAFILM_GPU_OUTPUT'] = '0'
    host = Host([args.host, '--resources', args.resources] + (['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-output-policy-') as directory:
            exercise(host, Path(directory), args.cpu)
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown')
            host.p.wait(timeout=20)


if __name__ == '__main__':
    main()
