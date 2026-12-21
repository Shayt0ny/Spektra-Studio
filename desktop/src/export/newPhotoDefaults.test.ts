import {beforeEach,expect,it,vi} from 'vitest';
import {newSidecar,encodeSidecar} from '@shared/sidecar';
import {captureStyle,type StylePreset} from '@shared/styles';
import {featureGate} from '@shared/params';
import {StockCatalog} from '@shared/stocks';
const fake=vi.hoisted(()=>({load:vi.fn(),save:vi.fn(),probe:vi.fn(),style:null as StylePreset|null,snapshot:vi.fn()}));
vi.mock('../platform',()=>({baseName:(path:string)=>path.split('/').at(-1),dirName:(path:string)=>path.replace(/\/[^/]+$/,''),joinPath:(a:string,b:string)=>a+'/'+b,platform:()=>({sidecarLoad:fake.load,sidecarSave:fake.save})}));
vi.mock('../host/client',()=>({host:()=>({probe:fake.probe})}));
vi.mock('../state/styleLibrary',()=>({snapshotNewPhotoDefault:fake.snapshot}));
import {captureExportFrames} from './exporter';
beforeEach(()=>{
  vi.clearAllMocks();const photo=structuredClone(newSidecar());photo.params.filmStock='kodak_gold_200';photo.adjustments.contrast=19;photo.adjustments.exposure=2;
  fake.style=captureStyle(photo,'Gold',['materials','tone','exposure']);fake.snapshot.mockImplementation(async()=>structuredClone(fake.style));
  fake.load.mockResolvedValue(null);fake.probe.mockResolvedValue({width:1200,height:800,metadata:{}});
});
const capture=(paths:string[])=>captureExportFrames(paths,null,new StockCatalog([]),featureGate([]),false);
it('freezes one safe default for a batch without opening or writing any photo recipe',async()=>{
  let release!:(value:unknown)=>void;fake.load.mockImplementationOnce(()=>new Promise(resolve=>{release=resolve;}));
  const pending=capture(['/owned/one.raw','/owned/two.raw']);await Promise.resolve();await Promise.resolve();
  fake.style=captureStyle(newSidecar(),'Changed');release(null);
  const frames=await pending;
  for(const prepared of frames){expect('frame' in prepared).toBe(true);if('frame' in prepared){expect(prepared.frame.params.filmStock).toBe('kodak_gold_200');expect(prepared.frame.adjustments.contrast).toBe(19);expect(prepared.frame.adjustments.exposure).toBe(0);}}
  expect(fake.snapshot).toHaveBeenCalledOnce();expect(fake.save).not.toHaveBeenCalled();
});
it('retains existing recipes and reports a failed recipe read rather than substituting defaults',async()=>{
  const prior=structuredClone(newSidecar());prior.adjustments.contrast=-27;
  fake.load.mockResolvedValueOnce(encodeSidecar(prior)).mockRejectedValueOnce(new Error('recipe unavailable'));
  const frames=await capture(['/owned/edited.raw','/owned/unreadable.raw']);
  expect(frames[0]).toMatchObject({frame:{params:{filmStock:prior.params.filmStock},adjustments:{contrast:-27}}});
  expect(frames[1]).toEqual({path:'/owned/unreadable.raw',error:'recipe unavailable'});expect(fake.save).not.toHaveBeenCalled();
});
