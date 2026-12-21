import { expect, it } from 'vitest';
import { MockHost } from './core';
const request = (host: MockHost, method: string, params = {}) => host.handle({ id: 1, method, params });
it('advertises its synthetic reference and keeps measurement read-only and source/decode-specific', async () => {
  const host = new MockHost();
  const hello = await request(host, 'hello');
  expect((hello.header.result as { methods: string[] }).methods).toContain('camera_exposure_reference');
  const opened = await request(host, 'open', { path: '/owned/generated.NEF', params: { exposure_compensation_ev: .4 } });
  const session = (opened.header.result as { session: string }).session;
  const before = await request(host, 'get_params', { session });
  const first = await request(host, 'camera_exposure_reference', { session });
  expect(first.header.result).toMatchObject({ available: true, source: 'embedded-jpeg', ev: .75 });
  expect((await request(host, 'get_params', { session })).header.result).toEqual(before.header.result);
  await request(host, 'redecode', { session, decode: { white_balance: { mode: 'custom', temperature_k: 4200, tint: 0 } } });
  const second = await request(host, 'camera_exposure_reference', { session });
  expect((second.header.result as { source_key: string }).source_key).not.toBe((first.header.result as { source_key: string }).source_key);
});
it('allows explicit unavailable fixtures and never supplies a RAW reference for JPEG input', async () => {
  const host = new MockHost({ cameraExposureReference: { available: false, source: 'none', source_key: 'none', reason: 'No embedded JPEG' } });
  for (const path of ['/owned/no-preview.NEF', '/owned/photo.JPG']) {
    const opened = await request(host, 'open', { path });
    const session = (opened.header.result as { session: string }).session;
    expect((await request(host, 'camera_exposure_reference', { session })).header.result).toMatchObject({ available: false, source: 'none' });
  }
});
