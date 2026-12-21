#!/usr/bin/env python3
"""User diagnostic check must use generated inputs and preserve editor sessions."""
import argparse
from pathlib import Path
import tempfile
from host_smoke import Host, write_png
from host_proof import good


def exercise(host, folder):
    source=folder/'owned.png';write_png(str(source),64,48)
    params=dict(auto_exposure=False,grain_active=False,glare_active=False)
    opened,_=good(host,'open',dict(path=str(source),params=params))
    sid=opened['session'];view=dict(session=sid,tier='full',display='srgb',generation=1)
    _,before=good(host,'render_view',view)
    saved,_=good(host,'get_params',dict(session=sid))
    initial,_=good(host,'memory_report')
    report,payload=good(host,'self_test')
    assert not payload and report['version']==1 and report['passed'],report
    assert report['uses_user_images'] is False and report['temporary_files_removed'] is True
    assert report['width']==160 and report['height']==120
    rows={row['name']:row for row in report['entries']}
    assert all(rows[name]['status']=='passed' for name in ('cpu_render','cpu_png','cpu_tiff')),report
    if report['backend']['processing_device']=='gpu':
        assert all(rows[name]['status']=='passed' for name in ('current_render','current_png','current_tiff')),report
    else:
        assert rows['gpu_render']['status']=='skipped'
    final,_=good(host,'memory_report');assert len(final['persistent']['sessions'])==len(initial['persistent']['sessions'])
    reread,_=good(host,'get_params',dict(session=sid));assert reread==saved
    _,after=good(host,'render_view',view);assert after==before,'self-test mutated the editor print'
    bad,payload=host.call('self_test',dict(path=str(source)));assert not bad.get('ok') and not payload
    print(report,flush=True)
    good(host,'close',dict(session=sid))


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--host',required=True);parser.add_argument('--resources',required=True);parser.add_argument('--cpu',action='store_true');args=parser.parse_args()
    host=Host([args.host,'--resources',args.resources]+(['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-self-test-regression-') as folder:exercise(host,Path(folder))
    finally:
        if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
