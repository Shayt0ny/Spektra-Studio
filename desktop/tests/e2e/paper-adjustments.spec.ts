// Browser interaction evidence; native paper physics has separate engine tests.
import {expect,test,type Page} from '@playwright/test';
import type {sessionStore} from '../../src/state/session';

const recipe=(page:Page)=>page.evaluate(()=>(window as unknown as {__spk:{sessionStore:typeof sessionStore}}).__spk.sessionStore.getState().sidecar);
async function enter(page:Page,id:string,value:string){const input=page.getByTestId(id).locator('input');await input.fill(value);await input.press('Enter');}
async function open(page:Page){await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});}

test('paper development controls preserve preferences, reset and undo on the visible Enlarger rail',async({page})=>{
  await open(page);
  await expect(page.getByTestId('paper-contrast').locator('input')).toBeEnabled();
  await enter(page,'paper-contrast','1.30');await enter(page,'developer-exhaustion','.40');
  await expect.poll(async()=>(await recipe(page)).params.printContrast).toBe(1.3);
  await expect.poll(async()=>(await recipe(page)).params.developerExhaustion).toBe(.4);
  const disclosure=page.locator('[data-section=printProcess] .disclosure');
  if(await disclosure.getAttribute('aria-expanded')==='false')await disclosure.click();
  const effects=page.locator('[data-section=printProcess]').getByRole('switch',{name:'Print Effects',exact:true});
  await expect(effects).toBeChecked();
  await effects.click();await expect(effects).not.toBeChecked();await expect(page.getByTestId('paper-contrast').locator('input')).toBeDisabled();
  expect((await recipe(page)).params).toMatchObject({printContrast:1.3,developerExhaustion:.4});
  await effects.click();await expect(effects).toBeChecked();await expect(page.getByTestId('paper-contrast').locator('input')).toBeEnabled();
  await page.locator('[data-section=enlarger] .section-header button.icon-btn').click();
  await expect.poll(async()=>(await recipe(page)).params.printContrast).toBe(1);
  await expect.poll(async()=>(await recipe(page)).params.developerExhaustion).toBe(0);
  await page.keyboard.press('Control+z');
  await expect.poll(async()=>(await recipe(page)).params.printContrast).toBe(1.3);
  await expect.poll(async()=>(await recipe(page)).params.developerExhaustion).toBe(.4);
  await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  await page.screenshot({path:'../build/upstream-20261111/paper-development-browser.png'});
});

test('new metering choices and Post-Dev vignette range remain editable and survive a recipe reload',async({page})=>{
  await open(page);
  await page.getByRole('tab',{name:'Pre-Dev',exact:true}).click();
  for(const [method,label] of [['average','Average luminance'],['median','Median luminance']] as const){
    await page.getByTestId('metering').click();await page.getByRole('menuitem',{name:label,exact:true}).click();
    await expect.poll(async()=>(await recipe(page)).params.autoExposureMethod).toBe(method);
  }
  await page.getByRole('tab',{name:'Post-Dev',exact:true}).click();
  await enter(page,'vignette-amount','-60');await enter(page,'vignette-midpoint','35');
  await expect.poll(async()=>(await recipe(page)).adjustments.vignette).toEqual({amount:-60,midpoint:35});
  await expect.poll(()=>page.evaluate(()=>Object.values(localStorage).some(value=>value.includes('"midpoint":35')&&value.includes('"autoExposureMethod":"median"')))).toBe(true);
  await page.reload();await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  expect((await recipe(page)).adjustments.vignette).toEqual({amount:-60,midpoint:35});
  expect((await recipe(page)).params.autoExposureMethod).toBe('median');
});
