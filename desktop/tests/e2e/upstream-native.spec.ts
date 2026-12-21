import {expect,test} from '@playwright/test';
import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {FrameDecoder,encodeFrame} from '../../src/shared/framing';
const exe=process.env.SPEKTRALAB_SCENE_TEST_HOST,resources=process.env.SPEKTRALAB_SCENE_TEST_RESOURCES,photo=process.env.SPEKTRALAB_SCENE_TEST_RAW;
test.skip(!exe||!resources||!photo||!existsSync(exe)||!existsSync(photo),'requires an explicit real host, resources and owned photo');
test('new materials, optical controls, PNG placement and scene masks reach the real Vulkan canvas',async({page},info)=>{
  test.setTimeout(150000);
  const child=spawn(exe!,['--resources',resources!],{stdio:['pipe','pipe','ignore']}),decoder=new FrameDecoder();let id=0;
  type Response={result:Record<string,unknown>;pixels:string};
  const pending=new Map<number,{resolve(v:Response):void;reject(e:Error):void}>(),pictures:string[]=[];
  child.stdout.on('data',(chunk:Buffer)=>{for(const frame of decoder.push(chunk)){const h=frame.header as {id:number;ok:boolean;result:Record<string,unknown>;error?:{message:string}};const waiter=pending.get(h.id);if(!waiter)continue;pending.delete(h.id);if(!h.ok)waiter.reject(new Error(h.error?.message));else waiter.resolve({result:h.result,pixels:Buffer.from(frame.payload).toString('base64')});}});
  child.on('exit',()=>{for(const p of pending.values())p.reject(new Error('Host exited'));pending.clear();});
  const call=async(method:string,params:Record<string,unknown>={})=>{
    const response=await new Promise<Response>((resolve,reject)=>{const request=++id;pending.set(request,{resolve,reject});child.stdin.write(encodeFrame({id:request,method,params}));});
    if(method==='render_view'&&response.pixels)pictures.push(createHash('sha256').update(response.pixels).digest('hex'));
    return response;
  };
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  try{
    const hello=(await call('hello')).result;
    await page.exposeFunction('upstreamNativeCall',call);await page.goto('/');
    await expect.poll(()=>page.evaluate(()=>!!(window as unknown as {__spk?:unknown}).__spk)).toBe(true);
    await page.evaluate(async({photo,hello})=>{
      // @ts-expect-error Vite browser module.
      const {host}=await import('/src/host/client.ts');
      // @ts-expect-error Vite browser module.
      const {select,sessionStore,setParametersStage}=await import('/src/state/session.ts');
      // @ts-expect-error Vite browser module.
      const {featureGate}=await import('/src/shared/params.ts');
      // @ts-expect-error Vite browser module.
      const {settingsStore}=await import('/src/state/settings.ts');
      // @ts-expect-error Vite browser module.
      const {newSidecar,encodeSidecar}=await import('/src/shared/sidecar.ts');
      host().transport.request=async(method:string,params:Record<string,unknown>)=>{const r=await(window as unknown as {upstreamNativeCall(m:string,p:Record<string,unknown>):Promise<Response>}).upstreamNativeCall(method,params);return{result:r.result,payload:Uint8Array.from(atob(r.pixels),c=>c.charCodeAt(0))};};
      host().transport.state=async()=>({phase:'ready',hello});
      const sc=newSidecar();sc.params={...sc.params,autoExposure:false,grainActive:false,glareActive:false,halationActive:false};
      localStorage.setItem('sidecar:'+photo,JSON.stringify(encodeSidecar(sc)));
      settingsStore.setState({previewLongEdge:900,language:'en'});
      sessionStore.setState({hello,hostState:{phase:'ready',hello},gate:featureGate([],false,true,[],true,true)});
      await select(photo);setParametersStage('preDev');
    },{photo:photo!,hello});
    await expect(page.getByTestId('tier-badge')).toHaveText(/preview|full/,{timeout:40000});
    const mark=page.locator('[data-section=upstream-diffusion]');await mark.locator('.disclosure').click();
    await expect(page.getByTestId('diffusion_filter_active')).toBeEnabled();
    const before=pictures.at(-1);await page.getByTestId('diffusion_filter_active').click();
    await expect.poll(()=>pictures.at(-1)).not.toBe(before);
    // The material list contains the new NC/VC family; starring never selects it.
    const film=page.locator('[data-stock=kodak_portra_400nc]');
    await expect(film).toHaveCount(1);await film.locator('.material-favorite').click();
    await expect(film.locator('.material-favorite')).toHaveAttribute('aria-pressed','true');
    await page.getByText('Post-Dev',{exact:true}).click();
    const section=page.locator('[data-section=watermarks]');await section.locator('.disclosure').click();
    const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=80;c.height=30;const x=c.getContext('2d')!;x.fillStyle='#ffffff';x.fillRect(4,4,65,7);x.fillStyle='rgba(255,80,40,.5)';x.fillRect(20,15,40,8);return c.toDataURL('image/png').split(',')[1]!;});
    await section.locator('input[type=file]').setInputFiles({name:'Studio signature.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await expect(page.getByTestId('watermark-overlay')).toBeVisible();
    const getMark=()=>page.evaluate(()=>(window as unknown as {__spk:{sessionStore:{getState():{sidecar:{adjustments:{watermarks:{x:number;y:number;angle:number}[]}}}}}}).__spk.sessionStore.getState().sidecar.adjustments.watermarks[0]!);
    const initial=await getMark(),polygon=page.getByTestId('watermark-overlay').locator('polygon'),box=await polygon.boundingBox();expect(box).not.toBeNull();
    await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.down();await page.mouse.move(box!.x+box!.width/2-55,box!.y+box!.height/2-35,{steps:5});await page.mouse.up();
    await expect.poll(async()=>(await getMark()).x).toBeLessThan(initial.x);
    const rotate=await page.getByTestId('watermark-overlay').locator('[data-rotate]').boundingBox();
    await page.keyboard.down('Shift');await page.mouse.move(rotate!.x+7,rotate!.y+7);await page.mouse.down();await page.mouse.move(rotate!.x+45,rotate!.y+35,{steps:5});await page.mouse.up();await page.keyboard.up('Shift');
    expect((await getMark()).angle%15).toBe(0);
    await section.getByRole('button',{name:'Save for reuse',exact:true}).click();
    await expect(section.getByLabel('Saved signatures')).toBeVisible();
    await page.screenshot({path:info.outputPath('native-watermark.png')});
    await page.getByText('Pre-Dev',{exact:true}).click();
    const masks=page.locator('[data-section=sceneMasks]');
    if(await masks.locator('.disclosure').getAttribute('aria-expanded')==='false')await masks.locator('.disclosure').click();
    await masks.getByTestId('add-mask-radial').click();
    await expect(page.getByTestId('local-mask-overlay')).toBeVisible();
    const exposure=masks.getByTestId('mask-exposure').locator('input');await exposure.fill('1');await exposure.press('Enter');
    await expect.poll(()=>pictures.length).toBeGreaterThan(3);
    await expect.poll(()=>pictures.at(-1)).toBeDefined();
    await expect(page.getByTestId('tier-badge')).toHaveText('full');
    const masked=pictures.at(-1),compare=page.getByTestId('mask-compare');await compare.hover();await page.mouse.down();
    await expect.poll(()=>pictures.at(-1)).not.toBe(masked);await page.mouse.up();
    await expect.poll(()=>pictures.at(-1)).toBe(masked);
    await page.screenshot({path:info.outputPath('native-scene-mask.png')});
    expect(errors).toEqual([]);
  }finally{child.kill();}
});
