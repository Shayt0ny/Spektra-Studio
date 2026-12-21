import type {FileMetadata} from './protocol';
export type CaptureField='camera'|'lens'|'iso'|'shutter'|'aperture'|'focal'|'dimensions'|'captured';
export interface CaptureInformation {summary:string;rows:{key:CaptureField;value:string}[]}
const positive=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0;
const clean=(value:unknown)=>typeof value==='string'?[...value.slice(0,320)].map(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127?' ':char).join('').trim():'';
const number=(value:number,digits=1)=>Number(value.toFixed(digits)).toString();
export function captureInformation(metadata:FileMetadata|null|undefined,size:{width:number;height:number}|null|undefined):CaptureInformation|null{
  const m=metadata??{},rows:CaptureInformation['rows']=[],brief:string[]=[];
  const make=clean(m.make),model=clean(m.model);
  const camera=model.toLocaleLowerCase().startsWith(make.toLocaleLowerCase())?model:[make,model].filter(Boolean).join(' ');
  if(camera)rows.push({key:'camera',value:camera});
  const lens=clean(m.lens);if(lens)rows.push({key:'lens',value:lens});
  if(positive(m.iso)){const value=`ISO ${number(m.iso,0)}`;rows.push({key:'iso',value});brief.push(value);}
  if(positive(m.shutter_s)){
    const value=m.shutter_s<.5?`1/${Math.round(1/m.shutter_s)} s`:`${number(m.shutter_s,3)} s`;
    rows.push({key:'shutter',value});brief.push(value);
  }
  if(positive(m.aperture)){const value=`f/${number(m.aperture)}`;rows.push({key:'aperture',value});brief.push(value);}
  if(positive(m.focal_mm)){const value=`${number(m.focal_mm)} mm`;rows.push({key:'focal',value});brief.push(value);}
  if(size&&positive(size.width)&&positive(size.height)&&Number.isInteger(size.width)&&Number.isInteger(size.height))
    rows.push({key:'dimensions',value:`${size.width} × ${size.height}`});
  const captured=clean(m.datetime_original);if(captured)rows.push({key:'captured',value:captured});
  if(!rows.length)return null;
  return {summary:brief.join(' · ')||camera||rows.find(row=>row.key==='dimensions')?.value||lens,rows};
}
