"""Real-RAW cache / temporary-preview promotion regression; no fixture skips."""
import argparse
import tempfile
import os
import shutil
from pathlib import Path
from host_smoke import Host
from host_proof import good, tiff_pixels


def exercise(host, raw, cache_only=False):
    hello, _ = good(host, 'hello')
    assert hello.get('raw_tone_preview') is True, 'missing raw_tone_preview capability'
    params = {'auto_exposure':False, 'grain_active':False, 'glare_active':False,
              'halation_active':False, 'preview_long_edge':800}
    decode = {'raw_tone':{'exposure':-.4, 'highlights':-35, 'contrast':12}}
    opened, _ = good(host, 'open', {'path':str(raw), 'params':params, 'decode':decode})
    sid = opened['session']; native = opened['width'], opened['height']
    count = opened['timings_ms']['base_decode_count']
    view = {'session':sid, 'tier':'full', 'format':'rgba16', 'display':'srgb', 'long_edge':800}
    cold, exact = good(host, 'render_view', view)
    preview, _ = good(host, 'redecode', {'session':sid, 'decode':decode, 'preview_long_edge':512})
    assert preview['temporary_preview'] and (preview['width'],preview['height']) == native
    assert max(preview['preview_width'],preview['preview_height']) == 512
    assert preview['timings_ms']['raw_cache_hit'] and preview['timings_ms']['base_decode_count'] == count
    source, _ = good(host, 'render_source', {'session':sid,'long_edge':800})
    assert source['temporary_preview'] and max(source['image']['width'],source['image']['height']) <= 512
    assert (source['image']['source_width'],source['image']['source_height']) == native
    live, _ = good(host, 'render_view', {**view,'tier':'live'})
    assert live['temporary_preview']
    promoted, actual = good(host, 'render_view', view)
    assert not promoted['temporary_preview'] and actual == exact, 'preview -> full changed RGBA16'
    with tempfile.TemporaryDirectory(prefix='spk-raw-cache-') as folder:
        baseline = Path(folder)/'canonical.tif'
        export={'session':sid,'decode':decode,'params':params,'format':'tiff16','color_space':'sRGB','long_edge':800}
        good(host, 'export_frame', {**export,'path':str(baseline)})
        retired, _=good(host,'memory_report')
        assert retired['raw_decode_cache']['base_bytes']==retired['raw_decode_cache']['preview_bytes']==0
        preview, _=good(host, 'redecode', {'session':sid,'decode':decode,'preview_long_edge':512})
        assert not preview['timings_ms']['raw_cache_hit'] and preview['timings_ms']['base_decode_count']==count+1
        path = Path(folder)/'promoted.tif'
        good(host, 'export_frame', {**export,'path':str(path)})
        assert tiff_pixels(path) == tiff_pixels(baseline), 'temporary preview exported instead of canonical full'
    warm, _ = good(host, 'redecode', {'session':sid,'decode':decode})
    # Each full export retires the duplicate CPU base; the next RAW edit
    # performs exactly one fresh decode, then tone gestures hit that base.
    assert not warm['temporary_preview'] and not warm['timings_ms']['raw_cache_hit']
    assert warm['timings_ms']['base_decode_count'] == count+2
    good(host, 'redecode', {'session':sid,'decode':decode,'preview_long_edge':512})
    memory, _ = good(host, 'memory_report')
    cache = memory['raw_decode_cache']
    count_before_explicit_eviction=cache['base_decode_count']
    assert 0 < cache['base_bytes']+cache['preview_bytes'] <= cache['cap_bytes'] == 768*1024*1024
    assert cache['owner_session'] == sid and any(s['temporary_preview'] for s in cache['sessions'] if s['session']==sid)
    released, _ = good(host, 'memory_report', {'release_raw_cache':True})
    assert released['raw_decode_cache']['base_bytes'] == released['raw_decode_cache']['preview_bytes'] == 0
    canonical, _ = good(host, 'render_source', {'session':sid,'long_edge':800,'canonical':True})
    assert not canonical['temporary_preview']
    memory, _ = good(host, 'memory_report');count = memory['raw_decode_cache']['base_decode_count']
    assert count == count_before_explicit_eviction+1, 'evicted temporary source did not re-decode for full'
    if cache_only:
        good(host,'close',{'session':sid})
        print('PASS targeted cache gate: export retirement, one-decode refill, warm tone hits, exact canonical/TIFF promotion; WB/key/fidelity cases not run')
        return
    wb = {'raw_tone':decode['raw_tone'],'white_balance':{'mode':'custom','temperature_k':4300,'tint':7}}
    changed, _ = good(host, 'redecode', {'session':sid,'decode':wb,'preview_long_edge':512})
    assert not changed['timings_ms']['raw_cache_hit'] and changed['timings_ms']['base_decode_count'] == count+1
    # The strict key includes raw mode, decoder selection and even inactive
    # frozen lens data; changing a base recipe cannot hit the previous cache.
    resolved_backend = 'candidate' if opened['metadata']['raw_decoder'].startswith('candidate-') else 'libraw'
    for key,value in [('raw_decoder',resolved_backend),('lens_profile',{'name':'inactive-key-test'}),('raw_mode','headroom')]:
        wb = {**wb,key:value}
        changed, _ = good(host, 'redecode', {'session':sid,'decode':wb,'preview_long_edge':512})
        assert not changed['timings_ms']['raw_cache_hit'], key
    # Replace only our owned test copy with identical bytes/size/mtime. Native
    # file identity must invalidate the cache even when metadata is unchanged.
    replacement=raw.with_name('replacement'+raw.suffix);shutil.copy2(raw,replacement);os.replace(replacement,raw)
    replaced, _ = good(host, 'redecode', {'session':sid,'decode':wb,'preview_long_edge':512})
    assert not replaced['timings_ms']['raw_cache_hit'], 'replaced file reused an obsolete base'
    # Explicitly requesting the other backend may legitimately fail (Z50_2
    # uses the candidate because the bundled stable decoder rejects its data).
    # A failure must keep the previous source/session usable, never silently
    # substitute the cache from a different decoder recipe.
    source_before, pixels_before = good(host,'render_source',{'session':sid,'long_edge':512,'format':'rgba16'})
    other = 'libraw' if resolved_backend=='candidate' else 'candidate'
    response, _ = host.call('redecode',{'session':sid,'decode':{**wb,'raw_decoder':other},'preview_long_edge':512})
    if response['ok']:
        assert not response['result']['timings_ms']['raw_cache_hit'], 'backend switch reused previous cache'
    else:
        source_after, pixels_after = good(host,'render_source',{'session':sid,'long_edge':512,'format':'rgba16'})
        assert source_after['temporary_preview']==source_before['temporary_preview'] and pixels_after==pixels_before
        print('PASS unsupported explicit backend failure preserves previous RAW source:',response['error']['message'])
    good(host, 'close', {'session':sid})
    memory, _ = good(host, 'memory_report');assert memory['raw_decode_cache']['base_bytes'] == 0
    print('PASS real RAW: tone cache, native dimensions, live temporary source, exact full/TIFF promotion, strict base recipe misses')


def fidelity_boundaries(host, raw):
    # Leave auto_exposure absent: this tests the product's actual enabled
    # default, including a temporary session whose meter saw a smaller source.
    neutral = {'grain_active':False, 'glare_active':False,
               'halation_active':False, 'preview_long_edge':800}
    decode = {'raw_tone':{'exposure':-.35, 'highlights':-42, 'shadows':15,
                          'curves':{'luma':{'points':[[0,0],[.43,.49],[1,1]]}}}}
    cases = [
        ('default-auto-exposure', neutral, {}),
        ('crop-turn-flip-usm-film-scale',
         {**neutral,'halation_active':True,'film_format_mm':18,
          'scanner_unsharp_radius':4,'scanner_unsharp_amount':1.3},
         {'crop':{'x':.13,'y':.09,'width':.64,'height':.73},
          'quarterTurns':1,'flipH':True,'flipV':True}),
    ]
    for label, params, geometry in cases:
        opened, _ = good(host,'open',{'path':str(raw),'params':params,'decode':decode})
        sid=opened['session'];native=(opened['width'],opened['height'])
        assert opened['params']['auto_exposure'] is True, 'default automatic exposure was disabled in the test'
        if geometry:
            assert opened['params']['film_format_mm']==18 and opened['params']['scanner_unsharp_radius']==4
        view={'session':sid,'tier':'full','format':'rgba16','display':'srgb',
              'long_edge':800,'geometry':geometry}
        cold, exact=good(host,'render_view',view)
        cold_source, exact_source=good(host,'render_source',{'session':sid,'format':'rgba16','long_edge':800,'canonical':True})
        export={'session':sid,'decode':decode,'params':params,'geometry':geometry,
                'format':'tiff16','color_space':'sRGB','long_edge':800}
        proof_request={**export,'proof_long_edge':512,'display':'srgb'}
        cold_proof, proof_pixels=good(host,'render_proof',proof_request)
        with tempfile.TemporaryDirectory(prefix='spk-raw-cold-') as folder:
            baseline=Path(folder)/'cold.tif'
            cold_file, _=good(host,'export_frame',{**export,'path':str(baseline)})
            exact_tiff=tiff_pixels(baseline)

        def temporary():
            cache, _=good(host,'memory_report')
            if not cache['raw_decode_cache']['base_bytes']:
                # Export/proof can evict the feedback cache. Refill it once
                # before testing the independent warm tone-only invariant.
                refilled, _=good(host,'redecode',{'session':sid,'decode':decode})
                assert not refilled['timings_ms']['raw_cache_hit']
                assert refilled['timings_ms']['base_decode_count']==cache['raw_decode_cache']['base_decode_count']+1
            preview, _=good(host,'redecode',{'session':sid,'decode':decode,'preview_long_edge':512})
            assert preview['temporary_preview'] and (preview['width'],preview['height'])==native
            assert preview['timings_ms']['raw_cache_hit'], label+' unexpectedly re-decoded a tone-only source'
            live, _=good(host,'render_view',{**view,'tier':'live'})
            assert live['temporary_preview'], label+' did not exercise the temporary meter/render path'

        temporary()
        promoted, actual=good(host,'render_view',view)
        assert not promoted['temporary_preview'] and actual==exact, label+' changed full RGBA16'
        for key in ('width','height','source_width','source_height'):
            assert promoted['image'][key]==cold['image'][key], (label,key)
        temporary()
        promoted_proof, actual_proof=good(host,'render_proof',proof_request)
        assert actual_proof==proof_pixels, label+' proof used a temporary source'
        for key in ('file_width','file_height','bit_depth','stats'):
            assert promoted_proof[key]==cold_proof[key], (label,'proof',key)
        with tempfile.TemporaryDirectory(prefix='spk-raw-fidelity-') as folder:
            result=Path(folder)/'promoted.tif'
            temporary()
            promoted_file, _=good(host,'export_frame',{**export,'path':str(result)})
            assert tiff_pixels(result)==exact_tiff, label+' TIFF used a temporary source'
            assert (promoted_file['width'],promoted_file['height'])==(cold_file['width'],cold_file['height'])
        if geometry:
            # Force a different real WB base first; explicit cache release is
            # the same loss-of-cache state used by the memory-pressure path.
            # Returning to the original frozen recipe must not revive that WB.
            other={**decode,'white_balance':{'mode':'custom','temperature_k':3300,'tint':35}}
            good(host,'redecode',{'session':sid,'decode':other})
            _, different_source=good(host,'render_source',{'session':sid,'format':'rgba16','long_edge':800,'canonical':True})
            assert different_source!=exact_source, 'WB stale-source oracle did not distinguish the two inputs'
            original_preview, _=good(host,'redecode',{'session':sid,'decode':decode,'preview_long_edge':512})
            assert original_preview['temporary_preview'] and not original_preview['timings_ms']['raw_cache_hit']
            before, _=good(host,'memory_report')
            before_count=before['raw_decode_cache']['base_decode_count']
            cleared, _=good(host,'memory_report',{'release_raw_cache':True})
            assert cleared['raw_decode_cache']['base_bytes']==cleared['raw_decode_cache']['preview_bytes']==0
            restored, restored_pixels=good(host,'render_source',{'session':sid,'format':'rgba16','long_edge':800,'canonical':True})
            assert not restored['temporary_preview'] and restored_pixels==exact_source, 'cache eviction revived an obsolete RAW/WB source'
            after, _=good(host,'memory_report')
            assert after['raw_decode_cache']['base_decode_count']==before_count+1
            assert (restored['image']['source_width'],restored['image']['source_height'])==native
            assert (cold_source['image']['source_width'],cold_source['image']['source_height'])==native
        good(host,'close',{'session':sid})
        print('PASS fidelity boundary:',label,'full RGBA16 / soft proof / TIFF16 exact after temporary promotion')


def cancelled_promotions(host, raw):
    decode={'raw_tone':{'exposure':-.3,'highlights':-25}}
    opened, _=good(host,'open',{'path':str(raw),'decode':decode,
                             'params':{'grain_active':False,'glare_active':False,'halation_active':False}})
    sid=opened['session']
    temporary, _=good(host,'redecode',{'session':sid,'decode':decode,'preview_long_edge':512})
    assert temporary['temporary_preview']
    before, source_pixels=good(host,'render_source',{'session':sid,'long_edge':512,'format':'rgba16'})
    released, _=good(host,'memory_report',{'release_raw_cache':True})
    counters=released['raw_decode_cache']
    with tempfile.TemporaryDirectory(prefix='spk-cancel-promotion-') as folder:
        destination=str(Path(folder)/'must-not-exist.tif')
        operations=[
            ('render_view',{'session':sid,'tier':'full','long_edge':512}),
            ('render',{'session':sid,'tier':'full','long_edge':512}),
            ('render_source',{'session':sid,'canonical':True,'long_edge':512}),
            ('export_image',{'session':sid,'path':destination,'format':'tiff16','long_edge':512}),
            ('export_frame',{'session':sid,'path':destination,'format':'tiff16','color_space':'sRGB','long_edge':512}),
            ('render_proof',{'session':sid,'format':'tiff16','color_space':'sRGB','long_edge':512,'proof_long_edge':256}),
        ]
        for index,(method,request) in enumerate(operations):
            progress='cancel-before-full-'+str(index)
            good(host,'cancel',{'session':sid,'progress_id':progress})
            response,payload=host.call(method,{**request,'progress_id':progress})
            assert not response['ok'] and response['error']['code']=='cancelled' and not payload, (method,response)
            report, _=good(host,'memory_report');now=report['raw_decode_cache']
            assert now['base_decode_count']==counters['base_decode_count'], method+' decoded before noticing queued cancellation'
            assert 'source_upload_attempts' in now, 'missing source upload-attempt diagnostic'
            assert now['source_upload_attempts']==counters['source_upload_attempts'], method+' uploaded before noticing queued cancellation'
            assert now['base_bytes']==now['preview_bytes']==0, method+' repopulated the evicted CPU cache'
            after,pixels=good(host,'render_source',{'session':sid,'long_edge':512,'format':'rgba16'})
            assert after['temporary_preview'] and before['temporary_preview'] and pixels==source_pixels, method+' replaced the old temporary handle'
            good(host,'get_params',{'session':sid}) # metadata must ignore an earlier request's cancellation state
            assert not Path(destination).exists(), method+' wrote a cancelled export'
    restored, _=good(host,'render_source',{'session':sid,'canonical':True,'long_edge':512})
    assert not restored['temporary_preview'], 'a cancelled request poisoned later canonical refinement'
    good(host,'close',{'session':sid})
    print('PASS queued cancellation: six full-promotion entry points avoid decode/upload and retain old temporary pixels')


if __name__ == '__main__':
    p=argparse.ArgumentParser();p.add_argument('--host',required=True);p.add_argument('--resources',required=True);p.add_argument('--raw',required=True);p.add_argument('--cancel-only',action='store_true');p.add_argument('--cache-only',action='store_true');a=p.parse_args()
    raw=Path(a.raw).resolve();assert raw.is_file(), 'RAW fixture required'
    host=Host([a.host,'--resources',a.resources])
    try:
        with tempfile.TemporaryDirectory(prefix='spk-raw-fixture-') as folder:
            owned=Path(folder)/raw.name;shutil.copy2(raw,owned)
            if a.cancel_only:cancelled_promotions(host,owned)
            elif a.cache_only:exercise(host,owned,cache_only=True)
            else:exercise(host,owned);fidelity_boundaries(host,owned);cancelled_promotions(host,owned)
    finally:
        if host.p.poll() is None:host.call('shutdown');host.p.wait(timeout=20)
