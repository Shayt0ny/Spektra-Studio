"""Paper chemistry in actual files/proofs and shared half-frame printing."""
import argparse
import json
import os
from pathlib import Path
import tempfile
from host_smoke import Host, write_png
from host_proof import good, tiff_pixels

SPACES = ('sRGB', 'display-p3', 'prophoto', 'adobe-rgb', 'rec2020')

def exercise(host, root):
    source = root/'source.png'
    write_png(str(source), 96, 64)
    neutral = dict(auto_exposure=False, grain_active=False, halation_active=False,
                   glare_active=False, scanner_unsharp_amount=0)
    opened, _ = good(host, 'open', dict(path=str(source), params=neutral))
    sid = opened['session']
    view = dict(session=sid, tier='full', display='srgb', generation=1)
    _, original = good(host, 'render_view', view)
    _, original_source = good(host, 'render_source', dict(session=sid, display='srgb'))
    changed = dict(neutral, print_contrast=1.3, developer_exhaustion=.65)
    good(host, 'set_params', dict(session=sid, delta=changed))
    first, chemical = good(host, 'render_view', view)
    assert chemical != original and not first['print_cached']
    again, pixels = good(host, 'render_view', view)
    assert again['print_cached'] and pixels == chemical
    _, unchanged = good(host, 'render_source', dict(session=sid, display='srgb'))
    assert unchanged == original_source, 'paper chemistry changed decoded source'
    for space, sixteen in ((space, depth) for space in SPACES for depth in (False, True)):
        request = dict(view, source_path=str(source), params=changed, format='tiff16' if sixteen else 'tiff8',
                       color_space=space, geometry={'quarterTurns':1}, adjustments={'exposure':.2}, proof_long_edge=256)
        target = root/f'chemical-{space}-{sixteen}.tif'
        good(host, 'export_frame', dict(request, path=str(target)))
        proof, rgba = good(host, 'render_proof', request)
        codes = tiff_pixels(target)
        if sixteen:
            import struct
            codes = bytes((v*255+32767)//65535 for (v,) in struct.iter_unpack('<H', codes))
        if space == 'sRGB':
            assert codes == bytes(v for i,v in enumerate(rgba) if i%4!=3), 'paper file/proof differ'
        private = dict(request, path=str(root/f'private-{space}-{sixteen}.tif'))
        del private['session']
        good(host, 'export_frame', private)
        assert tiff_pixels(target) == tiff_pixels(Path(private['path'])), 'private paper recipe was lost'
        private_proof, private_rgba = good(host, 'render_proof', private)
        assert private_rgba == rgba and private_proof['stats'] == proof['stats'], 'private paper proof lost chemistry'
    _, after = good(host, 'render_view', view)
    assert after == chemical, 'private export changed editor print'
    no_film = dict(view, no_film=True)
    _, bypass = good(host, 'render_view', no_film)
    good(host, 'set_params', dict(session=sid, delta=dict(print_contrast=.7, developer_exhaustion=.9)))
    _, bypass_after = good(host, 'render_view', no_film)
    assert bypass == bypass_after, 'paper chemistry affected source bypass'
    good(host, 'close', dict(session=sid))

    # These are whole-film settings. A per-hole enlarger trim must retain the
    # common chemistry, and cold exports must reproduce the shared snapshot.
    def hole(path):
        return dict(path=str(path), decode={}, geometry={}, placement={}, autoExposure=False)
    pair = dict(schemaVersion=1, folder=str(root), spacingMM=1, turned=False,
                left=hole(source), right=hole(source), printEffects=True)
    pair['right']['print'] = dict(brightnessStops=.4,yFilterShift=.15,mFilterShift=-.1,preflashExposure=.01)
    pair_path=root/'chemistry.spektrapair'
    pair_path.write_text(json.dumps(pair))
    params=dict(neutral,overscan_active=False,overscan_pair=True,overscan_format='135_half',film_format_mm=37)
    opened, _ = good(host, 'open_pair', dict(path=str(pair_path), pair=pair, params=params))
    sid=opened['session']; view=dict(session=sid,tier='full',display='srgb',generation=2)
    header, plain=good(host,'render_view',view)
    chemical_params=dict(params,print_contrast=1.25,developer_exhaustion=.6)
    good(host,'set_params',dict(session=sid,delta=chemical_params))
    header, output=good(host,'render_view',view)
    w,h=header['image']['width'],header['image']['height']
    for start,stop in ((0,w//3),(2*w//3,w)):
        assert any(output[(y*w+x)*4+c]!=plain[(y*w+x)*4+c] for y in range(h) for x in range(start,stop) for c in range(3)), 'shared chemistry omitted one pair hole'
    for space in SPACES:
        target=root/f'pair-{space}.tif'
        request=dict(view,source_path=str(pair_path),pair=pair,params=chemical_params,format='tiff8',color_space=space,path=str(target),proof_long_edge=256)
        good(host,'export_frame',request)
        proof_header,proof=good(host,'render_proof',request)
        if space == 'sRGB':
            assert tiff_pixels(target)==bytes(v for i,v in enumerate(proof) if i%4!=3)
        private=dict(request,path=str(root/f'pair-private-{space}.tif'));del private['session']
        good(host,'export_frame',private)
        assert tiff_pixels(Path(private['path']))==tiff_pixels(target)
        private_header,private_pixels=good(host,'render_proof',private)
        assert private_pixels==proof and private_header['stats']==proof_header['stats'], 'private pair proof lost shared chemistry'
    good(host,'set_params',dict(session=sid,delta=dict(print_contrast=1,developer_exhaustion=0)))
    _,restored=good(host,'render_view',view)
    assert restored==plain, 'pair chemistry reset failed exact recovery'
    good(host,'close',dict(session=sid))
    print('paper chemistry host: cached print, source/no-film isolation, five-space 8/16-bit files/proofs, private recipes and shared pair/per-hole trims passed',flush=True)


def main():
    parser=argparse.ArgumentParser();parser.add_argument('--host',required=True);parser.add_argument('--resources',required=True);parser.add_argument('--cpu',action='store_true');a=parser.parse_args()
    if a.cpu:os.environ['SPEKTRAFILM_GPU_OUTPUT']='0'
    host=Host([a.host,'--resources',a.resources]+(['--cpu'] if a.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-paper-chemistry-') as root:exercise(host,Path(root))
    finally:
        if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
if __name__=='__main__':main()
