import {expect,test} from '@playwright/test';
import type {sessionStore} from '../../src/state/session';
type AppWindow=Window&{__spk:{sessionStore:typeof sessionStore}};
test('a continuous slider gesture presents slow-render previews before release and settles on the final edit',async({page})=>{
  await page.goto('/?open=');await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:25000});
  await page.getByTestId('right-rail').getByRole('tab').filter({hasText:'Post-Dev'}).click();
  const before=await page.evaluate(async()=>{
    const client='/src/host/client.ts',{host}=await import(client),api=host(),render=api.renderView.bind(api);
    api.renderView=async(...args:Parameters<typeof render>)=>{await new Promise(resolve=>setTimeout(resolve,100));return render(...args);};
    const store=(window as unknown as AppWindow).__spk.sessionStore,s=store.getState();
    store.setState({hello:{...s.hello!,capabilities:{...s.hello!.capabilities,backend:{...s.hello!.capabilities?.backend,working_precision:'float64'}}}});
    return s.imageVersion;
  });
  const slider=page.getByTestId('adj-shadows').getByRole('slider');
  await slider.scrollIntoViewIfNeeded();await expect(slider).toBeInViewport();
  const box=(await slider.boundingBox())!;
  await test.info().attach('slider-geometry.json',{body:JSON.stringify({box,viewport:page.viewportSize()}),contentType:'application/json'});
  await page.screenshot({path:test.info().outputPath('before-parameter-gesture.png')});
  await page.mouse.move(box.x+box.width*.3,box.y+box.height/2);await page.mouse.down();
  await expect.poll(()=>page.evaluate(()=>(window as unknown as AppWindow).__spk.sessionStore.getState().sidecar.adjustments.shadows)).toBeCloseTo(-40,0);
  for(let i=1;i<=32;i++){
    await page.mouse.move(box.x+box.width*(.3+.5*i/32),box.y+box.height/2);
    await page.waitForTimeout(35);
  }
  const during=await page.evaluate(()=>(window as unknown as AppWindow).__spk.sessionStore.getState().imageVersion);
  await test.info().attach('gesture-state.json',{body:JSON.stringify(await page.evaluate(() => {
    const s=(window as unknown as AppWindow).__spk.sessionStore.getState();return {imageVersion:s.imageVersion,shadows:s.sidecar.adjustments.shadows};
  })),contentType:'application/json'});
  expect(during-before).toBeGreaterThanOrEqual(2);
  await page.mouse.up();
  await expect.poll(()=>page.evaluate(()=>(window as unknown as AppWindow).__spk.sessionStore.getState().sidecar.adjustments.shadows)).toBeCloseTo(60,0);
  await expect(page.getByTestId('tier-badge')).toHaveText('full',{timeout:15000});
  await page.screenshot({path:test.info().outputPath('continuous-parameter-preview.png')});
});
