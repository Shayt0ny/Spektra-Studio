import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { sessionStore } from '../../src/state/session';
const edits = (page: Page) => page.evaluate(() => {
  const s = (window as unknown as { __spk: { sessionStore: typeof sessionStore } }).__spk.sessionStore.getState();
  return { sidecar: s.sidecar, undo: s.undo.length };
});
test('camera reference is explicit, persists as a saved reference and keeps film compensation independent', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const film = page.getByTestId('film-exposure').locator('input');
  await film.fill('0.4'); await film.press('Enter');
  const match = page.getByTestId('match-camera-brightness');
  await expect(match).toBeEnabled({ timeout: 25000 });
  const before = await edits(page);
  await match.click();
  await expect(page.getByTestId('camera-brightness-reference')).toHaveAttribute('data-state', 'camera-preview');
  const applied = await edits(page);
  expect(applied.sidecar.params).toEqual({ ...before.sidecar.params, autoExposure: false, exposureBaselineEV: .75 });
  expect(applied.sidecar.decode).toEqual(before.sidecar.decode);
  expect(applied.sidecar.adjustments).toEqual(before.sidecar.adjustments);
  await expect(film).toHaveValue('+0.4');
  await page.keyboard.press('Control+z');
  expect((await edits(page)).sidecar.params).toEqual(before.sidecar.params);
  expect((await edits(page)).sidecar.cameraExposure).toBeUndefined();
  await page.keyboard.press('Control+Shift+z');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some(v => v.includes('"mode":"camera-preview"')))).toBe(true);
  await page.reload(); await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await expect(page.getByTestId('camera-brightness-reference')).toHaveAttribute('data-state', 'stored-reference');
  expect((await edits(page)).sidecar.params).toMatchObject({ autoExposure: false, exposureBaselineEV: .75, exposureCompensationEV: .4 });
  await page.getByText('Manual input baseline', { exact: true }).click();
  const baseline = page.getByTestId('manual-input-baseline').locator('input');
  await baseline.fill('1.5'); await baseline.press('Enter');
  expect((await edits(page)).sidecar.params).toMatchObject({ autoExposure: false, exposureBaselineEV: 1.5, exposureCompensationEV: .4 });
  expect((await edits(page)).sidecar.cameraExposure?.mode).toBe('custom');
  await page.keyboard.press('Control+z');
  await page.evaluate(async () => {
    // @ts-expect-error Vite source module.
    const { setDecode } = await import('/src/state/session.ts');
    setDecode((d: object) => ({ ...d, whiteBalance: 'Custom', temperature: 4300, tint: 0 }));
  });
  await expect(page.getByTestId('camera-brightness-reference')).toHaveAttribute('data-state', 'stale');
  expect((await edits(page)).sidecar.params.exposureBaselineEV).toBe(.75);
});
test('a missing embedded camera JPEG shows the refusal and leaves all photo edits intact', async ({ page }) => {
  await page.goto('/?open=&cameraReference=missing');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const match = page.getByTestId('match-camera-brightness');
  await expect(match).toBeEnabled({ timeout: 25000 });
  const before = await edits(page);
  await match.click();
  await expect(page.getByTestId('camera-brightness-status')).toContainText('no usable embedded camera JPEG');
  expect(await edits(page)).toEqual(before);
});
