import { expect, test } from '@playwright/test';

test('adaptive scene fit is explicit, keeps effects and undoes as one edit', async ({ page }, info) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 25000 });
  await page.getByRole('tab', { name: 'Pre-Dev', exact: true }).click();
  await page.evaluate(async () => {
    // A coherent fixture supplies the same shape as the real native probe.
    // The generic layout mock deliberately has a range outside the fit limits.
    // @ts-expect-error Vite source module.
    const { host } = await import('/src/host/client.ts');
    const original = host().sceneLatitude.bind(host());
    host().sceneLatitude = async (...args: unknown[]) => {
      const r = await original(...args);
      r.fit.highlight.scene_extreme_ev = 1;
      r.fit.shadow.scene_extreme_ev = -4;
      return r;
    };
  });
  const snapshot = () => page.evaluate(() => (window as unknown as { __spk: { sessionStore: { getState(): { sidecar: unknown } } } }).__spk.sessionStore.getState().sidecar);
  const before = await snapshot() as { params: Record<string, unknown>; decode: unknown; adjustments: unknown; geometry: unknown };
  await expect(page.getByTestId('adapt-scene')).toBeEnabled();
  await page.getByTestId('adapt-scene').click();
  await expect(page.getByTestId('scene-adaptation-status')).toContainText('Adapted:');
  const after = await snapshot() as typeof before;
  expect(after.params.filmStock).toEqual(before.params.filmStock);expect(after.params.printStock).toEqual(before.params.printStock);
  expect(after.params.effects).toEqual(before.params.effects);expect(after.params.scannerUnsharpAmount).toEqual(before.params.scannerUnsharpAmount);
  expect(after.decode).toEqual(before.decode);expect(after.adjustments).toEqual(before.adjustments);expect(after.geometry).toEqual(before.geometry);
  await page.keyboard.press('Control+z');
  expect((await snapshot() as typeof before).params).toEqual(before.params);
  await expect(page.getByTestId('scene-adaptation-status')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('adaptive-scene-panel.png') });
});
