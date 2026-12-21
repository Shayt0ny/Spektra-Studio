import { test,expect,type Page } from '@playwright/test';
import type { SessionState } from '../../src/state/session';
const state=(page:Page)=>page.evaluate(()=>(window as unknown as {__spk:{sessionStore:{getState():SessionState}}}).__spk.sessionStore.getState());
async function open(page:Page){await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});}
async function value(page:Page,id:string,v:string){const field=page.getByTestId(id).locator('input');await field.fill(v);await field.press('Enter');}
async function post(page:Page){await page.getByTestId('right-rail').getByRole('tab').filter({hasText:'Post-Dev'}).click();}
test('photo recipes survive switching and restart; optional cast is off and trial stays separate',async({page})=>{
  await open(page);await post(page);
  await expect(page.getByTestId('left-rail')).not.toContainText('5219 scan trial');
  const stocks=(await state(page)).sidecar.params;
  await value(page,'adj-shadows','45');await value(page,'adj-vibrance','20');await value(page,'adj-blackPoint','15');
  await page.getByRole('button',{name:'Cast removal',exact:true}).click();
  const toggle=page.getByRole('switch',{name:'Enable correction',exact:true});await expect(toggle).toHaveAttribute('aria-checked','false');
  await toggle.click();await value(page,'cast-blue','0.08');await value(page,'cast-strength','70');
  await page.getByRole('tab',{name:'RAW tone',exact:true}).click();await value(page,'raw-vibrance','25');
  await value(page,'raw-shadows','30');await value(page,'raw-wb-temperature','4300');await post(page);
  const expected=(await state(page)).sidecar;
  expect(expected.params).toEqual(stocks);expect(expected.adjustments.blackPoint).toBe(-15);
  await page.locator('.thumb').nth(1).click();await expect(page.getByTestId('tier-badge')).toHaveText('full');
  expect((await state(page)).sidecar.adjustments.shadows).toBe(0);
  await page.locator('.thumb').first().click();await expect.poll(async()=>(await state(page)).sidecar.adjustments.shadows).toBe(45);
  await page.reload();await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  const restored=await state(page);expect(restored.sidecar.adjustments).toEqual(expected.adjustments);expect(restored.sidecar.decode).toEqual(expected.decode);expect(restored.undo.length).toBeGreaterThan(0);
  await page.screenshot({path:test.info().outputPath('post-development-controls.png')});
});
test('turning recipe memory off retains session edits without replacing saved work',async({page})=>{
  await open(page);await post(page);await value(page,'adj-shadows','35');
  await page.locator('.thumb').nth(1).click();await page.locator('.thumb').first().click();
  await page.keyboard.press('Control+,');const dialog=page.getByTestId('settings');
  await dialog.getByRole('switch',{name:'Remember edits for each photo',exact:true}).click();await page.keyboard.press('Escape');
  await value(page,'adj-shadows','80');await page.locator('.thumb').nth(1).click();await page.locator('.thumb').first().click();
  expect((await state(page)).sidecar.adjustments.shadows).toBe(80);
  await page.reload();await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  expect((await state(page)).sidecar.adjustments.shadows).toBe(35);
});
test('editor, strip and library share persistent ratings and custom tags with usable nested menus',async({page})=>{
  await open(page);const selected=(await state(page)).selection;
  await page.getByTestId('canvas').click({button:'right'});
  await page.getByRole('menuitem',{name:/^Rating/}).hover();
  await page.getByRole('menuitem',{name:'★★★★',exact:true}).click();
  await expect(page.locator('.thumb').first().getByLabel('4 stars')).toBeVisible();
  await page.locator('.thumb').first().click({button:'right'});await page.getByRole('menuitem',{name:'Edit custom tags…',exact:true}).click();
  const tags=page.getByRole('dialog',{name:'Custom tags',exact:true});await expect(tags).toBeVisible();
  await tags.getByRole('textbox',{name:'Custom tags',exact:true}).fill('travel, 自定义, travel');
  await tags.getByRole('button',{name:'Save tags',exact:true}).click();
  expect((await state(page)).selection).toBe(selected);
  await page.getByTestId('lighttable-button').click();await page.getByTestId('lt-mode-library').click();
  await page.getByTestId('lt-filter-rating').selectOption('4');await expect(page.getByTestId('lt-library-card')).toHaveCount(1);
  await page.getByRole('textbox',{name:'Search photos and tags'}).fill('自定义');await expect(page.getByTestId('lt-library-card')).toHaveCount(1);
  await page.getByTestId('lt-library-card').click({button:'right'});await page.getByRole('menuitem',{name:'Edit custom tags…',exact:true}).click();
  await expect(tags).toBeVisible();await expect(tags.getByRole('textbox')).toHaveValue('travel, 自定义');
  await tags.getByRole('textbox').fill('travel, 自定义, library');await tags.getByRole('button',{name:'Save tags',exact:true}).click();
  await page.screenshot({path:test.info().outputPath('rating-tags-library.png')});
  await page.getByTestId('lt-close').click();await page.reload();await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  await expect(page.locator('.thumb').first().getByLabel('4 stars')).toBeVisible();
  await page.locator('.thumb').first().click({button:'right'});await page.getByRole('menuitem',{name:'Edit custom tags…',exact:true}).click();
  await expect(tags.getByRole('textbox')).toHaveValue('travel, 自定义, library');
});
