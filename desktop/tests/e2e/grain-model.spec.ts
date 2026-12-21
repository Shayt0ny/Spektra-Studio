import { expect, test } from '@playwright/test';

test('only the existing grain controls are exposed', async ({ page }) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 25000 });
  await page.getByRole('tab', { name: 'Pre-Dev', exact: true }).click();
  await expect(page.getByTestId('grain-model')).toHaveCount(0);
  await expect(page.getByTestId('grain-blur')).toContainText('Density diffusion');
  await page.getByTestId('grain-toggle').click();
  await expect(page.getByTestId('grain-blur')).toHaveClass(/disabled/);
});
