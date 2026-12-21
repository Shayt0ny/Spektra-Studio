import { expect, test } from '@playwright/test';

test('test materials carry red badges and creator notices in the normal selectors', async ({ page }, info) => {
  await page.goto('/?open=');
  await expect(page.getByTestId('tier-badge')).toHaveText('full', {timeout:25000});
  const films=page.getByTestId('film-list'), papers=page.getByTestId('paper-list');
  const dx=films.locator('[data-stock="research_double_x_5222"]');
  await expect(dx.getByTestId('research-badge')).toHaveText('TEST');
  await expect(dx.locator('.cine-pill')).toHaveText('CINE');
  await expect(dx.getByTestId('research-badge')).toHaveCSS('color','rgb(240, 120, 128)');
  await dx.click();
  await expect(page.locator('[data-section="film"]').getByTestId('research-credit')).toContainText('Shayt0ny created · Test version, unofficial filter');
  await papers.locator('[data-stock="ilford_multigrade_iv_rc"]').click();
  await expect(papers).not.toContainText(/Warmtone|ART 300/);
  await films.locator('[data-stock="research_phoenix_200_gen1"]').click();
  await papers.locator('[data-stock="research_fujicolor_maxima"]').click();
  await expect(page.locator('[data-section="print"]').getByTestId('research-credit')).toContainText('Shayt0ny');
  await films.locator('[data-stock="research_double_x_5222"]').click();
  await expect(page.locator('[data-section="print"]').getByTestId('research-credit')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(papers.locator('[data-stock="research_fujicolor_maxima"]')).toHaveAttribute('aria-selected','true');
  await page.evaluate(()=>{(window as unknown as {__spk:{settingsStore:{getState():{set(k:string,v:unknown):void}}}}).__spk.settingsStore.getState().set('language','simplifiedChinese');});
  await films.locator('[data-stock="research_polaroid_600_legacy"]').click();
  await expect(page.locator('[data-section="film"]').getByTestId('research-credit')).toContainText('Shayt0ny 创建 · 测试版，非正式版滤镜');
  await expect(films.locator('[data-stock="research_polaroid_600_legacy"]').getByTestId('research-badge')).toHaveText('测试版');
  await page.locator('[data-section="film"]').getByTestId('research-credit').scrollIntoViewIfNeeded();
  await page.screenshot({path:info.outputPath('research-labels-zh.png')});
});
