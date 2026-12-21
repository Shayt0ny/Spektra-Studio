import {expect,test} from '@playwright/test';

for(const scale of [100,115,130])test(`Chinese spatial-detail controls fit at ${scale}%`,async({page},info)=>{
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  await page.evaluate(scale=>{const settings=(window as unknown as {__spk:{settingsStore:{getState():{set(k:string,v:unknown):void}}}}).__spk.settingsStore.getState();settings.set('language','simplifiedChinese');settings.set('interfaceScale',scale);},scale);
  await page.getByTestId('film-list').locator('[data-stock="research_double_x_5222"]').click();
  const film=page.locator('[data-section="materialDetail"]');await film.locator('.disclosure').click();
  await expect(page.getByTestId('material-detail-mtf')).toBeVisible();
  expect(await film.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await page.getByTestId('film-list').locator('[data-stock="research_polaroid_600_legacy"]').click();
  const paper=page.locator('[data-section="instantPaper"]');await paper.scrollIntoViewIfNeeded();
  await expect(page.getByTestId('instant-mtf')).toBeVisible();await expect(page.getByTestId('instant-border')).toBeVisible();
  expect(await paper.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await paper.locator('button').evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth))).toBe(true);
  await page.getByTestId('instant-resolution').click();await page.getByRole('menuitem',{name:'800 px',exact:true}).click();
  await page.getByTestId('instant-border').click();await page.getByTestId('instant-mtf').click();
  await page.screenshot({path:info.outputPath(`instant-detail-zh-${scale}.png`)});
});
