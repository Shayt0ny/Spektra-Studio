// Real RAW -> native correction -> session refresh -> visible canvas.
// Browser storage is private to this test; source photographs are read only.
import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { FrameDecoder, encodeFrame } from '../../src/shared/framing';
const exe = process.env.SPEKTRALAB_LENS_TEST_HOST;
const resources = process.env.SPEKTRALAB_LENS_TEST_RESOURCES;
const raw = process.env.SPEKTRALAB_LENS_TEST_RAW;
test.skip(!exe || !resources || !raw || !existsSync(exe) || !existsSync(raw), 'requires a native host, resources and a RAW with a matching automatic lens profile');

test('automatic and imported correction refresh the RAW canvas and restore the original exactly', async ({ page }, info) => {
  test.setTimeout(180000);
  const trace: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error' || message.text().startsWith('native-selection')) trace.push(message.text()); });
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) trace.push('navigate: ' + frame.url()); });
  const child = spawn(exe!, ['--resources', resources!], { stdio: ['pipe', 'pipe', 'ignore'] });
  const decoder = new FrameDecoder(); let id = 0;
  type Response = { result: Record<string, unknown>; pixels: string };
  const pending = new Map<number, { resolve(value: Response): void; reject(error: Error): void }>();
  child.stdout.on('data', (chunk: Buffer) => {
    for (const frame of decoder.push(chunk)) {
      const h = frame.header as { id: number; ok: boolean; result: Record<string, unknown>; error?: { message: string } };
      const waiter = pending.get(h.id); if (!waiter) continue; pending.delete(h.id);
      if (!h.ok) waiter.reject(new Error(h.error?.message ?? 'Native request failed'));
      else waiter.resolve({ result: h.result, pixels: Buffer.from(frame.payload).toString('base64') });
    }
  });
  child.on('exit', () => { for (const waiter of pending.values()) waiter.reject(new Error('Native host exited')); pending.clear(); });
  const call = (method: string, params: Record<string, unknown> = {}) => new Promise<Response>((resolve, reject) => {
    const request = ++id; pending.set(request, { resolve, reject }); child.stdin.write(encodeFrame({ id: request, method, params }));
  });
  try {
    const hello = (await call('hello')).result;
    await page.exposeFunction('nativeLensCall', call);
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __spk: { sessionStore: { getState(): { hostState: { phase: string } } } } }).__spk.sessionStore.getState().hostState.phase)).toBe('ready');
    await page.evaluate(async ({ raw, hello }) => {
      // @ts-expect-error Vite source module.
      const { host } = await import('/src/host/client.ts');
      // @ts-expect-error Vite source module.
      const { select, sessionStore, setParametersStage } = await import('/src/state/session.ts');
      // @ts-expect-error Vite source module.
      const { settingsStore } = await import('/src/state/settings.ts');
      // @ts-expect-error Vite source module.
      const { newSidecar, encodeSidecar } = await import('/src/shared/sidecar.ts');
      sessionStore.subscribe((next: {selection: string|null}, before: {selection: string|null}) => {
        if (next.selection !== before.selection) console.log('native-selection', next.selection, new Error().stack);
      });
      host().transport.request = async (method: string, params: Record<string, unknown>) => {
        const response = await (window as unknown as { nativeLensCall(method: string, params: Record<string, unknown>): Promise<Response> }).nativeLensCall(method, params);
        return { result: response.result, payload: Uint8Array.from(atob(response.pixels), (c) => c.charCodeAt(0)) };
      };
      host().transport.state = async () => ({ phase: 'ready', hello });
      const sidecar = newSidecar(); sidecar.params = { ...sidecar.params, grainActive: false, glareActive: false, halationActive: false };
      localStorage.setItem('sidecar:' + raw, JSON.stringify(encodeSidecar(sidecar)));
      settingsStore.setState({ previewLongEdge: 1080 });
      sessionStore.setState({ hello, hostState: { phase: 'ready', hello } });
      await select(raw); setParametersStage('raw');
    }, { raw: raw!, hello });
    const hash = () => page.evaluate(async () => {
      // @ts-expect-error Vite source module.
      const { frameImages } = await import('/src/state/frames.ts');
      const data = frameImages.original?.data; if (!data) return '';
      const digest = await crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
    });
    await expect(page.getByTestId('tier-badge')).toHaveText(/preview|full/, { timeout: 40000 });
    await expect.poll(hash, { timeout: 40000 }).not.toBe('');
    const before = await hash();
    const recipe = () => page.evaluate(() => { const s = (window as unknown as { __spk: { sessionStore: { getState(): { sidecar: { params: unknown; adjustments: unknown } } } } }).__spk.sessionStore.getState(); return JSON.stringify([s.sidecar.params, s.sidecar.adjustments]); });
    const unchanged = await recipe();
    const toggle = page.getByTestId('lens-correction');
    await expect(toggle).not.toHaveAttribute('aria-disabled', 'true');
    await toggle.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __spk: { sessionStore: { getState(): { metadata?: { lens_correction?: { applied: boolean } } } } } }).__spk.sessionStore.getState().metadata?.lens_correction?.applied), { timeout: 40000 }).toBe(true);
    await expect.poll(hash, { timeout: 40000 }).not.toBe(before);
    const automatic = await hash();
    const xml = '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:c="http://ns.adobe.com/photoshop/1.0/camera-profile"><rdf:Description><c:CameraProfiles><rdf:Seq><rdf:li c:Lens="Owned test only" c:FocalLength="43"><c:PerspectiveModel c:FocalLengthX="1" c:FocalLengthY="1" c:RadialDistortParam1="0.15" /></rdf:li></rdf:Seq></c:CameraProfiles></rdf:Description></rdf:RDF>';
    const external = process.env.SPEKTRALAB_LENS_TEST_LCP;
    const filename = external ? basename(external) : 'owned.lcp';
    await page.getByTestId('lens-profile-input').setInputFiles({ name: filename, mimeType: 'application/xml', buffer: external ? readFileSync(external) : Buffer.from(xml) });
    await expect(page.getByTestId('lens-profile-status')).toContainText(filename, { timeout: 40000 });
    await expect(page.getByTestId('lens-profile-status')).toContainText('Applied', { timeout: 40000 });
    if (process.env.SPEKTRALAB_LENS_TEST_PROFILE_JSON) {
      const profile = await page.evaluate(() => (window as unknown as { __spk: { sessionStore: { getState(): { sidecar: { decode: { lensProfile: unknown } } } } } }).__spk.sessionStore.getState().sidecar.decode.lensProfile);
      writeFileSync(process.env.SPEKTRALAB_LENS_TEST_PROFILE_JSON, JSON.stringify(profile));
    }
    await expect.poll(hash, { timeout: 40000 }).not.toBe(automatic);
    await page.getByTestId('lens-correction-source').selectOption('automatic');
    await expect.poll(hash, { timeout: 40000 }).toBe(automatic);
    await toggle.click();
    await expect.poll(hash, { timeout: 40000 }).toBe(before);
    expect(await recipe()).toBe(unchanged);
    await page.locator('.canvas-wrap').screenshot({ path: info.outputPath('native-lens-raw-canvas.png') });
    await page.screenshot({ path: info.outputPath('native-graphite-workspace.png') });
  } finally {
    await info.attach('native-preview-trace', { body: trace.join('\n'), contentType: 'text/plain' });
    child.kill();
  }
});
