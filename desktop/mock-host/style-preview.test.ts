import { describe, expect, it } from 'vitest';
import { MockHost } from './core';
import { GEOMETRY_DEFAULT } from '../src/shared/geometry';
import { ADJUSTMENTS_DEFAULT } from '../src/shared/adjustments';
const call = (host: MockHost, method: string, params: Record<string, unknown> = {}) => host.handle({ id: 1, method, params });
const result = (reply: Awaited<ReturnType<typeof call>>) => reply.header.result as Record<string, unknown>;
describe('private style preview mock protocol', () => {
  it('renders bounded style variants without changing the editor parameters, cache or session numbering', async () => {
    const host = new MockHost({ nativeWidth: 900, nativeHeight: 600 });
    expect(result(await call(host, 'hello')).methods).toContain('render_style_preview');
    const opened = result(await call(host, 'open', { path: '/owned/a.ARW' })), session = opened.session;
    const request = { session, tier: 'live', display: 'srgb', geometry: GEOMETRY_DEFAULT };
    const params = result(await call(host, 'get_params', { session }));
    const before = await call(host, 'render_view', request);
    const preview = await call(host, 'render_style_preview', { ...request, params: { film_stock: 'kodak_ektar_100' },
      adjustments: { ...ADJUSTMENTS_DEFAULT, exposure: .5 }, source_geometry: { ...GEOMETRY_DEFAULT, quarterTurns: 1 }, long_edge: 128, generation: 33 });
    expect(preview.header.ok).toBe(true); expect(result(preview)).toMatchObject({ generation: 33, style_preview: true, image: { processed: true, width: 85, height: 128 } });
    expect(preview.payload?.length).toBeLessThanOrEqual(128 * 128 * 4);
    expect(result(await call(host, 'get_params', { session }))).toEqual(params);
    const after = await call(host, 'render_view', request); expect(after.payload).toEqual(before.payload); expect(result(after).print_cached).toBe(true);
    expect(result(await call(host, 'open', { path: '/owned/b.ARW' })).session).toBe('s2');
  });
  it('refuses unbounded, fractional, file/proof and non-live requests', async () => {
    const host = new MockHost(), session = result(await call(host, 'open', { path: '/owned/a.ARW' })).session;
    const request = { session, params: {}, long_edge: 128 };
    for (const patch of [{ long_edge: 0 }, { long_edge: 513 }, { long_edge: 128.5 }, { long_edge: '128' }, { tier: 'full' }, { format: 'rgba16' }, { path: 'output.png' }, { proof_long_edge: 128 }])
      expect((await call(host, 'render_style_preview', { ...request, ...patch })).header).toMatchObject({ ok: false, error: { code: 'bad_request' } });
  });
});
