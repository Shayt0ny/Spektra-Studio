"""Interleaved native CPU photo check; pass a private COPY and owned output dir.

Glare is disabled only for deterministic pixel comparisons. No sidecars are
written. Timing includes the framed transport; engine stage costs are separate.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import time
from host_smoke import Host
from host_proof import good, tiff_pixels

def main():
    p=argparse.ArgumentParser()
    for name in ('before','after','resources','input','output'):p.add_argument('--'+name,type=Path,required=True)
    args=p.parse_args();args.output.mkdir(parents=True,exist_ok=True)
    os.environ['SPEKTRAFILM_GPU_OUTPUT']='0'
    digest=lambda b:hashlib.sha256(b).hexdigest()
    initial=digest(args.input.read_bytes());rows=[];arms=[]
    params=dict(film_stock='kodak_portra_400',print_stock='kodak_portra_endura',glare_active=False)
    try:
        for name,exe in (('before',args.before),('after',args.after)):
            host=Host([str(exe.resolve()),'--resources',str(args.resources.resolve()),'--cpu'])
            arms.append(dict(name=name,host=host))
            hello,_=good(host,'hello');assert hello['capabilities']['backend']['render_core']=='native-cpu-fp64'
            start=time.perf_counter();opened,_=good(host,'open',dict(path=str(args.input.resolve()),params=params))
            arms[-1].update(sid=opened['session'],open_ms=(time.perf_counter()-start)*1000)
            print(json.dumps(dict(arm=name,stage='opened',width=opened['width'],height=opened['height'],open_ms=arms[-1]['open_ms'])),flush=True)
        for phase in ('preview800','preview1920','full','cached_full','tiff16'):
            for arm in (list(reversed(arms)) if phase in ('preview1920','cached_full') else arms):
                host=arm['host'];sid=arm['sid']
                if phase.startswith('preview'):good(host,'set_params',dict(session=sid,delta=dict(preview_long_edge=int(phase[7:]))))
                print(json.dumps(dict(arm=arm['name'],stage=phase,status='running')),flush=True)
                start=time.perf_counter()
                if phase=='tiff16':
                    file=args.output/(arm['name']+'.tif')
                    result,pixels=good(host,'export_frame',dict(session=sid,source_path=str(args.input.resolve()),path=str(file.resolve()),format='tiff16',color_space='srgb',output_processor='cpu',adjustments={},geometry={}))
                    elapsed=(time.perf_counter()-start)*1000
                    assert result['processing_device']=='cpu' and result['output_processor']=='cpu'
                    image=tiff_pixels(file)
                else:
                    result,pixels=good(host,'render_view',dict(session=sid,tier='live' if phase.startswith('preview') else 'full',display='srgb',format='rgba16',generation=len(rows)))
                    elapsed=(time.perf_counter()-start)*1000;image=pixels
                row=dict(arm=arm['name'],phase=phase,total_ms=elapsed,timings=result.get('timings_ms'),hash=digest(image),bytes=len(image))
                del pixels,image
                other=next((r for r in rows if r['phase']==phase),None)
                if other:assert row['hash']==other['hash'],f'{phase}: scheduling changed image pixels'
                rows.append(row);print(json.dumps(row),flush=True)
                (args.output/'report.json').write_text(json.dumps(dict(complete=False,rows=rows),indent=2))
        assert digest(args.input.read_bytes())==initial,'test source changed'
        (args.output/'report.json').write_text(json.dumps(dict(complete=True,passed=True,glare_disabled=True,source_unchanged=True,rows=rows),indent=2))
    finally:
        for arm in arms:
            if arm['host'].p.poll() is None:
                try:good(arm['host'],'shutdown');arm['host'].p.wait(timeout=20)
                except Exception:arm['host'].p.kill()

if __name__=='__main__':main()
