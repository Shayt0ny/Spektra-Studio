import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { FrameDecoder, encodeFrame } from '../../src/shared/framing';
const exe = process.env.SPEKTRALAB_SCENE_TEST_HOST, resources = process.env.SPEKTRALAB_SCENE_TEST_RESOURCES, raw = process.env.SPEKTRALAB_SCENE_TEST_RAW;
test.skip(!exe || !resources || !raw || !existsSync(exe) || !existsSync(raw), 'requires explicit native host/resources and an owned RAW');

test('eight material studies render through the real host, preserve source edits and undo as a unit', async ({ page }, info) => {
  test.setTimeout(150000);
  const child = spawn(exe!, ['--resources', resources!], { stdio: ['pipe', 'pipe', 'ignore'] });
  const decoder = new FrameDecoder();let id = 0, viewRequests = 0;
  type Response = { result: Record<string, unknown>; pixels: string };
  const pictures: {film: string; paper: string; hash: string; width:number; height:number}[] = [];
  const pending = new Map<number, { resolve(value: Response): void; reject(error: Error): void }>();
  child.stdout.on('data', (chunk: Buffer) => { for (const frame of decoder.push(chunk)) {
    const h = frame.header as { id: number; ok: boolean; result: Record<string, unknown>; error?: { message: string } };
    const waiter = pending.get(h.id); if (!waiter) continue;pending.delete(h.id);
    if (!h.ok) waiter.reject(new Error(h.error?.message ?? 'Native request failed'));
    else waiter.resolve({ result: h.result, pixels: Buffer.from(frame.payload).toString('base64') });
  } });
  child.on('exit', () => { for (const waiter of pending.values()) waiter.reject(new Error('Native host exited'));pending.clear(); });
  const call = (method: string, params: Record<string, unknown> = {}) => new Promise<Response>((resolve,reject) => {
    const request = ++id;pending.set(request,{resolve,reject});child.stdin.write(encodeFrame({id:request,method,params}));
  });
  try {
    let material = { film_stock: '', print_stock: '' };
    const nativeCall = async (method: string, params: Record<string,unknown> = {}) => {
      if(method==='render_view')viewRequests++;
      const r = await call(method,params);
      if (method === 'open') material = { ...material, ...params.params as typeof material };
      if (method === 'set_params') material = { ...material, ...r.result.params as typeof material };
      if (method === 'render_view' && r.pixels) {const image=r.result.image as {width:number;height:number};pictures.push({film:material.film_stock,paper:material.print_stock,hash:createHash('sha256').update(r.pixels).digest('hex'),...image});}
      return r;
    };
    const hello = (await call('hello')).result;
    await page.exposeFunction('nativeSceneCall',nativeCall);await page.goto('/');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __spk: { sessionStore: { getState(): { hostState: { phase: string } } } } }).__spk.sessionStore.getState().hostState.phase)).toBe('ready');
    await page.evaluate(async ({raw,hello}) => {
      // @ts-expect-error Vite source module.
      const {host} = await import('/src/host/client.ts');
      // @ts-expect-error Vite source module.
      const {select,sessionStore,setParametersStage} = await import('/src/state/session.ts');
      // @ts-expect-error Vite source module.
      const {settingsStore} = await import('/src/state/settings.ts');
      // @ts-expect-error Vite source module.
      const {newSidecar,encodeSidecar} = await import('/src/shared/sidecar.ts');
      host().transport.request = async (method: string, params: Record<string,unknown>) => {
        const r = await (window as unknown as {nativeSceneCall(method:string,params:Record<string,unknown>):Promise<Response>}).nativeSceneCall(method,params);
        return {result:r.result,payload:Uint8Array.from(atob(r.pixels),c=>c.charCodeAt(0))};
      };
      host().transport.state=async()=>({phase:'ready',hello});
      const sc=newSidecar();sc.params={...sc.params,autoExposure:false,grainActive:false,glareActive:false};
      localStorage.setItem('sidecar:'+raw,JSON.stringify(encodeSidecar(sc)));
      settingsStore.setState({previewLongEdge:900});sessionStore.setState({hello,hostState:{phase:'ready',hello}});
      await select(raw);setParametersStage('preDev');
    },{raw:raw!,hello});
    await expect(page.getByTestId('tier-badge')).toHaveText(/preview|full/,{timeout:40000});
    const snapshot=()=>page.evaluate(()=> (window as unknown as {__spk:{sessionStore:{getState():{sidecar:unknown}}}}).__spk.sessionStore.getState().sidecar);
    const before=await snapshot() as {params:Record<string,unknown>;decode:unknown;adjustments:unknown;geometry:unknown};
    const section=page.locator('[data-section="materialStudies"]');
    await expect(page.getByTestId('material-studies')).toHaveCount(0);
    await section.getByRole('button',{name:'Material studies · provisional',exact:true}).click();
    await expect(page.getByTestId('material-studies')).not.toContainText(/Warmtone|ART 300/);
    const ids=['research_double_x_5222','research_phoenix_200_gen1','research_fujicolor_maxima',
      'research_ilford_ortho_plus_80','research_fujifilm_velvia_50','research_ilford_delta_3200','research_instax_mini','research_polaroid_600_legacy'];
    const hashes=new Set<string>();
    for(const id of ids){
      const count=pictures.length;
      const version=await page.evaluate(()=> (window as unknown as {__spk:{sessionStore:{getState():{imageVersion:number}}}}).__spk.sessionStore.getState().imageVersion);
      await page.getByTestId(`study-${id}`).click();
      await expect.poll(()=>pictures.slice(count).some(p=>p.film===id||p.paper===id),{timeout:40000}).toBe(true);
      await expect.poll(()=>page.evaluate(()=> {const s=(window as unknown as {__spk:{sessionStore:{getState():{developing:boolean;lastError:string|null;imageVersion:number}}}}).__spk.sessionStore.getState();return !s.developing&&!s.lastError?s.imageVersion:-1;}),{timeout:40000}).toBeGreaterThan(version);
      const after=await snapshot() as typeof before;
      expect(after.decode).toEqual(before.decode);expect(after.adjustments).toEqual(before.adjustments);expect(after.geometry).toEqual(before.geometry);
      expect(after.params.exposureBaselineEV).toEqual(before.params.exposureBaselineEV);
      hashes.add(pictures.slice(count).find(p=>p.film===id||p.paper===id)!.hash);
      if(['research_double_x_5222','research_phoenix_200_gen1','research_ilford_ortho_plus_80','research_fujifilm_velvia_50','research_ilford_delta_3200'].includes(id)){
        const initial=await snapshot();
        const panel=page.locator('[data-section="materialDetail"]');await panel.locator('.disclosure').click();
        await page.getByTestId('material-detail-resolution').click();await page.getByRole('menuitem',{name:'800 px',exact:true}).click();
        const hasMtf=id==='research_double_x_5222'||id==='research_fujifilm_velvia_50';
        if(hasMtf)await page.getByTestId('material-detail-mtf').click();else await expect(page.getByTestId('material-detail-mtf')).toHaveCount(0);
        expect((await snapshot() as {adjustments:{materialDetail:Record<string,unknown>}}).adjustments.materialDetail[id]).toEqual({resolution:800,mtf:hasMtf});
        await expect.poll(()=>page.evaluate(()=>{const s=(window as unknown as {__spk:{sessionStore:{getState():{developing:boolean;lastError:string|null}}}}).__spk.sessionStore.getState();return !s.developing&&!s.lastError;}),{timeout:40000}).toBe(true);
        for(let n=0;n<(hasMtf?2:1);n++)await page.keyboard.press('Control+z');
        expect(await snapshot()).toEqual(initial);await panel.locator('.disclosure').click();
      }
      if (id==='research_ilford_ortho_plus_80'||id==='research_fujifilm_velvia_50'||id==='research_ilford_delta_3200') {
        await page.getByTestId('canvas').scrollIntoViewIfNeeded();
        await page.screenshot({path:info.outputPath(`${id}.png`)});
      }
      if(id==='research_instax_mini'||id==='research_polaroid_600_legacy'){
        await expect(page.locator('[data-stock="__positive"]')).toContainText('Integrated receiving layer');
        await expect(page.getByTestId('film-edge-enable')).toHaveCount(0);
        await expect(page.getByTestId('instant-handwriting')).toBeEnabled();
        await page.screenshot({path:info.outputPath(`${id}.png`)});
        const beforeOutput=await snapshot();
        const settle=async()=>{await expect.poll(()=>page.evaluate(()=>{const s=(window as unknown as {__spk:{sessionStore:{getState():{developing:boolean;lastError:string|null}}}}).__spk.sessionStore.getState();return !s.developing&&!s.lastError;}),{timeout:40000}).toBe(true);};
        await page.getByTestId('instant-resolution').click();await page.getByRole('menuitem',{name:'600 px',exact:true}).click();await settle();
        await page.getByTestId('instant-border').click();await settle();
        const kind=id==='research_instax_mini'?'mini':'polaroid600';
        expect((await snapshot() as {adjustments:{instantOutput:Record<string,unknown>}}).adjustments.instantOutput[kind]).toMatchObject({border:false,resolution:600});
        const expectedAspect=kind==='mini'?46/62:1;
        await expect.poll(()=>pictures.at(-1)!.width/pictures.at(-1)!.height).toBeCloseTo(expectedAspect,2);
        if(kind==='polaroid600'){await page.getByTestId('instant-mtf').click();await settle();}
        else await expect(page.getByTestId('instant-mtf')).toHaveCount(0);
        const configured=await snapshot();
        // The two editors temporarily show a full card even with hidden borders.
        await page.getByTestId('instant-framing').click();await expect(page.getByTestId('instant-framing-save')).toBeEnabled({timeout:40000});
        await page.getByTestId('instant-framing-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
        expect(await snapshot()).toEqual(configured);
        await page.getByTestId('instant-handwriting').click();await expect(page.getByTestId('ink-save')).toBeEnabled({timeout:40000});
        await page.getByTestId('instant-ink-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
        expect(await snapshot()).toEqual(configured);
        await page.locator('[data-section="instantPaper"]').scrollIntoViewIfNeeded();
        await page.screenshot({path:info.outputPath(`${kind}-borderless-detail.png`)});
        for(let n=0;n<(kind==='polaroid600'?3:2);n++)await page.keyboard.press('Control+z');
        expect(await snapshot()).toEqual(beforeOutput);await settle();
        if (id === 'research_polaroid_600_legacy') {
          await section.getByRole('button',{name:'Material studies · provisional',exact:true}).click();
          await page.evaluate(()=>{(window as unknown as {__spk:{settingsStore:{getState():{set(k:string,v:unknown):void}}}}).__spk.settingsStore.getState().set('language','simplifiedChinese');});
          const credit=page.locator('[data-section="film"]').getByTestId('research-credit');
          await expect(credit).toContainText('Shayt0ny 创建 · 测试版，非正式版滤镜');
          await credit.scrollIntoViewIfNeeded();
          await page.screenshot({path:info.outputPath('research-author-native-zh.png')});
        }
      }
    }
    expect(hashes.size).toBe(8);
    await page.keyboard.press('Control+z');
    expect((await snapshot() as typeof before).params.filmStock).toBe('research_instax_mini');
    // Let the existing idle/full request settle before measuring modal input.
    await page.waitForTimeout(1000);
    const beforeComposition=await snapshot();
    await page.getByTestId('instant-framing').click();
    await expect(page.getByTestId('instant-framing-save')).toBeEnabled({timeout:40000});
    const compose=page.getByTestId('instant-framing-dialog'),view=page.getByTestId('instant-framing-canvas');
    const compositionRequests=viewRequests,rect=(await view.boundingBox())!;
    await page.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.4);await page.mouse.wheel(0,-240);await page.mouse.wheel(0,-240);
    await page.mouse.down();await page.mouse.move(rect.x+rect.width*.7,rect.y+rect.height*.45,{steps:50});await page.mouse.up();
    await page.getByTestId('instant-framing-rotate').click();await page.getByTestId('instant-framing-flip').click();
    expect(viewRequests).toBe(compositionRequests);expect(await snapshot()).toEqual(beforeComposition);
    await page.screenshot({path:info.outputPath('instant-framing-zh.png')});
    await page.getByTestId('instant-framing-save').click();
    const composed=await snapshot() as {adjustments:{instantFraming:{mini:{x:number;zoom:number;turns:number;flipH:boolean}}}};
    expect(composed.adjustments.instantFraming.mini).toMatchObject({turns:1,flipH:true});expect(composed.adjustments.instantFraming.mini.zoom).toBeGreaterThan(1);
    await page.keyboard.press('Control+z');expect(await snapshot()).toEqual(beforeComposition);
    await page.keyboard.press('Control+Shift+z');expect(await snapshot()).toEqual(composed);
    await page.getByTestId('instant-framing').click();await expect(page.getByTestId('instant-framing-save')).toBeEnabled({timeout:40000});
    await page.getByTestId('instant-framing-reset').click();await compose.getByRole('button',{name:'取消',exact:true}).click();
    expect(await snapshot()).toEqual(composed);
    await page.getByTestId('instant-handwriting').click();
    await expect(page.getByTestId('ink-save')).toBeEnabled({timeout:40000});
    const clean=await snapshot();
    const dialog=page.getByTestId('instant-ink-dialog'), ink=page.getByTestId('instant-ink-canvas');
    // Real pointer gestures stay local. A long stroke never submits native
    // renders and all three colours/tips save as one editor undo entry.
    const draw=async (color:string,tip:string,y:number)=>{
      await page.getByTestId(`ink-${color}`).click();await page.getByTestId('ink-tip').selectOption(tip);
      const box=(await ink.boundingBox())!;
      await page.mouse.move(box.x+box.width*.16,box.y+box.height*y);await page.mouse.down();
      for(let i=1;i<=45;i++)await page.mouse.move(box.x+box.width*(.16+i*.015),box.y+box.height*(y+Math.sin(i*.25)*.012));
      await page.mouse.up();
    };
    const requestCount=viewRequests;
    await draw('gold','paint',.84);await draw('silver','chisel',.89);await draw('black','fine',.94);
    const writingNativeViewRequests=viewRequests-requestCount;
    expect(writingNativeViewRequests).toBe(0);expect(await snapshot()).toEqual(clean);
    await page.keyboard.press('Control+z');expect(await snapshot()).toEqual(clean);
    await page.keyboard.press('Control+Shift+z');
    await page.screenshot({path:info.outputPath('instant-handwriting-zh.png')});
    // Short windows retain an accessible toolbar and whole, undistorted card.
    await page.setViewportSize({width:1100,height:720});
    const bounds=await dialog.boundingBox();expect(bounds!.y).toBeGreaterThanOrEqual(0);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(721);
    await page.screenshot({path:info.outputPath('instant-handwriting-1100.png')});
    await page.setViewportSize({width:1600,height:960});await page.getByTestId('ink-save').click();
    const saved=await snapshot() as {adjustments:{instantNotes:{mini:{strokes:unknown[]}}}};
    expect(saved.adjustments.instantNotes.mini.strokes).toHaveLength(3);
    await page.keyboard.press('Control+z');expect(await snapshot()).toEqual(clean);
    await page.keyboard.press('Control+Shift+z');expect(await snapshot()).toEqual(saved);
    await page.getByTestId('instant-handwriting').click();await expect(page.getByTestId('ink-save')).toBeEnabled();
    await page.getByTestId('ink-clear').click();await dialog.getByRole('button',{name:'取消',exact:true}).click();
    expect(await snapshot()).toEqual(saved);
    await page.evaluate(async raw=>{
      // @ts-expect-error Vite source module.
      const {lighttableStore}=await import('/src/lighttable/review.ts');
      await lighttableStore.getState().start([{path:raw,name:'P1036129.RW2',size:1,mtime_ms:1}],raw);
    },raw!);
    const paper=page.getByTestId('lt-film');await expect(paper).toHaveAttribute('data-medium','instant',{timeout:40000});
    await expect(paper.locator('.lt-film-perfs')).toHaveCount(0);
    const surfaceCanvas=paper.locator('canvas'), neutralFilter=await surfaceCanvas.evaluate(n=>getComputedStyle(n).filter);
    await page.getByTestId('lt-desk-tools-toggle').click();
    await page.getByTestId('lt-desk-lamp').click();
    await expect(page.getByTestId('lt-desk')).toHaveAttribute('data-lamp','false');
    expect(await surfaceCanvas.evaluate(n=>getComputedStyle(n).filter)).toBe(neutralFilter);
    await expect(page.getByLabel('相纸正面光',{exact:true})).toBeVisible();
    const countBeforeDrag=viewRequests,box=(await paper.boundingBox())!;
    await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+100,box.y+box.height/2+25,{steps:35});await page.mouse.up();
    const tabletopNativeViewRequests=viewRequests-countBeforeDrag;
    expect(tabletopNativeViewRequests).toBe(0);expect(await snapshot()).toEqual(saved);
    await page.getByTestId('lt-desk-fit').click();
    await page.getByTestId('lt-desk-loupe-toggle').click();
    await page.getByLabel('镜片折射',{exact:true}).uncheck();
    await page.getByLabel('放大镜倍率',{exact:true}).fill('5');
    const fitted=(await paper.boundingBox())!;
    await page.mouse.move(fitted.x+fitted.width*.5,fitted.y+fitted.height*.45);
    const loupe=page.getByTestId('lt-desk-loupe');await expect(loupe).toBeVisible();
    await expect(loupe).not.toContainText('加载细节',{timeout:40000});await page.waitForTimeout(300);
    const loupeImage=await loupe.locator('canvas').evaluate(n=>(n as HTMLCanvasElement).toDataURL());
    await page.getByTestId('lt-desk-lamp').click();
    await expect(page.getByTestId('lt-desk')).toHaveAttribute('data-lamp','true');
    expect(await loupe.locator('canvas').evaluate(n=>(n as HTMLCanvasElement).toDataURL())).toBe(loupeImage);
    await page.getByTestId('lt-desk-loupe-toggle').click();await page.getByTestId('lt-desk-tools-toggle').click();
    await info.attach('interaction-render-counts',{body:JSON.stringify({writingNativeViewRequests,tabletopNativeViewRequests}),contentType:'application/json'});
    await page.screenshot({path:info.outputPath('instant-opaque-front-light-zh.png')});
  } finally {child.kill();}
});
