import { expect, test } from '@playwright/test';

for (const language of ['english', 'simplifiedChinese']) for (const scale of [100, 115, 130]) {
  test(`material rail is searchable and fits ${language} at ${scale}%`, async ({ page }, info) => {
    await page.goto('/?open=');
    await expect(page.getByTestId('tier-badge')).toHaveText('full', { timeout: 25000 });
    await page.evaluate(({language,scale}) => {
      const settings=(window as unknown as {__spk:{settingsStore:{getState():{set(k:string,v:unknown):void}}}}).__spk.settingsStore.getState();
      settings.set('language',language);settings.set('interfaceScale',scale);
    },{language,scale});
    const filmList = page.getByTestId('film-list');
    await expect(filmList.locator('.stock-photo canvas:visible').first()).toBeVisible({ timeout: 10000 });
    expect(await filmList.locator('.stock-photo canvas').count()).toBeLessThan(await filmList.getByRole('option').count());
    const before=await page.evaluate(()=>JSON.stringify((window as unknown as {__spk:{sessionStore:{getState():{sidecar:unknown}}}}).__spk.sessionStore.getState().sidecar));
    const filmSearch=page.getByRole('searchbox',{name: language==='english'?'Search film':'搜索胶片'});
    await filmSearch.fill('Ortho');
    // The upstream catalogue now supplies a production Ortho alongside the
    // separately attributed research study. Search must retain both.
    await expect(page.getByTestId('film-list').getByRole('option')).toHaveCount(2);
    await expect(page.getByTestId('film-list').locator('[data-stock=ilford_ortho_plus_80]')).toHaveCount(1);
    await expect(page.getByTestId('film-list').locator('[data-stock=research_ilford_ortho_plus_80]')).toHaveCount(1);
    await expect(page.getByTestId('film-list').getByTestId('research-badge')).toBeVisible();
    await filmSearch.fill('no-stock-with-this-name');
    await expect(page.getByTestId('film-list').getByRole('option')).toHaveCount(0);
    await filmSearch.fill('');await filmSearch.blur();
    expect(await page.evaluate(()=>JSON.stringify((window as unknown as {__spk:{sessionStore:{getState():{sidecar:unknown}}}}).__spk.sessionStore.getState().sidecar))).toBe(before);
    for (const id of ['film-list','paper-list']) {
      const list=page.getByTestId(id);
      expect(await list.evaluate(el=>el.clientHeight<300&&el.scrollHeight>el.clientHeight&&el.scrollWidth<=el.clientWidth)).toBe(true);
      const summary=page.getByTestId(`${id}-current`);
      expect(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    await expect(page.locator('[data-section="printProcess"] .disclosure')).toHaveAttribute('aria-expanded','false');
    await expect(page.locator('[data-section="clipboard"] .disclosure')).toHaveAttribute('aria-expanded','false');
    expect(await page.getByTestId('left-rail').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath(`material-rail-${language}-${scale}.png`)});
  });
}

for (const retired of ['research_ilford_fb_warmtone','research_ilford_art_300']) {
  test(`removed paper ${retired} has no UI entry and old photos still open`, async ({page}) => {
    await page.goto('/?open=');
    await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
    const fixture=await page.evaluate(async retired => {
      // @ts-expect-error Vite source module.
      const {newSidecar,encodeSidecar}=await import('/src/shared/sidecar.ts');
      const s=(window as unknown as {__spk:{sessionStore:{getState():{selection:string}}}}).__spk.sessionStore.getState();
      const sc=structuredClone(newSidecar());sc.params.filmStock='research_double_x_5222';sc.params.printStock=retired;
      return {key:'sidecar:'+s.selection,body:JSON.stringify(encodeSidecar(sc))};
    },retired);
    // Seed on the next document, after the old page's pending save/unload.
    await page.addInitScript(({key,body})=>localStorage.setItem(key,body),fixture);
    await page.reload();
    await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
    await expect(page.getByTestId('paper-list').locator('[data-stock="ilford_multigrade_iv_rc"]')).toHaveAttribute('aria-selected','true');
    await expect(page.getByTestId('retired-paper-notice')).toContainText('removed test paper');
    await expect(page.getByTestId('paper-list')).not.toContainText(/Warmtone|ART 300/);
    await page.locator('[data-section="materialStudies"] .disclosure').click();
    await expect(page.getByTestId('material-studies')).not.toContainText(/Warmtone|ART 300/);
    await expect(page.getByTestId('study-doublex-warmtone')).toHaveCount(0);
    await page.getByTestId('tutorial-button').click();
    await page.getByTestId('tutorial-materials').click();
    await page.getByTestId('tutorial-search').fill(retired.includes('warmtone')?'Warmtone':'ART 300');
    await expect(page.getByTestId('tutorial').getByRole('status')).toContainText('No matching entry');
  });
}
