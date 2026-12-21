"""Exact-token editor cancellation and recovery, using one real host at a time.

The fixture is generated here; no photograph, sidecar or material is modified.
Progress events establish the cancellation phase instead of a timing guess.
"""
import argparse
import hashlib
import os
from pathlib import Path
import tempfile

from host_proof import good
from host_smoke import Host, write_png


def cancel_at_stage(host, request, stage):
    task = host.send('render_view', request)
    while True:
        header, payload = host.read_frame()
        if header.get('event') == 'progress':
            if header.get('progress_id') == request['progress_id'] and header.get('stage') == stage:
                break
            host.events.append(header)
        elif header.get('id') == task:
            raise AssertionError(('render finished before requested cancellation checkpoint', stage, header))
        else:
            host.early[header['id']] = (header, payload)
    # A different token in the same session cannot cancel this render.
    wrong = host.send('cancel', {'session': request['session'], 'progress_id': request['progress_id'] + '-other'})
    cancel = host.send('cancel', {'session': request['session'], 'progress_id': request['progress_id']})
    wrong_reply, _ = host.wait(wrong)
    assert wrong_reply['ok'] and not wrong_reply['result']['was_running'], wrong_reply
    cancelled, _ = host.wait(cancel)
    assert cancelled['ok'] and cancelled['result']['was_running'], cancelled
    reply, payload = host.wait(task)
    assert reply.get('error', {}).get('code') == 'cancelled' and not payload, (stage, reply)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True)
    parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    args = parser.parse_args()
    # One CPU thread leaves enough work after a progress event to exercise
    # in-flight cancellation, without using elapsed time as an assertion.
    os.environ['SPEKTRAFILM_CPU_THREADS'] = '1'
    os.environ['SPEKTRAFILM_GPU_OUTPUT'] = '0'
    host = Host([args.host, '--resources', args.resources] + (['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spk-view-cancel-') as folder:
            source = Path(folder) / 'owned.png'
            write_png(str(source), 1200, 800)
            source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
            opened, _ = good(host, 'open', {'path': str(source), 'params': {
                'auto_exposure': False, 'grain_active': False, 'glare_active': False,
                'halation_active': False, 'preview_long_edge': 800}})
            sid = opened['session']
            view = {'session': sid, 'tier': 'full', 'display': 'srgb', 'format': 'rgba16',
                    'long_edge': 320, 'generation': 1}
            good(host, 'cancel', {'session': sid, 'progress_id': 'editor-queued'})
            reply, payload = host.call('render_view', {**view, 'progress_id': 'editor-queued'})
            assert reply.get('error', {}).get('code') == 'cancelled' and not payload, reply

            cancel_at_stage(host, {**view, 'progress_id': 'editor-develop'}, 'develop')
            recovered, baseline = good(host, 'render_view', {**view, 'progress_id': 'editor-recovered'})
            assert baseline and recovered['image']['source_width'] == 1200
            late, _ = good(host, 'cancel', {'session': sid, 'progress_id': 'editor-recovered'})
            assert not late['was_running'], 'late cancellation must not target an already completed view'
            _, repeated = good(host, 'render_view', {**view, 'progress_id': 'editor-next-unique'})
            assert repeated == baseline, 'cancelled development poisoned the session or deterministic print cache'

            # With a finished print resident, cancellation must also reach the
            # grade/output path; spk_cancel's physical-node flag alone is insufficient.
            output = {**view, 'long_edge': 0, 'adjustments': {'enabled': True, 'exposure': .35}}
            cached, output_baseline = good(host, 'render_view', output)
            assert cached['print_cached'], 'postprocessing test must exercise an already completed physical print'
            cancel_at_stage(host, {**output, 'progress_id': 'editor-grade'}, 'grade')
            cached, output_recovered = good(host, 'render_view', output)
            assert cached['print_cached'] and output_baseline == output_recovered, 'cancelled output damaged the cached physical print'
            assert hashlib.sha256(source.read_bytes()).hexdigest() == source_hash
            good(host, 'close', {'session': sid})
        print('PASS ' + ('CPU' if args.cpu else 'GPU') +
              ' editor queued/develop/cached-output cancellation, exact token isolation, deterministic same-session recovery and unchanged source', flush=True)
    finally:
        if host.p.poll() is None:
            good(host, 'shutdown')
            host.p.wait(timeout=20)


if __name__ == '__main__':
    main()
