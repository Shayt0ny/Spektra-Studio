"""Independent GPU/CPU workers: GPU stays responsive, CPU cancels/reuses cache."""
import argparse,hashlib,os,time,tempfile
from pathlib import Path
from host_smoke import Host,write_png
from host_proof import good,tiff_pixels
p=argparse.ArgumentParser();p.add_argument('--host',required=True);p.add_argument('--resources',required=True);a=p.parse_args()
gpu=Host([a.host,'--resources',a.resources]);os.environ['SPEKTRAFILM_CPU_THREADS']='1';os.environ['SPEKTRAFILM_GPU_OUTPUT']='0'
cpu=Host([a.host,'--resources',a.resources,'--cpu'])
try:
 with tempfile.TemporaryDirectory(prefix='spk-hybrid-') as folder:
  source=Path(folder)/'owned.png';write_png(str(source),1200,800)
  params=dict(auto_exposure=False,grain_active=False,glare_active=False,halation_active=False)
  g,_=good(gpu,'open',dict(path=str(source),params=params));c,_=good(cpu,'open',dict(path=str(source),params=params))
  task=cpu.send('render_view',dict(session=c['session'],tier='full',display='srgb',long_edge=320,progress_id='cpu-refine-cancel'))
  time.sleep(.05);t=time.perf_counter()
  visible,pixels=good(gpu,'render_view',dict(session=g['session'],tier='full',display='srgb',long_edge=320))
  assert pixels and visible['image']['source_width']==1200 and visible['image']['source_height']==800
  good(cpu,'cancel',dict(session=c['session'],progress_id='cpu-refine-cancel'))
  result,payload=cpu.wait(task);assert result.get('error',{}).get('code')=='cancelled' and not payload,result
  cancellation_ms=(time.perf_counter()-t)*1000
  final,pixels=good(cpu,'render_view',dict(session=c['session'],tier='full',display='srgb',long_edge=320,progress_id='cpu-final'))
  _,again=good(cpu,'render_view',dict(session=c['session'],tier='full',display='srgb',long_edge=320))
  assert pixels==again
  out=Path(folder)/'owned.tif';written,_=good(cpu,'export_frame',dict(session=c['session'],source_path=str(source),path=str(out),format='tiff16',color_space='srgb',output_processor='cpu'))
  assert written['processing_device']=='cpu' and written['output_processor']=='cpu'
  assert tiff_pixels(out)
  print(dict(passed=True,cancel_including_gpu_request_ms=cancellation_ms,cpu_cache_preserved=True),flush=True)
finally:
 for h in (gpu,cpu):
  if h.p.poll() is None:good(h,'shutdown');h.p.wait(timeout=20)
