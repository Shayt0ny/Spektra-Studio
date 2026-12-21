import { expect, test, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { FrameDecoder, encodeFrame } from '../../src/shared/framing';
import type { SessionState } from '../../src/state/session';

const exe = process.env.SPEKTRALAB_SCENE_TEST_HOST;
const resources = process.env.SPEKTRALAB_SCENE_TEST_RESOURCES;
const raw = process.env.SPEKTRALAB_SCENE_TEST_RAW;
test.skip(!exe || !resources || !raw || !existsSync(exe) || !existsSync(raw), 'requires an explicit native host and an owned RAW');

interface AppWindow { __spk: { sessionStore: { getState(): SessionState } } }
const state = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as AppWindow).__spk.sessionStore.getState();
  return { busy: s.redecoding, status: s.status, version: s.imageVersion, raw: s.rawEditing,
    decode: s.sidecar.decode, grade: s.sidecar.adjustments, error: s.lastError, selection: s.selection };
});
async function picture(page: Page, kind: 'original' | 'print') {
  return page.evaluate(async (kind) => {
    const uri = '/src/state/frames.ts';
    const { frameImages } = await import(uri);
    const image = frameImages[kind];
    if (!image) return null;
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(image.data));
    return { width: image.width, height: image.height,
      hash: Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('') };
  }, kind);
}

test('NEF decode busy lasts until the new source is drawn and late source replies cannot replace Post-Dev', async ({ page }, info) => {
  test.setTimeout(180_000);
  const child = spawn(exe!, ['--resources', resources!], { stdio: ['pipe', 'pipe', 'ignore'] });
  const decoder = new FrameDecoder();
  type Reply = { result: Record<string, unknown>; pixels: string };
  const pending = new Map<number, { resolve(value: Reply): void; reject(error: Error): void }>();
  const calls: { method: string; params: Record<string, unknown>; result?: Record<string, unknown> }[] = [];
  let id = 0, sourceHeld = false;
  let holdTone: number | null = null, decodedExposure = 0;
  const sourceGate: { release?: () => void } = {};
  child.stdout.on('data', (chunk: Buffer) => {
    for (const frame of decoder.push(chunk)) {
      const h = frame.header as { id: number; ok: boolean; result: Record<string, unknown>; error?: { message: string } };
      const waiter = pending.get(h.id); if (!waiter) continue;
      pending.delete(h.id);
      if (!h.ok) waiter.reject(new Error(h.error?.message ?? 'Native request failed'));
      else waiter.resolve({ result: h.result, pixels: Buffer.from(frame.payload).toString('base64') });
    }
  });
  child.on('exit', () => { for (const waiter of pending.values()) waiter.reject(new Error('Native host exited')); pending.clear(); });
  const call = (method: string, params: Record<string, unknown> = {}) => new Promise<Reply>((resolve, reject) => {
    const request = ++id; pending.set(request, { resolve, reject });
    child.stdin.write(encodeFrame({ id: request, method, params }));
  });
  try {
    const hello = (await call('hello')).result;
    expect(hello.raw_tone_preview, 'native RAW preview support must be exercised, never silently skipped').toBe(true);
    await page.exposeFunction('nativeRawFeedbackCall', async (method: string, params: Record<string, unknown>) => {
      const record = { method, params, result: undefined as Record<string, unknown> | undefined };
      calls.push(record);
      const sourceExposure = decodedExposure;
      const r = await call(method, params); record.result = r.result;
      if (method === 'redecode') decodedExposure = Number((params.decode as { raw_tone?: { exposure?: number } }).raw_tone?.exposure ?? 0);
      if (method === 'render_source' && holdTone !== null && sourceExposure === holdTone) {
        holdTone = null; sourceHeld = true;
        await new Promise<void>(resolve => { sourceGate.release = resolve; });
      }
      return r;
    });
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => (window as unknown as AppWindow).__spk.sessionStore.getState().hostState.phase)).toBe('ready');
    await page.evaluate(async ({ raw, hello }) => {
      const client = '/src/host/client.ts', session = '/src/state/session.ts';
      const settings = '/src/state/settings.ts', sidecar = '/src/shared/sidecar.ts';
      const { host } = await import(client);
      const { select, sessionStore, setParametersStage } = await import(session);
      const { settingsStore } = await import(settings);
      const { newSidecar, encodeSidecar } = await import(sidecar);
      host().transport.request = async (method: string, params: Record<string, unknown>) => {
        const r = await (window as unknown as { nativeRawFeedbackCall(method: string, params: Record<string, unknown>): Promise<Reply> }).nativeRawFeedbackCall(method, params);
        return { result: r.result, payload: Uint8Array.from(atob(r.pixels), c => c.charCodeAt(0)) };
      };
      host().transport.state = async () => ({ phase: 'ready', hello });
      const sc = newSidecar();
      sc.params = { ...sc.params, autoExposure: false, grainActive: false, glareActive: false, halationActive: false };
      localStorage.setItem('sidecar:' + raw, JSON.stringify(encodeSidecar(sc)));
      settingsStore.setState({ previewLongEdge: 1200 });
      sessionStore.setState({ hello, hostState: { phase: 'ready', hello },
        frames: [{ path: raw, name: raw.split(/[\\/]/).pop(), size: 0, mtime_ms: 0 }] });
      await select(raw); setParametersStage('raw');
    }, { raw: raw!, hello });
    await expect(page.getByTestId('raw-page')).toBeVisible();
    await expect(page.getByTestId('raw-exposure').locator('input')).toBeEnabled({ timeout: 40_000 });
    await expect.poll(() => calls.some(c => c.method === 'render_source' && c.result), { timeout: 40_000 }).toBe(true);
    await expect.poll(() => picture(page, 'original'), { timeout: 40_000 }).not.toBeNull();
    await expect.poll(async () => (await state(page)).busy).toBe(false);
    const before = await picture(page, 'original');

    holdTone = 0.7;
    const exposure = page.getByTestId('raw-exposure').locator('input');
    await exposure.fill('0.7'); await exposure.press('Enter');
    await expect.poll(() => sourceHeld, { timeout: 40_000 }).toBe(true);
    expect((await state(page)).busy).toBe(true);
    expect((await state(page)).status).toMatch(/decode|解码|preview|预览/i);
    expect(await picture(page, 'original')).toEqual(before);
    await expect(page.getByTestId('raw-shadows').locator('input')).toBeEnabled();
    await page.screenshot({ path: info.outputPath('nef-waiting-for-new-source.png') });
    sourceGate.release!(); sourceGate.release = undefined;
    await expect.poll(async () => (await state(page)).busy, { timeout: 40_000 }).toBe(false);
    expect((await picture(page, 'original'))?.hash).not.toBe(before?.hash);
    expect(calls.some(c => c.method === 'redecode' && Number(c.params.preview_long_edge) > 0)).toBe(true);

    // Hold another source reply after the native host has finished it. A new
    // decode and a page switch must invalidate it before it reaches the canvas.
    sourceHeld = false; holdTone = -0.4;
    await exposure.fill('-0.4'); await exposure.press('Enter');
    await expect.poll(() => sourceHeld, { timeout: 40_000 }).toBe(true);
    await page.getByTestId('raw-shadows').locator('input').fill('25');
    await page.getByTestId('raw-shadows').locator('input').press('Enter');
    await page.getByRole('tab', { name: 'Post-Dev', exact: true }).click();
    await page.evaluate(async () => {
      const uri = '/src/state/session.ts'; const m = await import(uri);
      m.setAdjustments((a: SessionState['sidecar']['adjustments']) => ({ ...a, enabled: true, exposure: 0.6 }));
    });
    sourceGate.release!(); sourceGate.release = undefined;
    await expect.poll(async () => (await state(page)).busy, { timeout: 40_000 }).toBe(false);
    await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 60_000 });
    const settled = await state(page), final = await picture(page, 'print');
    expect(settled.decode.rawTone).toMatchObject({ exposure: -0.4, shadows: 25 });
    expect(settled.grade.exposure).toBe(0.6); expect(settled.raw).toBe(false); expect(settled.error).toBeNull();
    const renders = calls.filter(c => c.method === 'render_view');
    expect((renders.at(-1)?.params.adjustments as { exposure: number }).exposure).toBe(0.6);
    await page.waitForTimeout(700);
    expect(await picture(page, 'print')).toEqual(final);
    await page.screenshot({ path: info.outputPath('nef-post-dev-stays-current.png') });
  } finally {
    sourceGate.release?.(); child.kill();
    await info.attach('native-request-sequence', { body: JSON.stringify(calls, null, 2), contentType: 'application/json' });
  }
});
