import {expect,test} from '@playwright/test';
for(const language of ['english','simplifiedChinese'])for(const scale of [100,130])test(`help bubbles preserve rail layout: ${language} ${scale}%`,async({page},info)=>{
  await page.setViewportSize({width:1100,height:680});
  await page.addInitScript(({language,scale})=>localStorage.setItem('ui2.settings',JSON.stringify({language,interfaceScale:scale})),{language,scale});
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.stack??e.message));
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  await page.getByRole('tab',{name:language==='english'?'Post-Dev':'显影后',exact:true}).click();
  const section=page.locator('[data-section=exposure2]'),button=section.locator('.section-help-slot button');
  await section.scrollIntoViewIfNeeded();await expect(button).toBeVisible();
  const rects=()=>section.evaluate(el=>Array.from(el.querySelectorAll('.section-header,.section-body,.scrub-slider,.row')).map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];}));
  const before=await rects();
  await button.focus();await expect(page.locator('.help-bubble')).toBeVisible();
  await button.click();const bubble=page.locator('.help-bubble');
  expect(await bubble.evaluate(el=>!!el.closest('.rail'))).toBe(false);
  const box=await bubble.boundingBox();expect(box).not.toBeNull();expect(box!.x).toBeGreaterThanOrEqual(10);expect(box!.x+box!.width).toBeLessThanOrEqual(1090);expect(box!.y+box!.height).toBeLessThanOrEqual(670);
  expect(await rects()).toEqual(before);
  await page.screenshot({path:info.outputPath(`help-${language}-${scale}.png`)});
  await page.keyboard.press('Escape');await expect(bubble).toHaveCount(0);expect(await rects()).toEqual(before);
  // Conditional explanation updates (RAW's log curve guide) must never add
  // a paragraph/row in the control body; every section reserves the same slot.
  const overflow=await page.locator('.rail .section').evaluateAll(nodes=>nodes.filter(el=>el.getBoundingClientRect().width>0&&el.scrollWidth>el.clientWidth+1).map(el=>el.getAttribute('data-section')));
  expect(overflow).toEqual([]);
  await page.getByTestId('export-button').click();
  const format=page.locator('[data-section=exp-format]');await format.scrollIntoViewIfNeeded();
  const formatBefore=await format.boundingBox();await format.locator('.section-help-slot button').click();await expect(page.locator('.help-bubble')).toBeVisible();
  expect(await format.boundingBox()).toEqual(formatBefore);await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});
