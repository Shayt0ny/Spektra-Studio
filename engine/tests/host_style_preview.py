#!/usr/bin/env python3
"""Read-only bounded style thumbnails, using owned synthetic source pixels."""
import argparse
from pathlib import Path
import tempfile
from host_smoke import Host, write_png


def good(host, method, params=None):
    header, pixels = host.call(method, params)
    assert header.get('ok'), (method, header)
    return header['result'], pixels


def exercise(host, directory):
    source = directory / 'source.png'
    write_png(str(source), 960, 640)
    hello, _ = good(host, 'hello')
    assert 'render_style_preview' in hello['methods']
    params = {'auto_exposure': False, 'grain_active': False, 'halation_active': False, 'glare_active': False,
              'input_color_space': 'ProPhoto RGB', 'input_cctf_decoding': False}
    opened, _ = good(host, 'open', {'path': str(source), 'params': params})
    sid = opened['session']
    view = {'session': sid, 'tier': 'live', 'long_edge': 240, 'display': 'srgb'}
    original, before = good(host, 'render_view', view)
    old_params, _ = good(host, 'get_params', {'session': sid})
    old_memory, _ = good(host, 'memory_report')
    files_before = set(directory.iterdir())
    request = {'session': sid, 'params': {**params, 'film_stock': 'kodak_ektar_100', 'print_stock': 'kodak_portra_endura'},
               'adjustments': {'enabled': True, 'exposure': .4}, 'geometry': {'quarterTurns': 1, 'flipH': True, 'crop': {'x': .1, 'y': .1, 'width': .8, 'height': .8}},
               'source_geometry': {'angle': 0, 'quarterTurns': 0, 'crop': {'x': .05, 'y': .05, 'width': .9, 'height': .9}},
               'display': 'srgb', 'long_edge': 128, 'generation': 42}
    thumbnail, pixels = good(host, 'render_style_preview', request)
    assert thumbnail['style_preview'] and thumbnail['generation'] == 42
    assert max(thumbnail['image']['width'], thumbnail['image']['height']) <= 128
    assert len(pixels) == thumbnail['image']['width'] * thumbnail['image']['height'] * 4
    assert thumbnail['image']['processed'] and thumbnail['image']['format'] == 'rgba8'
    # Live material pickers use the same transport at a smaller resolution.
    tiles = []
    for i, (film, paper) in enumerate([('kodak_portra_400', 'kodak_portra_endura'),
                                       ('kodak_ektar_100', 'kodak_portra_endura'),
                                       ('kodak_ektar_100', 'fujifilm_crystal_archive_typeii')]):
        tile, rgb = good(host, 'render_style_preview', {**request, 'long_edge': 96, 'generation': 43 + i,
                         'params': {**params, 'film_stock': film, 'print_stock': paper}})
        assert tile['generation'] == 43 + i
        assert 0 < max(tile['image']['width'], tile['image']['height']) <= 96
        assert len(rgb) == 4 * tile['image']['width'] * tile['image']['height']
        tiles.append(rgb)
    assert tiles[0] != tiles[1] and tiles[1] != tiles[2], 'material change did not affect tile pixels'
    assert files_before == set(directory.iterdir()), 'style browsing wrote into the source folder'
    assert good(host, 'get_params', {'session': sid})[0] == old_params, 'style changed editor parameters'
    restored, after = good(host, 'render_view', view)
    assert after == before and restored['print_cached'], 'style changed cached editor print'
    memory, _ = good(host, 'memory_report')
    assert len(memory['persistent']['sessions']) == len(old_memory['persistent']['sessions']) == 1, 'private thumbnail leaked a session'
    assert memory['persistent']['source_bytes'] == old_memory['persistent']['source_bytes'], 'private source survived request'
    for patch in ({'long_edge': 0}, {'long_edge': 513}, {'long_edge': 128.5}, {'long_edge': '128'}, {'tier': 'full'},
                  {'format': 'rgba16'}, {'path': str(directory / 'invalid.png')}, {'proof_long_edge': 128}, {'params': None}):
        reply, payload = host.call('render_style_preview', {**request, **patch})
        assert not reply.get('ok') and reply.get('error', {}).get('code') == 'bad_request' and not payload, (patch, reply)
    good(host, 'cancel', {'session': sid, 'progress_id': 'style-cancel-before-start'})
    reply, payload = host.call('render_style_preview', {**request, 'progress_id': 'style-cancel-before-start'})
    assert reply.get('error', {}).get('code') == 'cancelled' and not payload
    # Reader handles cancel outside the engine worker. A task token must not
    # forward spk_cancel to the parent even when that task uses its source.
    pending = host.send('render_style_preview', {**request, 'long_edge': 512, 'progress_id': 'style-cancel-live'})
    cancel = host.send('cancel', {'session': sid, 'progress_id': 'style-cancel-live'})
    host.wait(cancel)
    reply, payload = host.wait(pending)
    assert reply.get('error', {}).get('code') == 'cancelled' and not payload, reply
    assert good(host, 'render_view', view)[1] == before, 'cancelled style task damaged editor state'
    good(host, 'close', {'session': sid})
    print('style thumbnails: bounded private rendering, frozen geometry, unchanged editor params/cache, no leaked source/session/files, validation and cancellation passed', flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--host', required=True)
    parser.add_argument('--resources', required=True)
    parser.add_argument('--cpu', action='store_true')
    args = parser.parse_args()
    host = Host([args.host, '--resources', args.resources] + (['--cpu'] if args.cpu else []))
    try:
        with tempfile.TemporaryDirectory(prefix='spektralab-style-preview-') as directory:
            exercise(host, Path(directory))
    finally:
        if host.p.poll() is None:
            try:
                good(host, 'shutdown')
            finally:
                host.p.wait(timeout=20)


if __name__ == '__main__':
    main()
