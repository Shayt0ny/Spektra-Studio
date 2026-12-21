"""Explicit view seeds must survive cache invalidation, without material edits."""
import argparse
from pathlib import Path
import tempfile
from host_smoke import Host,write_png
from host_proof import good
p=argparse.ArgumentParser();p.add_argument('--host',required=True);p.add_argument('--resources',required=True);p.add_argument('--cpu',action='store_true');a=p.parse_args()
h=Host([a.host,'--resources',a.resources]+(['--cpu'] if a.cpu else []))
try:
 with tempfile.TemporaryDirectory(prefix='spk-seed-') as d:
  f=Path(d)/'owned.png';write_png(str(f),160,120)
  o,_=good(h,'open',dict(path=str(f),params=dict(auto_exposure=False,grain_active=False,glare_active=True,glare_amount=4)))
  v=dict(session=o['session'],tier='full',display='srgb',format='rgba16',stochastic_seed=42)
  _,first=good(h,'render_view',v)
  good(h,'set_params',dict(session=o['session'],delta=dict(print_exposure=1.01)))
  good(h,'set_params',dict(session=o['session'],delta=dict(print_exposure=1)))
  _,second=good(h,'render_view',v)
  assert first==second,'same explicit seed changed after a forced reprint'
  _,third=good(h,'render_view',dict(v,stochastic_seed=43))
  assert third!=first,'seed change reused the old glare cache'
  for seed in (-1,2**32,1.5,'42'):
   result,data=h.call('render_view',dict(v,stochastic_seed=seed));assert not result.get('ok') and not data
  good(h,'close',dict(session=o['session']))
 print('PASS explicit seed repeat/cache invalidation/validation',flush=True)
finally:
 if h.p.poll() is None:good(h,'shutdown');h.p.wait(timeout=20)
