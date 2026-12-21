import {applyStyle,decodeStyle,type StylePreset} from '@shared/styles';
import {decodeSidecar,newSidecar,type Sidecar} from '@shared/sidecar';

/** A default is a reusable look, never another photograph's capture setup. */
export function defaultPhotoStyle(style:StylePreset):StylePreset{
  const safe=decodeStyle(style),groups=safe.groups.filter(group=>group!=='exposure');
  if(!groups.length)throw new Error('A new-photo default cannot contain only exposure.');
  const preset=decodeStyle({...safe,groups});
  if(preset.settings.params)delete preset.settings.params.preflashExposure;
  return preset;
}
export function applyNewPhotoDefault(raw:unknown,style:StylePreset|null):{sidecar:Sidecar;applied:boolean}{
  // 有旧配方就听旧配方的；改全局默认可不能把昨天修过的图一起改了。
  if(raw!=null)return {sidecar:decodeSidecar(raw),applied:false};
  const fresh=structuredClone(newSidecar());
  return style?{sidecar:applyStyle(defaultPhotoStyle(style),fresh),applied:true}:{sidecar:fresh,applied:false};
}
