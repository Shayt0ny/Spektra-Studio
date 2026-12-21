import { expect, test } from '@playwright/test';
import type { sessionStore } from '../../src/state/session';

for (const view of [
  { width: 1600, height: 960, language: 'english', scale: 115 },
  { width: 1440, height: 900, language: 'simplifiedChinese', scale: 115 },
  { width: 1280, height: 800, language: 'simplifiedChinese', scale: 130 },
]) test(`studio workspace ${view.width} ${view.language} ${view.scale}%`, async ({ page }, info) => {
  await page.setViewportSize(view);
  await page.addInitScript(({ language, scale }) => localStorage.setItem('ui2.settings', JSON.stringify({ language, interfaceScale: scale })), view);
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const before = await page.evaluate(() => {
    const s = (window as unknown as { __spk: { sessionStore: typeof sessionStore } }).__spk.sessionStore.getState();
    return { selection: s.selection, params: s.sidecar.params, adjustments: s.sidecar.adjustments, undo: s.undo.length };
  });
  await expect(page.getByTestId('film-list')).toBeVisible();
  await expect.poll(() => page.getByTestId('film-list').evaluate(box => {
    const row = box.querySelector('[aria-selected=true]');
    if (!row) return false;
    const b = box.getBoundingClientRect(), r = row.getBoundingClientRect();
    return r.top >= b.top - 1 && r.bottom <= b.bottom + 1;
  })).toBe(true);
  await expect(page.getByTestId('edit-history')).toBeHidden();
  await page.getByTestId('resource-tab-history').click();
  await expect(page.getByTestId('edit-history')).toBeVisible();
  await expect(page.getByTestId('film-list')).toBeHidden();
  await page.getByTestId('resource-tab-looks').click();
  await expect(page.getByTestId('open-style-library')).toBeVisible();
  await page.getByTestId('resource-tab-materials').click();
  expect(await page.evaluate(() => {
    const s = (window as unknown as { __spk: { sessionStore: typeof sessionStore } }).__spk.sessionStore.getState();
    return { selection: s.selection, params: s.sidecar.params, adjustments: s.sidecar.adjustments, undo: s.undo.length };
  })).toEqual(before);
  const layout = await page.evaluate(() => {
    const centre = document.querySelector('.centre')!.getBoundingClientRect();
    const histogram = document.querySelector('[data-section=histogramTools]')!.getBoundingClientRect();
    const bounds = Array.from(document.querySelectorAll('.topbar-controls > .topbar-group')).map(el => el.getBoundingClientRect());
    const rails = Array.from(document.querySelectorAll('.rail-scroll')).map(el => ({ client: el.clientWidth, scroll: el.scrollWidth }));
    return { mainWidth: centre.width, histogramHeight: histogram.height,
      overflow: bounds.some(b => b.left < centre.left - 1 || b.right > centre.right + 1), rails };
  });
  expect(layout.mainWidth).toBeGreaterThan(view.width * .5);
  expect(layout.histogramHeight).toBeLessThan(250);
  expect(layout.overflow).toBe(false);
  expect(layout.rails.every(r => r.scroll <= r.client + 1)).toBe(true);
  await expect(page.getByTestId('histogram')).toBeHidden();
  await page.locator('[data-section=histogramTools] .disclosure').click();
  await expect(page.getByTestId('histogram')).toBeVisible();
  await page.locator('[data-section=histogramTools] .disclosure').click();
  await expect(page.getByTestId('histogram')).toBeHidden();
  await page.screenshot({ path: info.outputPath('studio-predev.png') });
  await page.getByRole('tab', { name: view.language === 'english' ? 'Post-Dev' : '显影后', exact: true }).click();
  await expect(page.locator('[data-panel-group=postDev] .panel-stack-item > section').first()).toHaveAttribute('data-section', 'exposure2');
  await page.screenshot({ path: info.outputPath('studio-finish.png') });
  await page.reload();
  await expect(page.getByTestId('resource-tab-materials')).toHaveAttribute('aria-selected', 'true');
});

test('RAW format import excludes selected companion JPEGs and remembers the choice', async ({ page }) => {
  await page.goto('/');
  const paths = ['/mock/Roll 01/DSC_0001.NEF', '/mock/Roll 01/DSC_0002.NEF', '/mock/Roll 01/IMG_0006.CR3'];
  await page.evaluate(p => (window as unknown as { __spkDropPaths: (paths: string[]) => void }).__spkDropPaths(p), [...paths, '/mock/Roll 01/companion.JPG']);
  await page.getByTestId('drop-import-format').selectOption('raw');
  await expect(page.getByTestId('drop-import-list')).not.toContainText('companion.JPG');
  await page.getByTestId('drop-import-confirm').click();
  await expect(page.getByTestId('drop-import')).toHaveCount(0);
  await expect(page.locator('.filmstrip .thumb')).toHaveCount(3);
  await page.reload();
  await page.evaluate(p => (window as unknown as { __spkDropPaths: (paths: string[]) => void }).__spkDropPaths(p), ['/mock/Roll 01/companion.JPG']);
  await expect(page.getByTestId('drop-import-format')).toHaveValue('raw');
  await expect(page.getByTestId('drop-import-confirm')).toBeDisabled();
  await page.getByTestId('drop-import-format').selectOption('all');
  await expect(page.getByTestId('drop-import-confirm')).toBeEnabled();
  await page.getByTestId('drop-import-cancel').click();
});

test('folder import shares the selector and cancellation keeps the current workspace', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const names = await page.locator('.filmstrip .thumb').allTextContents();
  await page.getByTestId('import-options').click();
  await page.getByRole('menuitem', { name: 'Choose folder…', exact: true }).click();
  await expect(page.getByTestId('drop-import')).toBeVisible();
  await expect(page.getByTestId('drop-import-list').locator('input')).toHaveCount(8);
  await page.getByTestId('drop-import-format').selectOption('raw');
  await page.getByTestId('drop-import-cancel').click();
  expect(await page.locator('.filmstrip .thumb').allTextContents()).toEqual(names);
});
