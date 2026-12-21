import { describe,it,expect,vi } from 'vitest';
import { createPhotoEdits } from './photoEdits';
import { newSidecar,encodeSidecar,decodeSidecar } from '@shared/sidecar';
import { createSettingsStore } from './settings';
describe('per-photo recipe memory preference',()=>{
  it('saves a complete recipe, keeps photos independent and restores after restart',async()=>{
    const disk=new Map<string,unknown>(),storage={load:async(p:string)=>disk.get(p),save:async(p:string,v:unknown)=>{disk.set(p,structuredClone(v));}};
    const a=newSidecar();a.adjustments={...a.adjustments,shadows:45,castRemoval:{enabled:true,amount:75,red:-.1,green:.01,blue:.09}};
    a.decode={...a.decode,temperature:4300,rawTone:{exposure:1,contrast:4,highlights:-20,shadows:30,whites:0,blacks:0,curves:a.adjustments.curves,vibrance:15}};
    a.geometry={...a.geometry,quarterTurns:1};a.params.printBrightnessStops=.7;
    const edits=createPhotoEdits(storage,()=>true);await edits.save('a',encodeSidecar(a));await edits.save('b',encodeSidecar(newSidecar()));
    const reopened=createPhotoEdits(storage,()=>true);
    expect(decodeSidecar(await reopened.load('a'))).toEqual(decodeSidecar(encodeSidecar(a)));
    expect(decodeSidecar(await reopened.load('b')).adjustments.shadows).toBe(0);
  });
  it('off keeps edits while switching, preserves disk, and on saves the current recipe',async()=>{
    let enabled=false;const original={exposure:0},save=vi.fn(async()=>{}),storage={load:async()=>original,save};
    const edits=createPhotoEdits(storage,()=>enabled),value={exposure:2};await edits.save('a',value);value.exposure=5;
    expect(await edits.load('a')).toEqual({exposure:2});expect(await edits.load('b')).toEqual(original);expect(save).not.toHaveBeenCalled();
    expect(await createPhotoEdits(storage,()=>enabled).load('a')).toEqual(original);
    enabled=true;await edits.save('a',await edits.load('a'));expect(save).toHaveBeenCalledWith('a',{exposure:2});expect(edits.has('a')).toBe(false);
  });
  it('does not forget unsaved work when a write fails',async()=>{
    let enabled=false;const edits=createPhotoEdits({load:async()=>null,save:async()=>{throw new Error('full');}},()=>enabled);
    await edits.save('a',{x:1});enabled=true;await expect(edits.save('a',await edits.load('a'))).rejects.toThrow('full');expect(await edits.load('a')).toEqual({x:1});
  });
  it('an older in-flight disk write cannot discard a newer session-only edit',async()=>{
    let enabled=true,finish!:()=>void;
    const edits=createPhotoEdits({load:async()=>null,save:()=>new Promise<void>(resolve=>{finish=resolve;})},()=>enabled);
    const old=edits.save('a',{x:1});enabled=false;await edits.save('a',{x:2});finish();await old;
    expect(await edits.load('a')).toEqual({x:2});
  });
  it('defaults to remembering edits and persists the switch in isolated settings',async()=>{
    let value:string|null=null;const storage={getItem:()=>value,setItem:(_k:string,v:string)=>{value=v;}};
    const settings=createSettingsStore(storage);expect(settings.getState().rememberPhotoEdits).toBe(true);
    settings.getState().set('rememberPhotoEdits',false);await Promise.resolve();expect(createSettingsStore(storage).getState().rememberPhotoEdits).toBe(false);
  });
});
