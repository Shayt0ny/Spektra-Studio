import { expect, test } from '@playwright/test';
import type { SessionState } from '../../src/state/session';
import type { Host } from '../../src/host/client';

interface AppWindow extends Window {
  __spk: { sessionStore: { getState(): SessionState; setState(value:Partial<SessionState>):void } };
  __rawGesture: { decodes: { decode: { raw_tone?: { hsl?: { red?: { hue?: number } } } }; options?: { preview_long_edge: number } }[];
    sources: unknown[]; release(): void };
}

test('RAW HSL stays draggable from zero to six while held and processes the final value once after release', async ({ page }, info) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 25000 });
  await page.getByTestId('right-rail').getByRole('tab').filter({ hasText: 'RAW tone' }).click();
  await expect(page.getByTestId('raw-page')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().redecoding)).toBe(false);
  await page.evaluate(async () => {
    const uri = '/src/host/client.ts', { host } = await import(uri) as { host(): Host }, api = host();
    const decode = api.redecode.bind(api), source = api.renderSource.bind(api);
    const app = window as unknown as AppWindow;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    app.__rawGesture = { decodes: [], sources: [], release };
    const store = app.__spk.sessionStore, s = store.getState();
    store.setState({ hello: { ...s.hello!, raw_tone_preview: true } });
    api.redecode = async (...args: Parameters<typeof decode>) => {
      app.__rawGesture.decodes.push({ decode: structuredClone(args[1]) as AppWindow['__rawGesture']['decodes'][number]['decode'], options: args[2] });
      await gate;
      return decode(...args);
    };
    api.renderSource = async (...args: Parameters<typeof source>) => {
      app.__rawGesture.sources.push(structuredClone(args[1])); return source(...args);
    };
  });
  const slider = page.getByTestId('raw-hsl-hue').getByRole('slider');
  await slider.scrollIntoViewIfNeeded(); await expect(slider).toBeInViewport();
  await expect(slider).not.toHaveAttribute('aria-disabled', 'true');
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + box.height / 2); await page.mouse.down();
  for (let i = 1; i <= 24; i++) {
    await page.mouse.move(box.x + box.width * (.5 + .1 * i / 24), box.y + box.height / 2);
    await page.waitForTimeout(50);
  }
  await expect.poll(() => page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().sidecar.decode.rawTone?.hsl?.red?.hue)).toBeCloseTo(6, 0);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.decodes.length)).toBe(0);
  expect(await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.sources.length)).toBe(0);
  await expect(slider).not.toHaveAttribute('aria-disabled', 'true');
  expect(await page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().redecoding)).toBe(false);
  await page.screenshot({ path: info.outputPath('raw-hsl-held-at-six.png') });

  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as AppWindow).__rawGesture.decodes.length)).toBe(1);
  const request = await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.decodes[0]);
  expect(request?.decode.raw_tone?.hsl?.red?.hue).toBeCloseTo(6, 0);
  expect(request?.options).toEqual({ preview_long_edge: 0 });
  await expect(slider).not.toHaveAttribute('aria-disabled', 'true');
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.decodes.length)).toBe(1);
  await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.release());
  await expect.poll(() => page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().redecoding)).toBe(false);
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as unknown as AppWindow).__rawGesture.decodes.length)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().sidecar.decode.rawTone?.hsl?.red?.hue)).toBeCloseTo(6, 0);
  await page.screenshot({ path: info.outputPath('raw-hsl-released-at-six.png') });
  await info.attach('raw-native-requests', { body: JSON.stringify(await page.evaluate(() => {
    const { decodes, sources } = (window as unknown as AppWindow).__rawGesture; return { decodes, sources };
  })), contentType: 'application/json' });
});
