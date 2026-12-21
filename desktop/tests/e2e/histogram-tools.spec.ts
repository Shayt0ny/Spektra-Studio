import { expect, test } from '@playwright/test';
import type { SessionState } from '../../src/state/session';
type TestWindow = Window & { __spk: { sessionStore: { getState(): SessionState } } };

test('histogram drag changes only Post-Dev and makes one reversible history step', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 20000 });
  const before = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts');
    const s = sessionStore.getState();
    return { params: JSON.stringify(s.sidecar.params), decode: JSON.stringify(s.sidecar.decode), exposure: s.sidecar.adjustments.exposure, undo: s.undo.length };
  });
  const box = (await page.getByTestId('histogram-drag').boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * .625, box.y + box.height * .5, { steps: 6 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts'); return sessionStore.getState().sidecar.adjustments.exposure;
  })).toBeCloseTo(before.exposure + .5, 1);
  const after = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts'); const s = sessionStore.getState();
    return { params: JSON.stringify(s.sidecar.params), decode: JSON.stringify(s.sidecar.decode), undo: s.undo.length };
  });
  expect(after).toEqual({ params: before.params, decode: before.decode, undo: before.undo + 1 });
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts'); return sessionStore.getState().sidecar.adjustments.exposure;
  })).toBe(before.exposure);
});

test('clipping overlays follow transformed display pixels and never contaminate output readback', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { GLRenderer } = await import('/src/canvas/glRenderer.ts');
    // @ts-expect-error Vite source module.
    const { ADJUSTMENTS_DEFAULT } = await import('/src/shared/adjustments.ts');
    // @ts-expect-error Vite source module.
    const { GEOMETRY_DEFAULT } = await import('/src/shared/geometry.ts');
    const size = { width: 16, height: 16 }, data = new Uint8Array(16 * 16 * 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const at = (y * 16 + x) * 4, code = x < 8 ? 0 : 255;
      data[at] = data[at + 1] = data[at + 2] = code; data[at + 3] = 255;
    }
    const canvas = new OffscreenCanvas(16,16), context = canvas.getContext('webgl2')!;
    Object.defineProperty(context, 'drawingBufferStorage', { value: undefined });
    const renderer = new GLRenderer(canvas);
    try {
      renderer.setImage({ ...size, data, format: 'rgba8', colorSpace: 'sRGB' });
      const state = { viewport: size, offset: { x: 0, y: 0 }, outSize: size, sourceSize: size,
        display: { ...GEOMETRY_DEFAULT, crop: { x: .1, y: .1, width: .8, height: .8 }, quarterTurns: 1, flipH: true },
        editingCrop: null, adjustments: ADJUSTMENTS_DEFAULT, compare: 0, split: .5, surround: 0, clipping: 3 };
      renderer.draw(state);
      const screen = new Uint8Array(data.length), gl = renderer.gl;
      gl.readPixels(0,0,16,16,gl.RGBA,gl.UNSIGNED_BYTE,screen);
      let red = 0, blue = 0;
      for (let i = 0; i < screen.length; i += 4) {
        if (screen[i]! > 240 && screen[i+1]! < 80 && screen[i+2]! < 80) red++;
        if (screen[i]! < 80 && screen[i+1]! < 80 && screen[i+2]! > 240) blue++;
      }
      const overlayReadback = renderer.renderOutput(state,16,16);
      const plainReadback = renderer.renderOutput({ ...state, clipping: 0 },16,16);
      return { red, blue, same: overlayReadback!.every((value: number,index: number) => value === plainReadback![index]), error: gl.getError() };
    } finally { renderer.dispose(); }
  });
  expect(result.error).toBe(0);
  expect(result.red).toBeGreaterThan(60);
  expect(result.blue).toBeGreaterThan(60);
  expect(result.same).toBe(true);
});

test('RAW histogram adjusts RAW tone without changing Post-Dev, materials or capture white balance', async ({ page }) => {
  await page.goto('/?open='); await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await page.getByRole('tab', { name: 'RAW tone', exact: true }).click();
  await expect(page.getByTestId('right-rail')).toContainText('Histogram · RAW');
  await expect(page.getByTestId('histogram-drag')).toHaveAttribute('aria-disabled', 'false');
  const before = await page.evaluate(() => {
    const s = (window as unknown as TestWindow).__spk.sessionStore.getState(); return { params: s.sidecar.params, grade: s.sidecar.adjustments, decode: s.sidecar.decode, undo: s.undo.length };
  });
  const box = (await page.getByTestId('histogram-drag').boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * .625, box.y + box.height * .5, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__spk.sessionStore.getState().sidecar.decode.rawTone?.exposure)).toBeCloseTo((before.decode.rawTone?.exposure ?? 0) + .5, 1);
  const after = await page.evaluate(() => { const s = (window as unknown as TestWindow).__spk.sessionStore.getState(); return { params: s.sidecar.params, grade: s.sidecar.adjustments, decode: s.sidecar.decode, undo: s.undo.length }; });
  expect(after.params).toEqual(before.params); expect(after.grade).toEqual(before.grade); expect(after.decode.whiteBalance).toEqual(before.decode.whiteBalance); expect(after.undo).toBe(before.undo + 1);
  await page.keyboard.press('Control+z');
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__spk.sessionStore.getState().sidecar.decode.rawTone?.exposure ?? 0)).toBe(before.decode.rawTone?.exposure ?? 0);
  await page.getByRole('tab', { name: 'Post-Dev', exact: true }).click();
  await expect(page.getByTestId('right-rail')).toContainText('Histogram · Post-Dev');
});

test('editor selection flags agree with catalogue and review while typing leaves flags unchanged', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 20000 });
  const before = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts');
    const s = sessionStore.getState();
    return { path: s.selection, picked: s.picked, sidecar: JSON.stringify(s.sidecar), undo: s.undo.length };
  });
  await page.keyboard.press('p');
  await expect(page.locator('.thumb.open [data-testid=photo-selection-flag]')).toHaveAttribute('aria-label', /Keep|保留/);
  const after = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts');
    // @ts-expect-error Vite source module.
    const { libraryStore } = await import('/src/lighttable/library.ts');
    // @ts-expect-error Vite source module.
    const { lighttableStore, reviewKey } = await import('/src/lighttable/review.ts');
    const s = sessionStore.getState();
    await lighttableStore.getState().start(s.frames,s.selection);
    const file = s.frames.find((f: {path:string}) => f.path === s.selection);
    return { decision: libraryStore.getState().photos[s.selection].decision,
      mark: lighttableStore.getState().marks[reviewKey(file)], picked: s.picked, sidecar: JSON.stringify(s.sidecar), undo: s.undo.length };
  });
  expect(after).toMatchObject({ decision: 'keep', mark: 'keep', picked: before.picked, sidecar: before.sidecar, undo: before.undo });
  await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { lighttableStore } = await import('/src/lighttable/review.ts');
    await lighttableStore.getState().close();
    const field = document.createElement('input'); field.id = 'flag-typing'; document.body.append(field); field.focus();
  });
  await page.keyboard.type('xup');
  await expect(page.locator('#flag-typing')).toHaveValue('xup');
  await expect(page.locator('.thumb.open [data-testid=photo-selection-flag]')).toHaveAttribute('aria-label', /Keep|保留/);
  await page.locator('#flag-typing').evaluate(node => node.remove());
  await page.keyboard.press('u');
  await expect(page.locator('.thumb.open [data-testid=photo-selection-flag]')).toHaveCount(0);
});

test('export browsing uses cached blobs and blocks catalogue and render work', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 20000 });
  const result = await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts');
    // @ts-expect-error Vite source module.
    const { reviewLoader } = await import('/src/lighttable/loader.ts');
    // @ts-expect-error Vite source module.
    const { thumbs } = await import('/src/state/thumbs.ts');
    // @ts-expect-error Vite source module.
    const { host } = await import('/src/host/client.ts');
    const file = sessionStore.getState().frames[0], canvas = new OffscreenCanvas(8,8), ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#123456'; ctx.fillRect(0,0,8,8);
    thumbs.setPrint(file.path, URL.createObjectURL(await canvas.convertToBlob()));
    sessionStore.setState({ batchExporting: true, exportOpen: false });
    const worker = host(), thumbnail = worker.thumbnail, request = worker.transport.request; let calls = 0;
    worker.thumbnail = async () => { calls++; throw new Error('forbidden thumbnail'); };
    worker.transport.request = async () => { calls++; throw new Error('forbidden host call'); };
    try {
      const loader = reviewLoader(), image = await loader.load(file,32,true,new AbortController().signal);
      const kind = image.kind; image.bitmap.close();
      let missing = '';
      try { await loader.load({ ...file, path: 'D:/not-cached.png' },32,false,new AbortController().signal); } catch(error) { missing = String(error); }
      return { calls, kind, missing };
    } finally { worker.thumbnail = thumbnail; worker.transport.request = request; }
  });
  expect(result).toMatchObject({ calls: 0, kind: 'developed' });
  expect(result.missing).toMatch(/cached|缓存/);
  await page.getByTestId('lighttable-button').click();
  await expect(page.getByTestId('export-cached-browsing')).toBeVisible();
  await expect(page.getByTestId('lt-mark-reject')).toBeDisabled();
  await expect(page.getByTestId('lt-edit')).toBeDisabled();
  await page.getByTestId('lt-mode-library').click();
  await expect(page.getByRole('button', { name: /Analyze this range|分析当前范围/ })).toBeDisabled();
  await page.getByTestId('lt-close').click();
  await expect(page.getByTestId('lighttable')).toHaveCount(0);
  await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { sessionStore } = await import('/src/state/session.ts'); sessionStore.setState({ batchExporting: false });
  });
});
