import { expect, test } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { FrameDecoder, encodeFrame } from '../../src/shared/framing';
const exe = process.env.SPEKTRALAB_SCENE_TEST_HOST, resources = process.env.SPEKTRALAB_SCENE_TEST_RESOURCES, raw = process.env.SPEKTRALAB_SCENE_TEST_RAW;
test.skip(!exe || !resources || !raw || !existsSync(exe) || !existsSync(raw), 'requires explicit native host/resources and an owned RAW');

test('native scene adaptation is idempotent, preserves the recipe outside exposure/placement and restores through undo', async ({ page }, info) => {
  test.setTimeout(150000);
  const child = spawn(exe!, ['--resources', resources!], { stdio: ['pipe', 'pipe', 'ignore'] });
  const decoder = new FrameDecoder();let id = 0;
  type Response = { result: Record<string, unknown>; pixels: string };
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
    const hello = (await call('hello')).result;
    await page.exposeFunction('nativeSceneCall',call);await page.goto('/');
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
      const sc=newSidecar();sc.params={...sc.params,filmStock:'kodak_portra_800',printStock:'kodak_portra_endura',autoExposure:false,grainActive:false,glareActive:false};
      localStorage.setItem('sidecar:'+raw,JSON.stringify(encodeSidecar(sc)));
      settingsStore.setState({previewLongEdge:1080});sessionStore.setState({hello,hostState:{phase:'ready',hello}});
      await select(raw);setParametersStage('preDev');
    },{raw:raw!,hello});
    await expect(page.getByTestId('tier-badge')).toHaveText(/preview|full/,{timeout:40000});
    const snapshot=()=>page.evaluate(()=> (window as unknown as {__spk:{sessionStore:{getState():{sidecar:unknown}}}}).__spk.sessionStore.getState().sidecar);
    const before=await snapshot() as {params:Record<string,unknown>;decode:unknown;adjustments:unknown;geometry:unknown};
    await expect(page.getByTestId('adapt-scene')).toBeEnabled({timeout:40000});await page.getByTestId('adapt-scene').click();
    await expect(page.getByTestId('scene-adaptation-status')).toContainText('Adapted:',{timeout:40000});
    const after=await snapshot() as typeof before;
    expect(after.params.exposureBaselineEV).toBeGreaterThan(0);expect(after.params.exposureBaselineEV).toBeLessThan(2);
    for(const key of ['filmStock','printStock','effects','scannerUnsharpAmount','scannerWhiteCorrection','scannerBlackCorrection'])expect(after.params[key]).toEqual(before.params[key]);
    expect(after.decode).toEqual(before.decode);expect(after.adjustments).toEqual(before.adjustments);expect(after.geometry).toEqual(before.geometry);
    await expect(page.getByTestId('adapt-scene')).toBeEnabled({timeout:40000});await page.getByTestId('adapt-scene').click();
    await expect(page.getByTestId('scene-adaptation-status')).toContainText('no changes needed',{timeout:40000});
    expect((await snapshot() as typeof before).params).toEqual(after.params);
    await page.keyboard.press('Control+z');expect((await snapshot() as typeof before).params).toEqual(before.params);
    await page.screenshot({path:info.outputPath('native-adaptive-scene.png')});
  } finally {child.kill();}
});
