import {expect,it,vi} from 'vitest';
import {captureStyle} from '@shared/styles';
import {newSidecar} from '@shared/sidecar';
import {createStyleLibrary} from './styleLibrary';
import {applyNewPhotoDefault,defaultPhotoStyle} from './newPhotoDefaults';

it('keeps a sanitized default snapshot independently of saved style renaming/removal',async()=>{
  let document:unknown=null;
  const storage={load:async()=>document,save:vi.fn(async value=>{document=structuredClone(value);})};
  const store=createStyleLibrary(storage);await store.getState().init();
  const photo=structuredClone(newSidecar());photo.params.filmStock='kodak_gold_200';photo.adjustments.exposure=3;photo.adjustments.contrast=18;
  const style=captureStyle(photo,'Gold start',['materials','tone','exposure']);
  await store.getState().add(style);const id=store.getState().styles[0]!.id;
  await store.getState().setNewPhotoDefault(store.getState().styles[0]!);
  await store.getState().rename(id,'Renamed');await store.getState().remove(id);
  const reopened=createStyleLibrary(storage);await reopened.getState().init();
  const preset=reopened.getState().newPhotoDefault!;
  expect(preset.name).toBe('Gold start');expect(preset.groups).not.toContain('exposure');expect(preset.settings.adjustments?.exposure).toBeUndefined();
  expect(preset.settings.params?.filmStock).toBe('kodak_gold_200');
  await reopened.getState().setNewPhotoDefault(null);
  expect(reopened.getState().newPhotoDefault).toBeNull();
});
it('applies defaults only without an existing recipe and preserves photo-specific state',()=>{
  const photo=structuredClone(newSidecar());photo.params.filmStock='kodak_gold_200';photo.adjustments.contrast=21;
  photo.adjustments.exposure=2;photo.decode.temperature=3000;photo.geometry.quarterTurns=1;photo.params.exposureCompensationEV=4;
  const style=captureStyle(photo,'Fresh',['materials','tone','colour','exposure']);
  const fresh=applyNewPhotoDefault(null,style);
  expect(fresh.applied).toBe(true);expect(fresh.sidecar.params.filmStock).toBe('kodak_gold_200');expect(fresh.sidecar.adjustments.contrast).toBe(21);
  expect(fresh.sidecar.adjustments.exposure).toBe(0);expect(fresh.sidecar.decode.temperature).toBe(newSidecar().decode.temperature);
  expect(fresh.sidecar.geometry.quarterTurns).toBe(0);expect(fresh.sidecar.params.exposureCompensationEV).toBe(0);
  const existing=structuredClone(newSidecar());existing.adjustments.contrast=-32;
  const loaded=applyNewPhotoDefault(existing,style);
  expect(loaded.applied).toBe(false);expect(loaded.sidecar.adjustments.contrast).toBe(-32);
  expect(applyNewPhotoDefault({},style).applied).toBe(false);
});
it('refuses an exposure-only default and does not copy preflash from an effects style',()=>{
  const photo=structuredClone(newSidecar());photo.params.preflashExposure=.5;
  expect(()=>defaultPhotoStyle(captureStyle(photo,'Exposure',['exposure']))).toThrow('exposure');
  expect(defaultPhotoStyle(captureStyle(photo,'Effects',['effects'])).settings.params?.preflashExposure).toBeUndefined();
});
it('retains the previous default if persistent storage rejects a change',async()=>{
  const storage={load:async()=>null,save:vi.fn(async()=>{})};const store=createStyleLibrary(storage);await store.getState().init();
  await store.getState().setNewPhotoDefault(captureStyle(newSidecar(),'Safe'));
  storage.save.mockRejectedValueOnce(new Error('disk full'));
  await expect(store.getState().setNewPhotoDefault(null)).rejects.toThrow('disk full');
  expect(store.getState().newPhotoDefault?.name).toBe('Safe');
});
