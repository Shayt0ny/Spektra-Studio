"""Owned fixtures: film-plane scale, cached tiers and exact view/proof/export."""
import argparse
from pathlib import Path
import tempfile
from host_smoke import Host, write_png
from host_proof import good, tiff_pixels


def exercise(host, directory):
    path=directory/'source.png';write_png(str(path),1200,900)
    hello,_=good(host,'hello');assert 'material_detail' in hello['view_options']
    films=['research_double_x_5222','research_phoenix_200_gen1','research_ilford_ortho_plus_80','research_fujifilm_velvia_50','research_ilford_delta_3200']
    geometry=dict(crop=dict(x=.1,y=.2,width=.75,height=.7),quarterTurns=1,flipH=True)
    for stock in films:
        mono=stock not in ['research_phoenix_200_gen1','research_fujifilm_velvia_50']
        params=dict(film_stock=stock,print_stock='ilford_multigrade_iv_rc' if mono else 'kodak_portra_endura',
                    scan_film=stock=='research_fujifilm_velvia_50',auto_exposure=False,grain_active=False,glare_active=False,
                    halation_active=False,dir_couplers_active=False,scanner_unsharp_amount=0,
                    scanner_white_correction=False,scanner_black_correction=False,preview_long_edge=800)
        opened,_=good(host,'open',dict(path=str(path),params=params));sid=opened['session']
        mtf=stock in ['research_double_x_5222','research_fujifilm_velvia_50']
        a=dict(enabled=False,materialDetail={stock:dict(resolution=600,mtf=mtf)})
        request=dict(session=sid,display='srgb',generation=1,format='rgba8',adjustments=a,geometry=geometry)
        _,live=good(host,'render_view',dict(request,tier='live'))
        shape,full=good(host,'render_view',dict(request,tier='full'))
        cached,again=good(host,'render_view',dict(request,tier='live'))
        assert again==live and cached['print_cached'],stock+' cached live used previous full-tier physical pitch'
        proof_request=dict(session=sid,source_path=str(path),params=params,geometry=geometry,adjustments=a,
                           format='tiff8',color_space='sRGB',proof_long_edge=2048,generation=11)
        proof,pixels=good(host,'render_proof',proof_request)
        assert pixels==full,stock+' view/proof mismatch'
        assert (proof['file_width'],proof['file_height'])==(shape['image']['width'],shape['image']['height'])
        target=directory/(stock+'.tif');good(host,'export_frame',dict(proof_request,path=str(target)))
        expected=bytes(v for i,v in enumerate(full) if i%4!=3);actual=tiff_pixels(target)
        assert actual==expected,(stock,'TIFF differs',len(actual),len(expected),sum(a!=b for a,b in zip(actual,expected)),max(abs(a-b) for a,b in zip(actual,expected)))
        _,original=good(host,'render_view',dict(request,tier='full',adjustments=dict(enabled=False)))
        assert full!=original,stock+' requested detail limit did not affect the image'
        _,explicit=good(host,'render_view',dict(request,tier='full',adjustments=dict(enabled=False,materialDetail={stock:dict(resolution=0,mtf=False)})))
        assert original==explicit,stock+' identity settings changed old appearance'
        for bad in [dict(resolution=1),dict(resolution=256.5),dict(resolution=9000),dict(mtf=1)]+([] if mtf else [dict(mtf=True)]):
            failed,_=host.call('render_view',dict(request,tier='full',adjustments=dict(materialDetail={stock:bad})))
            assert not failed.get('ok'),(stock,bad)
        good(host,'close',dict(session=sid))
    print('material detail: five studies, film-plane cached live/full/live scale, identity, validation and exact view/proof/TIFF PASS',flush=True)


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--host',required=True);p.add_argument('--resources',required=True);args=p.parse_args()
    host=Host([args.host,'--resources',args.resources])
    try:
        with tempfile.TemporaryDirectory(prefix='spektra-material-detail-') as directory:exercise(host,Path(directory))
    finally:
        if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
