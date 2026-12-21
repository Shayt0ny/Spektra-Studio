"""Film placement vs meter gain: generated neutral patches through the real host.

Pair with the RightRail film-exposure test: this gate validates the native
meaning of the two fields, while that test validates which field the UI edits.
No personal fixtures or upstream Python oracle required.
"""
import argparse
import os
from pathlib import Path
import struct
import tempfile
import zlib

from host_smoke import Host
from host_proof import good


def encode(x):
    return 12.92*x if x <= .0031308 else 1.055*x**(1/2.4)-.055


def decode(x):
    return x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4


def chart(path):
    patches = [round(255*encode(.18*2**(ev/2))) for ev in range(-8, 5)]
    width, height = len(patches)*16, 16
    row = bytes(v for value in patches for _ in range(16) for v in (value,)*3)
    def chunk(kind, data):
        return struct.pack('>I', len(data))+kind+data+struct.pack('>I', zlib.crc32(kind+data)&0xffffffff)
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                     +chunk(b'IDAT', zlib.compress((b'\0'+row)*height))+chunk(b'IEND', b''))
    return width


def exercise(host, folder):
    source = folder/'neutral-film-placement.png'
    width = chart(source)
    params = dict(film_stock='kodak_portra_400', print_stock='kodak_portra_endura', auto_exposure=False,
                  grain_active=False, glare_active=False, halation_active=False, scanner_unsharp_amount=0)
    opened, _ = good(host, 'open', dict(path=str(source), params=params))
    sid = opened['session']
    request = dict(session=sid, tier='full', generation=1, format='rgba16', display='srgb', adjustments={}, geometry={})
    def render(comp, baseline):
        good(host, 'set_params', dict(session=sid, delta=dict(exposure_compensation_ev=comp, exposure_baseline_ev=baseline)))
        _, pixels = good(host, 'render_view', request)
        def luminance(patch):
            rgb = struct.unpack_from('<HHH', pixels, ((8*width)+patch*16+8)*8)
            return sum(decode(v/65535)*w for v, w in zip(rgb, (.2126, .7152, .0722)))
        return pixels, luminance(8), luminance(10)-luminance(6)
    base = render(0, 0)
    for ev in (-2, 2):
        film, meter = render(ev, 0), render(0, ev)
        print(f'{ev:+} EV: film Y={film[1]:.6f}, meter Y={meter[1]:.6f}, film contrast={film[2]:.6f}', flush=True)
        assert abs(film[1]-base[1]) < .025, 'film placement no longer keeps print mid-grey near its baseline'
        assert abs(meter[1]-base[1]) > .08, 'meter gain no longer changes the scene brightness'
        assert film[0] != base[0] and abs(film[2]-base[2]) > .002, 'film placement lost its tonal response'
    good(host, 'close', dict(session=sid))
    print('PASS film exposure: compensated film placement and pre-scene meter gain remain distinct', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True); parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    args = parser.parse_args()
    if args.cpu:
        os.environ['SPEKTRAFILM_GPU_OUTPUT'] = '0'
    host = Host([args.host, '--resources', args.resources]+(['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-film-exposure-') as tmp:
            exercise(host, Path(tmp))
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown'); host.p.wait(timeout=20)
