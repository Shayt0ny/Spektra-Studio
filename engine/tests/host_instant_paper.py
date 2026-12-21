#!/usr/bin/env python3
"""Owned fixture: instant view, proof and saved TIFF are one complete object."""
import argparse
from pathlib import Path
import tempfile
from host_smoke import Host, write_png
from host_proof import good, tiff_pixels


def exercise(host, directory):
    source = directory / 'owned.png'
    write_png(str(source), 230, 310)
    hello, _ = good(host, 'hello')
    assert 'instant_paper' in hello['view_options']
    params = dict(film_stock='research_instax_mini', print_stock='kodak_portra_endura',
                  scan_film=True, auto_exposure=False, grain_active=False, glare_active=False,
                  halation_active=False, dir_couplers_active=False, scanner_unsharp_amount=0,
                  scanner_white_correction=False, scanner_black_correction=False)
    opened, _ = good(host, 'open', dict(path=str(source), params=params))
    sid = opened['session']
    base = dict(session=sid, tier='full', display='srgb', generation=1)
    clean, original = good(host, 'render_view', dict(base, format='rgba8'))
    assert (clean['image']['width'], clean['image']['height']) == (270, 430)
    assert clean['image']['source_width'] == 270 and clean['image']['source_height'] == 430
    bare_settings=dict(enabled=False,instantOutput={'mini':dict(border=False,resolution=0,mtf=False)})
    bare,bare_pixels=good(host,'render_view',dict(base,format='rgba8',adjustments=bare_settings))
    assert (bare['image']['width'],bare['image']['height'])==(230,310), 'border switch did not return the selected image window'
    explicit=dict(enabled=False,instantOutput={'mini':dict(border=True,resolution=0,mtf=False)})
    _,same=good(host,'render_view',dict(base,format='rgba8',adjustments=explicit));assert same==original,'default output options changed existing image'
    def stroke(color, y, tip):
        return dict(color=color, tip=tip, width=1.5, points=[[8,y,.8],[44,y,1]])
    adjustments = dict(exposure=.3, instantNotes={'mini':dict(allowImage=False, strokes=[
        stroke('gold',74,'paint'), stroke('silver',78,'chisel'), stroke('black',82,'fine')])})
    painted, ink = good(host,'render_view',dict(base, format='rgba8', adjustments=adjustments))
    assert painted['print_cached'] and ink != original
    _, photo = good(host,'render_view',dict(base, format='rgba8', adjustments=adjustments, instant_paper=False))
    assert len(photo) == 230*310*4
    request = dict(session=sid, source_path=str(source), params=params, adjustments=adjustments,
                   format='tiff8', color_space='sRGB', proof_long_edge=1024, generation=7)
    proof, rgba = good(host,'render_proof',request)
    assert (proof['file_width'],proof['file_height']) == (270,430)
    assert rgba == ink, 'instant preview and proof differ'
    path=directory/'signed.tif'
    saved,_=good(host,'export_frame',dict(request,path=str(path),instant_paper=False))
    assert (saved['width'],saved['height']) == (270,430), 'export silently lost the physical paper'
    assert tiff_pixels(path) == bytes(v for i,v in enumerate(rgba) if i%4 != 3)
    _,again=good(host,'render_view',dict(base,format='rgba8'))
    assert again == original, 'authored view/export mutated film cache'
    bad=dict(exposure=.3,instantNotes={'mini':dict(strokes=[stroke('red',75,'paint')])})
    rejected,payload=host.call('render_view',dict(base,adjustments=bad))
    assert not rejected.get('ok') and not payload
    _,again=good(host,'render_view',dict(base,format='rgba8',adjustments=adjustments))
    assert again == ink, 'failed ink validation changed subsequent output'
    # Both formats carry independent framing through the exact output chain,
    # including an existing crop/turn plus authored margin handwriting.
    for film,kind in [('research_instax_mini','mini'),('research_polaroid_600_legacy','polaroid600')]:
        active=dict(params,film_stock=film);good(host,'set_params',dict(session=sid,delta=active))
        geometry=dict(crop=dict(x=.1,y=.15,width=.8,height=.7),quarterTurns=1,flipH=True)
        a=dict(enabled=False,instantFraming={kind:dict(x=.25,y=.5,zoom=2,turns=1,flipH=True)})
        b=dict(a,instantFraming={kind:dict(x=.75,y=.5,zoom=2,turns=1,flipH=True)})
        _,left=good(host,'render_view',dict(base,format='rgba8',geometry=geometry,adjustments=a))
        _,right=good(host,'render_view',dict(base,format='rgba8',geometry=geometry,adjustments=b))
        assert left != right, 'selected image region was ignored: '+kind
        request2=dict(session=sid,source_path=str(source),params=active,geometry=geometry,adjustments=b,
                      format='tiff8',color_space='sRGB',proof_long_edge=1024,generation=11)
        proof2,pixels2=good(host,'render_proof',request2);assert pixels2==right
        saved_path=directory/(kind+'-reframed.tif');good(host,'export_frame',dict(request2,path=str(saved_path)))
        assert tiff_pixels(saved_path)==bytes(v for i,v in enumerate(pixels2) if i%4!=3)
        for border in [True,False]:
            for mtf in ([False,True] if kind=='polaroid600' else [False]):
                configured=dict(b,instantOutput={kind:dict(border=border,resolution=256,mtf=mtf)})
                image,pixels=good(host,'render_view',dict(base,format='rgba8',geometry=geometry,adjustments=configured))
                req=dict(request2,adjustments=configured)
                proof3,proof_pixels=good(host,'render_proof',req)
                assert pixels==proof_pixels,(kind,border,mtf,'view/proof differ')
                assert (proof3['file_width'],proof3['file_height'])==(image['image']['width'],image['image']['height'])
                target=directory/f'{kind}-{border}-{mtf}.tif';good(host,'export_frame',dict(req,path=str(target)))
                assert tiff_pixels(target)==bytes(v for i,v in enumerate(pixels) if i%4!=3)
                assert image['print_cached'],'output finish re-rendered film'
        for invalid in [dict(resolution=1),dict(resolution=256.5),dict(resolution=5000),dict(border=0),dict(mtf=1)]+([dict(mtf=True)] if kind=='mini' else []):
            failed,_=host.call('render_view',dict(base,adjustments=dict(instantOutput={kind:invalid})))
            assert not failed.get('ok'),invalid
        for bad_frame in [dict(zoom=9),dict(x=2),dict(turns=1.5),dict(flipH=1)]:
            failed,_=host.call('render_view',dict(base,adjustments=dict(instantFraming={kind:bad_frame})))
            assert not failed.get('ok'),bad_frame
    good(host,'close',dict(session=sid))
    print('instant host: card/window dimensions, inks, optional border/resolution/MTF, exact view/proof/TIFF equality and validation passed',flush=True)


if __name__ == '__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--host',required=True);parser.add_argument('--resources',required=True)
    args=parser.parse_args();host=Host([args.host,'--resources',args.resources])
    try:
        with tempfile.TemporaryDirectory(prefix='spektra-instant-') as directory: exercise(host,Path(directory))
    finally:
        if host.p.poll() is None:
            good(host,'shutdown');host.p.wait(timeout=20)
