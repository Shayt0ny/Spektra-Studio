"""Explicit optional fast-print RAW comparison against an owned exact TIFF."""
import argparse
import hashlib
import json
import os
import sys
from pathlib import Path
import time
import numpy as np
import colour
from host_smoke import Host
from host_proof import good,tiff_pixels

parser=argparse.ArgumentParser()
for name in ('host','resources','input','reference','output'):
    parser.add_argument('--'+name,type=Path,required=True)
args=parser.parse_args();args.output.mkdir(parents=True,exist_ok=True)
source_hash=hashlib.sha256(args.input.read_bytes()).hexdigest()
os.environ['SPEKTRAFILM_CPU_PRINT_LUT']='65';os.environ['SPEKTRAFILM_GPU_OUTPUT']='0'
host=Host([str(args.host.resolve()),'--resources',str(args.resources.resolve()),'--cpu'])
params=dict(film_stock='kodak_portra_400',print_stock='kodak_portra_endura',glare_active=False,preview_long_edge=1920)
report=dict(production_default=False,stochastic_seed=1254007329,glare_disabled=True)
try:
    hello,_=good(host,'hello');assert 'cpu_print_lut65' in hello['capabilities']['backend']['experimental_features']
    start=time.perf_counter();opened,_=good(host,'open',dict(path=str(args.input.resolve()),params=params))
    report['open_ms']=(time.perf_counter()-start)*1000
    start=time.perf_counter();view,pixels=good(host,'render_view',dict(session=opened['session'],tier='full',long_edge=2560,display='srgb',format='rgba16',stochastic_seed=1254007329))
    report.update(full_native_display_ms=(time.perf_counter()-start)*1000,timings=view.get('timings_ms'),image=view['image'])
    del pixels;print(json.dumps(report),flush=True)
    path=args.output/'fast-print.tif';start=time.perf_counter()
    good(host,'export_frame',dict(session=opened['session'],source_path=str(args.input.resolve()),params=params,
        path=str(path.resolve()),format='tiff16',color_space='srgb',stochastic_seed=1254007329,output_processor='cpu',adjustments={},geometry={}))
    report['cached_tiff_ms']=(time.perf_counter()-start)*1000
    exact=np.frombuffer(tiff_pixels(args.reference),dtype='<u2').reshape(-1,3)
    fast=np.frombuffer(tiff_pixels(path),dtype='<u2').reshape(-1,3)
    assert exact.shape==fast.shape
    largest=0;total=0
    for first in range(0,len(exact),262144):
        difference=np.abs(exact[first:first+262144].astype(np.int32)-fast[first:first+262144].astype(np.int32))
        largest=max(largest,int(difference.max()));total+=int(difference.sum())
    space=colour.RGB_COLOURSPACES['sRGB']
    def lab(array):
        rgb=array[::127].astype(np.float64)/65535
        return colour.XYZ_to_Lab(colour.cctf_decoding(rgb,function='sRGB')@space.matrix_RGB_to_XYZ.T,space.whitepoint)
    delta=colour.delta_E(lab(exact),lab(fast),method='CIE 2000')
    report.update(codes16_max=largest,codes16_mean=total/exact.size,sampled_pixels=len(delta),
        de00_mean=float(delta.mean()),de00_p99=float(np.percentile(delta,99)),de00_max=float(delta.max()))
    report['quality_passed']=report['de00_mean']<=.1 and report['de00_p99']<=.5 and report['de00_max']<=1
    report['source_unchanged']=hashlib.sha256(args.input.read_bytes()).hexdigest()==source_hash
    assert report['source_unchanged']
    (args.output/'report.json').write_text(json.dumps(report,indent=2));print(json.dumps(report),flush=True)
finally:
    if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
sys.exit(0 if report.get('quality_passed') else 1)
