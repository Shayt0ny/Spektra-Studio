import {expect,test,type Page} from '@playwright/test';

async function openPaths(page:Page,paths:string[]){
  await page.evaluate(async paths=>{
    // @ts-expect-error Vite source module.
    const session=await import('/src/state/session.ts');await session.openPaths(paths);
  },paths);
  await expect(page.getByTestId('tier-badge')).toHaveText('full');
}
async function recipe(page:Page){
  return page.evaluate(async()=>{
    // @ts-expect-error Vite source module.
    const {sessionStore}=await import('/src/state/session.ts');const s=sessionStore.getState();
    return {selection:s.selection,sidecar:s.sidecar,paths:s.frames.map((f:{path:string})=>f.path)};
  });
}

test('a new-photo default applies once, and restoring factory leaves saved edits intact',async({page})=>{
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const initial=await recipe(page);
  await page.getByTestId('resource-tab-looks').click();
  await page.getByTestId('open-style-library').click();
  await page.getByRole('textbox',{name:'Search styles'}).fill('Quiet colour');
  await page.getByTestId('style-apply').click();
  await page.getByTestId('set-new-photo-default').click();
  await expect(page.getByTestId('new-photo-defaults')).toContainText('Quiet colour');
  await page.getByTestId('style-library').getByRole('button',{name:'Close',exact:true}).click();
  const first='/mock/new-default.NEF';await openPaths(page,[first]);
  const applied=await recipe(page);
  expect(applied.selection).toBe(first);expect(applied.sidecar.adjustments.saturation).toBe(-18);
  expect(applied.sidecar.adjustments.exposure).toBe(0);
  // Each mock photo has its own as-shot temperature. A default keeps that
  // photo's capture white balance instead of copying the first photo's value.
  expect(applied.sidecar.decode).toMatchObject({whiteBalance:'As Shot',lensCorrection:initial.sidecar.decode.lensCorrection,apply_camera_curve:initial.sidecar.decode.apply_camera_curve});
  expect(applied.sidecar.geometry).toEqual(initial.sidecar.geometry);
  await page.getByTestId('resource-tab-looks').click();
  await page.getByTestId('open-style-library').click();
  await page.getByTestId('restore-new-photo-default').click();
  await expect(page.getByTestId('new-photo-defaults')).toContainText('Factory settings');
  await page.getByTestId('style-library').getByRole('button',{name:'Close',exact:true}).click();
  await openPaths(page,['/mock/factory-default.NEF']);
  expect((await recipe(page)).sidecar.adjustments.saturation).toBe(initial.sidecar.adjustments.saturation);
  await openPaths(page,[first]);
  expect((await recipe(page)).sidecar.adjustments.saturation).toBe(-18);
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('store:Styles/library.json')!).newPhotoDefault)).toBeNull();
});

test('remove from application persists across folder reopening and explicit reimport restores edits',async({page})=>{
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full');
  const initial=await recipe(page),path=initial.selection as string;
  const saved=await page.evaluate(async path=>{
    // @ts-expect-error Vite source module.
    const {setAdjustments,flushSave}=await import('/src/state/session.ts');
    // @ts-expect-error Vite source module.
    const {libraryStore}=await import('/src/lighttable/library.ts');
    setAdjustments((a:object)=>({...a,contrast:17}));await flushSave();
    libraryStore.getState().updatePhoto(path,{rating:4,tags:['retain me']});await libraryStore.getState().flush();
    return localStorage.getItem('sidecar:'+path);
  },path);
  expect(saved).not.toBeNull();
  await page.locator('.thumb.open').click({button:'right'});
  await expect(page.getByTestId('remove-photos-from-view')).toContainText('keep original');
  await page.getByTestId('remove-photos-from-view').click();
  await expect.poll(async()=>(await recipe(page)).paths).not.toContain(path);
  expect((await recipe(page)).paths).toHaveLength(initial.paths.length-1);
  const removed=await page.evaluate(path=>({recipe:localStorage.getItem('sidecar:'+path),photo:JSON.parse(localStorage.getItem('store:Lighttable/library.json')!).photos[path]}),path);
  expect(removed.recipe).toBe(saved);expect(removed.photo).toMatchObject({excludedFromView:true,rating:4,tags:['retain me']});
  await page.evaluate(async()=>{
    // @ts-expect-error Vite source module.
    const {openFolder}=await import('/src/state/session.ts');await openFolder('/mock/Roll 01');
  });
  expect((await recipe(page)).paths).not.toContain(path);
  await page.reload();await expect(page.getByTestId('tier-badge')).toHaveText('full');
  expect((await recipe(page)).paths).not.toContain(path);
  await openPaths(page,[path]);
  expect((await recipe(page)).selection).toBe(path);expect((await recipe(page)).sidecar.adjustments.contrast).toBe(17);
  const restored=await page.evaluate(path=>JSON.parse(localStorage.getItem('store:Lighttable/library.json')!).photos[path],path);
  expect(restored.excludedFromView).toBeUndefined();expect(restored).toMatchObject({rating:4,tags:['retain me']});
});

test('capture information expands beside the histogram, and grade and optical controls are undoable',async({page},info)=>{
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full');
  // The mock host has no camera EXIF. Supply the already-cached metadata shape;
  // opening this disclosure must not initiate a new image decode.
  await page.evaluate(async()=>{
    // @ts-expect-error Vite source module.
    const {sessionStore}=await import('/src/state/session.ts');
    sessionStore.setState({metadata:{make:'SONY',model:'ILCE-7M3',lens:'FE 50mm F1.8',iso:800,shutter_s:1/125,aperture:2.8,focal_mm:50}});
  });
  const capture=page.getByTestId('capture-info');await expect(capture).not.toHaveAttribute('open');
  await expect(capture.locator('summary')).toContainText('ISO 800 · 1/125 s · f/2.8 · 50 mm');
  await capture.locator('summary').click();await expect(capture.locator('dl')).toContainText('SONY ILCE-7M3');
  await expect(capture.locator('dl')).toContainText('FE 50mm F1.8');await expect(capture.locator('dl')).toContainText('1800 × 1200');
  await page.getByTestId('film-list').locator('[data-stock="kodak_tri_x_400"]').click();
  await expect(page.getByTestId('paper-grade')).toContainText('2');
  await page.getByTestId('paper-grade').click();await page.getByRole('menuitem',{name:'00',exact:true}).click();
  expect((await recipe(page)).sidecar.params.paperGrade).toBe(-1);
  await page.keyboard.press('Control+z');await expect(page.getByTestId('paper-grade')).toContainText('2');
  await page.getByRole('tab',{name:'Pre-Dev',exact:true}).click();
  const optical=page.getByTestId('optical-diffusion-active');await optical.scrollIntoViewIfNeeded();
  await expect(optical).toHaveAttribute('aria-checked','false');await optical.click();
  await expect(optical).toHaveAttribute('aria-checked','true');
  const strength=page.getByTestId('optical-diffusion-strength').getByRole('textbox',{name:'Strength value'});
  await strength.fill('0.5');await strength.press('Enter');
  expect((await recipe(page)).sidecar.params.diffusionStrength).toBe(.5);
  await page.keyboard.press('Control+z');
  expect((await recipe(page)).sidecar.params.diffusionStrength).toBe(.25);
  await page.keyboard.press('Control+z');await expect(optical).toHaveAttribute('aria-checked','false');
  await expect(page.getByTestId('reset-opticalDiffusion')).toBeDisabled();
  await page.screenshot({path:info.outputPath('capture-grade-optical.png')});
});
