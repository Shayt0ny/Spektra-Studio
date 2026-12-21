import { expect, test } from '@playwright/test';
import type { sessionStore } from '../../src/state/session';

test('panel title dragging and menu movement persist per stage without editing the photograph', async ({ page }, info) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const recipe = () => page.evaluate(() => {
    const s = (window as unknown as { __spk: { sessionStore: typeof sessionStore } }).__spk.sessionStore.getState();
    return { params: s.sidecar.params, adjustments: s.sidecar.adjustments, decode: s.sidecar.decode, geometry: s.sidecar.geometry, undo: s.undo.length };
  });
  const before = await recipe();
  const stack = page.locator('[data-panel-group=preDev]');
  const ids = () => stack.locator('.panel-stack-item > section').evaluateAll(items => items.map(el => el.getAttribute('data-section')));
  await page.getByTestId('panel-layout').click();
  await page.getByRole('menuitem', { name: 'Collapse all panels', exact: true }).click();
  await stack.locator('[data-section=latitude] .reorder-title').dragTo(stack.locator('[data-section=camera] .reorder-title'));
  await expect.poll(async () => (await ids())[0]).toBe('latitude');
  await stack.locator('[data-section=latitude]').getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move panel down', exact: true }).click();
  await expect.poll(async () => (await ids())[1]).toBe('latitude');
  expect(await recipe()).toEqual(before);
  await page.reload();
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  expect((await ids()).slice(0, 2)).toEqual(['camera', 'latitude']);
  await page.getByText('Post-Dev', { exact: true }).click();
  await expect(page.locator('[data-panel-group=postDev] .panel-stack-item > section').first()).toHaveAttribute('data-section', 'exposure2');
  await page.getByText('Pre-Dev', { exact: true }).click();
  expect((await ids()).slice(0, 2)).toEqual(['camera', 'latitude']);
  await page.getByTestId('panel-layout').click();
  await page.getByRole('menuitem', { name: 'Restore default order', exact: true }).click();
  expect((await ids()).slice(0, 3)).toEqual(['camera', 'sceneAdaptation', 'latitude']);
  await page.getByTestId('panel-layout').click();
  await page.getByRole('menuitem', { name: 'Solo panels', exact: true }).click();
  if (await stack.locator('[data-section=camera] .disclosure').getAttribute('aria-expanded') === 'false') await stack.locator('[data-section=camera] .disclosure').click();
  await expect(page.getByTestId('film-exposure')).toBeVisible();
  await page.screenshot({ path: info.outputPath('panel-layout.png') });
});

test('solo panels survive stage switches and reload; expand all restores ordinary behavior', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await page.getByTestId('panel-layout').click();
  await page.getByRole('menuitem', { name: 'Solo panels', exact: true }).click();
  const bodies = () => page.locator('.panel-stack .section-body');
  await expect(bodies()).toHaveCount(1);
  await page.locator('[data-section=sceneAdaptation] .disclosure').click();
  await page.locator('[data-section=camera] .disclosure').click();
  await expect(bodies()).toHaveCount(1);
  await expect(page.getByTestId('film-exposure')).toBeVisible();
  await page.getByText('Post-Dev', { exact: true }).click();
  await expect(bodies()).toHaveCount(1);
  await page.locator('[data-section=wb2] .disclosure').click();
  await page.locator('[data-section=exposure2] .disclosure').click();
  await expect(bodies()).toHaveCount(1);
  await page.getByText('RAW tone', { exact: true }).click();
  await expect(bodies()).toHaveCount(1);
  await page.locator('[data-section=rawTone] .disclosure').click();
  await expect(bodies()).toHaveCount(1);
  await expect(page.getByTestId('raw-exposure')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  await expect(bodies()).toHaveCount(1);
  await expect(page.getByTestId('raw-exposure')).toBeVisible();
  await page.getByTestId('panel-layout').click();
  await page.getByRole('menuitem', { name: 'Expand all panels', exact: true }).click();
  await expect(bodies()).toHaveCount(6);
});

test('old or damaged saved order retains every current tool once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('ui2.settings', JSON.stringify({ language: 'english',
    panelOrder: { preDev: ['retired-panel', 'camera', 'camera', 9] } })));
  await page.goto('/?open=');
  const ids = await page.locator('[data-panel-group=preDev] .panel-stack-item > section').evaluateAll(items => items.map(el => el.getAttribute('data-section')));
  expect(ids).toEqual(['camera', 'sceneAdaptation', 'latitude', 'filmFormat', 'filmEffects', 'opticalDiffusion', 'upstream-diffusion','upstream-lens','upstream-leak','upstream-grain','sceneCurve','sceneWatermarks','sceneMasks','scenePlacement']);
});
