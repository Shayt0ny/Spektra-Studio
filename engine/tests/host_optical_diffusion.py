"""Native optical filter contract; owned chart, disabled identity and stage isolation.

--record stores the old host's default pixel hashes before implementation.
No private images or source/sidecar writes. Standard library only.
"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import tempfile
import zlib
from host_smoke import Host
from host_proof import good, tiff_pixels

parser=argparse.ArgumentParser()
parser.add_argument('--host',required=True)
parser.add_argument('--resources',required=True)
parser.add_argument('--baseline',type=Path)
parser.add_argument('--record',action='store_true')
parser.add_argument('--cpu',action='store_true')
args=parser.parse_args()
host=Host([args.host,'--resources',args.resources]+(['--cpu'] if args.cpu else []))

def png(path,constant=False):
    def chunk(kind,data):return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    w,h=240,160
    rows=[]
    for y in range(h):
        row=bytearray()
        for x in range(w):
            if constant:rgb=(90,90,90)
            elif (x-w//2)**2+(y-h//2)**2<12:rgb=(255,245,225)
            else:rgb=(24+(x//6%2)*12,28+(y//6%2)*12,34)
            row.extend(rgb)
        rows.append(b'\0'+row)
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b''))

try:
    hello,_=good(host,'hello')
    assert hello['backend']['api']==('cpu' if args.cpu else 'vulkan'),'test did not reach requested backend'
    with tempfile.TemporaryDirectory(prefix='spk-optical-') as folder:
        root=Path(folder);source=root/'chart.png';png(source)
        params=dict(auto_exposure=False,grain_active=False,glare_active=False,halation_active=False,
                    dir_couplers_active=False,scanner_unsharp_amount=0)
        opened,_=good(host,'open',dict(path=str(source),params=params));sid=opened['session']
        view=dict(session=sid,tier='full',format='rgba16',display='srgb')
        _,base=good(host,'render_view',view)
        _,source_before=good(host,'render_view',dict(view,no_film=True))
        initial=hashlib.sha256(base).hexdigest()
        if args.record:
            assert args.baseline
            args.baseline.write_text(json.dumps(dict(default_sha256=initial)))
            print('RECORDED previous native default',initial,flush=True)
        else:
            if args.baseline:assert json.loads(args.baseline.read_text())['default_sha256']==initial,'disabled default changed'
            schema,_=good(host,'params_schema')
            text=json.dumps(schema);assert 'diffusion_active' in text and 'diffusion_strength' in text,'missing optical diffusion wire'
            good(host,'set_params',dict(session=sid,delta=dict(diffusion_active=True,diffusion_strength=0)))
            _,zero=good(host,'render_view',view);assert zero==base,'zero strength must be byte-exact identity'
            good(host,'set_params',dict(session=sid,delta=dict(diffusion_strength=.75)))
            _,diffused=good(host,'render_view',view);assert diffused!=base,'enabled filter did not affect pixels'
            _,source_after=good(host,'render_view',dict(view,no_film=True));assert source_after==source_before,'filter polluted RAW/no-film source'
            good(host,'set_params',dict(session=sid,delta=dict(striped=True,strip_rows=19)))
            _,striped=good(host,'render_view',view);assert striped==diffused,'strip plan changed optical scattering'
            good(host,'set_params',dict(session=sid,delta=dict(striped=False)))
            _,proof=good(host,'render_proof',dict(session=sid,source_path=str(source),format='tiff16',color_space='srgb',display='srgb',proof_long_edge=240))
            saved=root/'diffused.tif';good(host,'export_frame',dict(session=sid,source_path=str(source),format='tiff16',color_space='srgb',path=str(saved)))
            pixels=tiff_pixels(saved)
            codes=bytes((value*255+32767)//65535 for (value,) in struct.iter_unpack('<H',pixels))
            assert codes==bytes(value for i,value in enumerate(proof) if i%4!=3),'proof differs from saved file'
            good(host,'set_params',dict(session=sid,delta=dict(diffusion_active=False)))
            _,restored=good(host,'render_view',view);assert restored==base,'disabled filter did not restore exact original'
            for strength in (-.1,1.1,'1'):
                reply,payload=host.call('set_params',dict(session=sid,delta=dict(diffusion_strength=strength)))
                assert not reply.get('ok') and not payload,'invalid strength accepted'
            flat=root/'flat.png';png(flat,True)
            flat_session,_=good(host,'open',dict(path=str(flat),params=params))
            flat_view=dict(view,session=flat_session['session'])
            _,flat_base=good(host,'render_view',flat_view)
            good(host,'set_params',dict(session=flat_session['session'],delta=dict(diffusion_active=True,diffusion_strength=1)))
            _,flat_filter=good(host,'render_view',flat_view)
            a=[v for (v,) in struct.iter_unpack('<H',flat_base)]
            b=[v for (v,) in struct.iter_unpack('<H',flat_filter)]
            assert max(abs(x-y) for x,y in zip(a,b))<=2,'uniform field is not preserved'
            print('PASS optical filter: disabled/zero identity, real effect, RAW isolation, strips, proof/file, DC conservation',flush=True)
finally:
    if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
