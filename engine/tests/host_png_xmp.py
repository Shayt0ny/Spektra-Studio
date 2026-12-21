"""PNG shooting metadata fallback: owned XMP/Exif fixtures through probe/open.

Uses Windows' installed property handler, not an XML imitation in the host.
The RGB samples stay identical for every metadata variant. Standard library only.
"""
import argparse
import datetime
from pathlib import Path
import struct
import tempfile
import zlib

from host_smoke import Host
from host_proof import good

KEY = b'XML:com.adobe.xmp\0'
DATE = '2026-11-03T04:05:06+08:00'
XMP = f'''<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/"
 xmlns:tiff="http://ns.adobe.com/tiff/1.0/"
 tiff:Make="Spektra Synthetic" tiff:Model="XMP Camera"
 exif:DateTimeOriginal="{DATE}" exif:ExposureTime="1/125" exif:FNumber="56/10"
 exif:FocalLength="50/1" exif:FocalLengthIn35mmFilm="75"
 exif:ExposureProgram="3" exif:ExposureBiasValue="-2/3">
<exif:ISOSpeedRatings><rdf:Seq><rdf:li>400</rdf:li></rdf:Seq></exif:ISOSpeedRatings>
</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>'''.encode('utf-8')


def chunk(kind, data):
    return struct.pack('>I', len(data))+kind+data+struct.pack('>I', zlib.crc32(kind+data)&0xffffffff)


def png(path, metadata=()):
    width, height = 32, 24
    pixels = b''.join(b'\0'+bytes(v for x in range(width) for v in (32+x*3, 48+y*4, 64+(x+y))) for y in range(height))
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0))
                     +chunk(b'IDAT', zlib.compress(pixels))+b''.join(chunk(k, v) for k, v in metadata)+chunk(b'IEND', b''))


def exif(tags):
    """Small independent TIFF IFD0 + Exif IFD; no external imaging library."""
    items = []
    for tag, value in sorted(tags.items()):
        if isinstance(value, str):
            data = value.encode('ascii')+b'\0'; kind, count = 2, len(data)
        elif isinstance(value, tuple):
            signed = value[0] < 0 or tag == 0x9204
            kind, count = (10 if signed else 5), 1
            data = struct.pack('<ii' if signed else '<II', *value)
        else:
            kind, count, data = 3, 1, struct.pack('<H', value)
        items.append((tag, kind, count, data))
    # IFD0's only tag points at the Exif IFD.
    at = 26
    offset = at+2+12*len(items)+4
    entries, extra = [], bytearray()
    for tag, kind, count, data in items:
        if len(data) <= 4:
            value = data.ljust(4, b'\0')
        else:
            value = struct.pack('<I', offset+len(extra)); extra.extend(data)
            if len(extra)&1: extra.append(0)
        entries.append(struct.pack('<HHI', tag, kind, count)+value)
    return (b'II*\0'+struct.pack('<I', 8)+struct.pack('<HHHII', 1, 0x8769, 4, 1, at)+b'\0'*4
            +struct.pack('<H', len(items))+b''.join(entries)+b'\0'*4+extra)


def exercise(host, folder):
    xmp_values = dict(datetime_original=datetime.datetime.fromisoformat(DATE).astimezone().replace(tzinfo=None).isoformat(),
                      iso=400, shutter_s=1/125, aperture=5.6, focal_mm=50,
                      exposure_program=3, exposure_bias_ev=-2/3, focal_35mm=75)
    exif_tags = {0x829a: (1, 60), 0x829d: (4, 1), 0x8827: 800, 0x9003: '2025:02:03 04:05:06',
                 0x920a: (35, 1), 0x8822: 1, 0x9204: (0, 1), 0xa405: 52}
    exif_values = dict(datetime_original='2025-02-03T04:05:06', iso=800, shutter_s=1/60, aperture=4,
                       focal_mm=35, exposure_program=1, exposure_bias_ev=0, focal_35mm=52)
    packet = KEY+b'\0\0\0\0'+XMP
    cases = [
        ('plain', [], {}),
        ('exif-only', [(b'eXIf', exif(exif_tags))], exif_values),
        ('xmp-only', [(b'iTXt', packet)], xmp_values),
        ('mixed-conflict', [(b'iTXt', packet), (b'eXIf', exif(exif_tags))], exif_values),
        ('mixed-missing', [(b'eXIf', exif({0x8827: 800})), (b'iTXt', packet)], {**xmp_values, 'iso': 800}),
        ('legacy-text', [(b'tEXt', KEY+XMP)], xmp_values),
        ('unrelated-compressed', [(b'iTXt', b'Description\0\1\0\0\0'+zlib.compress(XMP))], {}),
        ('compressed-xmp', [(b'iTXt', KEY+b'\1\0\0\0'+zlib.compress(XMP))], {}),
        ('malformed-itxt', [(b'iTXt', KEY+b'\0\0missing-fields')], {}),
        ('wrong-keyword', [(b'iTXt', b'XML:com.adobe.xmp-other\0\0\0\0\0'+XMP)], {}),
        ('oversized', [(b'iTXt', packet+b' '*(1024*1024))], {}),
        ('摄影元数据_é_日本語', [(b'iTXt', packet)], xmp_values),
    ]
    source_pixels = None
    for name, parts, expected in cases:
        path = folder/(name+'.png'); png(path, parts)
        probed, _ = good(host, 'probe', dict(path=str(path)))
        opened, _ = good(host, 'open', dict(path=str(path), params=dict(auto_exposure=False, grain_active=False, glare_active=False)))
        try:
            for where, result in [('probe', probed), ('open', opened)]:
                actual = result.get('metadata', {})
                for key in xmp_values:
                    if key not in expected:
                        assert key not in actual, (name, where, 'invented metadata', key, actual)
                    elif isinstance(expected[key], str):
                        if name == 'legacy-text' and key not in actual: continue
                        assert actual.get(key) == expected[key], (name, where, key, actual.get(key), expected[key])
                    else:
                        if name == 'legacy-text' and key not in actual: continue
                        assert key in actual and abs(actual[key]-expected[key]) < 1e-6, (name, where, key, actual.get(key), expected[key])
            _, pixels = good(host, 'render_source', dict(session=opened['session'], display='srgb', format='rgba16', long_edge=0))
            if source_pixels is None: source_pixels = pixels
            assert pixels == source_pixels, (name, 'metadata changed decoded RGB')
        finally:
            good(host, 'close', dict(session=opened['session']))
        print('PASS PNG metadata:', name, '(legacy fields depend on the installed Windows handler)' if name == 'legacy-text' else '', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True); parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    parser.add_argument('--fixtures', type=Path)
    args = parser.parse_args()
    host = Host([args.host, '--resources', args.resources]+(['--cpu'] if args.cpu else []))
    try:
        if args.fixtures:
            args.fixtures.mkdir(parents=True, exist_ok=True); exercise(host, args.fixtures)
        else:
            with tempfile.TemporaryDirectory(prefix='spk-png-xmp-') as temporary: exercise(host, Path(temporary))
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown'); host.p.wait(timeout=20)
