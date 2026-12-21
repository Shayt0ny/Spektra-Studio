import nativeFields from './upstreamFields.json';
import type { ParamLayer,WireValue,WireField } from './params';
export interface ExtensionField { name:string;type:string;default:WireValue;layer:ParamLayer;range?:[number,number] }
export const EXTENSION_FIELDS=(nativeFields as ExtensionField[]).filter(f=>!['scene_layers','scene_curve'].includes(f.name));
export const EXTENSION_ENUMS:Record<string,readonly string[]>={
  diffusion_filter_family:['black_pro_mist','pro_mist','glimmerglass','cinebloom'],lens_loca_sign:['purple','green'],
  leak_kind:['off','auto','band','wash','spot'],date_imprint_data_placement:['gap','perfs'],overscan_perforation:['none','ks65'],
};
export type PhysicalExtensions=Record<string,WireValue>;
export function decodeExtensions(raw:unknown):PhysicalExtensions {
  const source=raw&&typeof raw==='object'?raw as Record<string,unknown>:{};
  return Object.fromEntries(EXTENSION_FIELDS.map(f=>{
    let value=source[f.name];
    if(typeof value!==typeof f.default||typeof value==='number'&&!Number.isFinite(value))value=f.default;
    if(typeof value==='number'&&f.range)value=Math.max(f.range[0],Math.min(f.range[1],value));
    if(f.type==='int'&&typeof value==='number')value=Math.round(value);
    if(typeof value==='string'&&(value.length>4096||EXTENSION_ENUMS[f.name]&&!EXTENSION_ENUMS[f.name]!.includes(value)))value=f.default;
    return[f.name,value as WireValue];
  }));
}
export function extensionWire(raw:unknown):WireField[]{const values=decodeExtensions(raw);return EXTENSION_FIELDS.map(f=>({name:f.name,value:values[f.name]!,layer:f.layer}));}
export const extensionGroup=(name:string)=>name.startsWith('diffusion_')?'diffusion':name.startsWith('lens_')?'lens':name.startsWith('leak_')?'leak':name.startsWith('overscan_')||name.startsWith('date_imprint_')?'edge':name==='grain_seed'?'grain':'print';
