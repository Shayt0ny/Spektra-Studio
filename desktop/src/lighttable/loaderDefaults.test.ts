import {beforeEach,expect,it,vi} from 'vitest';
import {newSidecar,encodeSidecar} from '@shared/sidecar';
import {captureStyle,type StylePreset} from '@shared/styles';
const fake=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),snapshot:vi.fn(),style:null as StylePreset|null,batch:false}));
vi.mock('../platform',()=>({platform:()=>({sidecarLoad:fake.load,sidecarSave:fake.save})}));
vi.mock('../host/client',()=>({host:()=>({})}));
vi.mock('../state/session',()=>({sessionStore:{getState:()=>({selection:null,batchExporting:fake.batch,sidecar:{},gate:{},catalog:{},hello:{},imageVersion:1})},cachedReviewDisplay:vi.fn()}));
vi.mock('../state/settings',()=>({settingsStore:{getState:()=>({recalculateEffectsAfterCrop:false})}}));
vi.mock('../state/styleLibrary',()=>({snapshotNewPhotoDefault:fake.snapshot}));
vi.mock('../export/exporter',()=>({captureExportFrames:vi.fn(),renderProof:vi.fn()}));
import {thumbs} from '../state/thumbs';
import {reviewLoader} from './loader';
beforeEach(()=>{
  vi.clearAllMocks();fake.batch=false;const photo=structuredClone(newSidecar());photo.params.filmStock='kodak_gold_200';photo.adjustments.contrast=23;
  fake.style=captureStyle(photo,'Gold');fake.snapshot.mockImplementation(async()=>structuredClone(fake.style));fake.load.mockResolvedValue(null);
});
const file=(path:string)=>({path,name:path,size:10,mtime_ms:1});
it('uses one readonly default snapshot for the review session while preserving old recipes',async()=>{
  const loader=reviewLoader();fake.style=captureStyle(newSidecar(),'Changed');
  const fresh=await loader.recipe(file('/owned/new.raw'));expect(fresh.params.filmStock).toBe('kodak_gold_200');expect(fresh.adjustments.contrast).toBe(23);
  const old=structuredClone(newSidecar());old.adjustments.contrast=-13;fake.load.mockResolvedValueOnce(encodeSidecar(old));
  expect((await loader.recipe(file('/owned/old.raw'))).adjustments.contrast).toBe(-13);
  expect(fake.snapshot).toHaveBeenCalledOnce();expect(fake.save).not.toHaveBeenCalled();
});
it('rejects unreadable recipes and performs no default reads in cached export browsing',async()=>{
  const loader=reviewLoader();fake.load.mockRejectedValueOnce(new Error('read failed'));
  await expect(loader.recipe(file('/owned/fail.raw'))).rejects.toThrow('read failed');
  fake.batch=true;fake.snapshot.mockClear();const cached=reviewLoader();
  expect(()=>cached.recipe(file('/owned/other.raw'))).toThrow('paused');expect(fake.snapshot).not.toHaveBeenCalled();expect(fake.save).not.toHaveBeenCalled();
});

it('keeps opaque paper separate from film-edge prints in cache-only review', async () => {
  fake.batch = true;
  const entry = file('/owned/instant.dng');
  const image = {width: 45, height: 54, close: vi.fn()};
  vi.stubGlobal('createImageBitmap', async () => image);
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return {drawImage() {}}; }
    transferToImageBitmap() { return image; }
  });
  const cached = reviewLoader();
  try {
    for (const medium of ['instant', undefined] as const) {
      thumbs.setPrint(entry.path, URL.createObjectURL(new Blob(['print'])), true, medium);
      const result = await cached.load(entry, 384, false, new AbortController().signal);
      expect(result.medium).toBe(medium);
      expect(result.kind).toBe('developed');
    }
    expect(fake.load).not.toHaveBeenCalled();
    expect(fake.snapshot).not.toHaveBeenCalled();
  } finally {
    thumbs.reset();
    vi.unstubAllGlobals();
  }
});
