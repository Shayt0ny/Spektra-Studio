"""RAW fallback error kinds and failed-redecode rollback; read-only fixtures."""
import argparse
import tempfile
from pathlib import Path
from host_smoke import Host
from host_proof import good


def lens_failure(host,path,expected):
    opened, _=good(host,'open',{'path':str(path),'decode':{'raw_decoder':'auto'},
                             'params':{'grain_active':False,'glare_active':False,'preview_long_edge':800}})
    sid=opened['session'];view={'session':sid,'long_edge':256,'format':'rgba16'}
    _,before=good(host,'render_source',view)
    reply,payload=host.call('redecode',{'session':sid,'decode':{'raw_decoder':'auto','lens_correction':True}})
    assert not reply['ok'] and not payload, reply
    error=reply['error'];message=error['message']
    assert error['code']==expected,(expected,error)
    assert 'LibRaw:' in message and 'candidate:' in message, 'fallback lost a branch diagnostic'
    both_unsupported='LibRaw: unsupported: ' in message and 'candidate: unsupported: ' in message
    assert both_unsupported == (expected=='unsupported'), error
    _,after=good(host,'render_source',view)
    assert before==after, 'rejected lens correction replaced the previous RAW source'
    good(host,'close',{'session':sid})
    print('PASS RAW lens fallback:',expected,'with both diagnostics and exact previous-source rollback')


if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--host',required=True);p.add_argument('--resources',required=True)
    p.add_argument('--raw',required=True,help='RAW for which both decoders report unsupported lens correction')
    p.add_argument('--mixed-raw',help='RAW with one genuine decoder failure and one unsupported lens correction')
    a=p.parse_args();raw=Path(a.raw).resolve();assert raw.is_file()
    host=Host([a.host,'--resources',a.resources])
    try:
        lens_failure(host,raw,'unsupported')
        if a.mixed_raw:
            mixed=Path(a.mixed_raw).resolve();assert mixed.is_file();lens_failure(host,mixed,'decode_failed')
        with tempfile.TemporaryDirectory(prefix='spk-raw-error-kind-') as folder:
            broken=Path(folder)/'broken.NEF';broken.write_bytes(b'not a RAW file')
            failed,payload=host.call('open',{'path':str(broken),'decode':{'raw_decoder':'auto'}})
            assert not failed['ok'] and not payload and failed['error']['code']=='decode_failed',failed
            assert 'LibRaw:' in failed['error']['message'] and 'candidate:' in failed['error']['message']
        print('PASS malformed RAW remains decode_failed with both branch diagnostics')
    finally:
        if host.p.poll() is None:good(host,'shutdown');host.p.wait(timeout=20)
