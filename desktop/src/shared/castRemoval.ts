import { clamp } from './params';

/** Residual scan colour correction, in log-density. This is not negative inversion. */
export interface CastRemoval { enabled: boolean; amount: number; red: number; green: number; blue: number }
export const CAST_REMOVAL_DEFAULT: CastRemoval = { enabled: false, amount: 100, red: 0, green: 0, blue: 0 };
export function decodeCastRemoval(value: unknown): CastRemoval {
  const o = value && typeof value === 'object' ? value as Partial<CastRemoval> : {};
  const n = (v: unknown, d: number, lo: number, hi: number) => typeof v === 'number' && Number.isFinite(v) ? clamp(v,lo,hi) : d;
  return { enabled: o.enabled === true, amount: n(o.amount,100,0,100), red:n(o.red,0,-.3,.3), green:n(o.green,0,-.3,.3), blue:n(o.blue,0,-.3,.3) };
}
export function castGains(value?: CastRemoval): [number,number,number] {
  const c=decodeCastRemoval(value);
  if(!c.enabled || !c.amount) return [1,1,1];
  const mean=(c.red+c.green+c.blue)/3;
  return [c.red,c.green,c.blue].map(v=>10**((v-mean)*c.amount/100)) as [number,number,number];
}
export const SRGB_TO_PHOTO=[.5293459,.3300728,.1405813,.0983743,.8734616,.0281641,.0168832,.1176725,.8654443];
const PHOTO_TO_SRGB=[2.03407588,-.727333627,-.306742253,-.228813069,1.231729148,-.002916079,-.008569822,-.153286502,1.161856324];
const matrix=(m:number[],c:number[])=>[0,1,2].map(i=>m[i*3]!*c[0]!+m[i*3+1]!*c[1]!+m[i*3+2]!*c[2]!);
export function correctCastLinear(linear:number[],gains:readonly number[],photo:boolean):number[] {
  const c=photo?linear:matrix(SRGB_TO_PHOTO,linear),corrected=c.map((v,i)=>v*gains[i]!);
  const y=(v:number[])=>v[0]!*.28804+v[1]!*.711874+v[2]!*.000086;
  const ratio=y(corrected)>1e-12?y(c)/y(corrected):1;
  const out=corrected.map(v=>v*ratio);return photo?out:matrix(PHOTO_TO_SRGB,out);
}
/** A user-picked neutral, measured in linear sRGB. Bradford-adapted to D50 ProPhoto. */
export function castFromNeutral(rgb: readonly number[]): CastRemoval {
  if(rgb.length!==3 || rgb.some(v=>!Number.isFinite(v)||v<=.003||v>=.97)) throw new Error('Choose an unclipped neutral midtone / 请选择没有截断的中性灰区域');
  const [r,g,b]=rgb as [number,number,number];
  const c=matrix(SRGB_TO_PHOTO,[r,g,b]);
  const mean=c.reduce((sum,v)=>sum+Math.log10(v),0)/3;
  const d=c.map(v=>mean-Math.log10(v));
  if(d.some(v=>Math.abs(v)>.3)) throw new Error('Cast exceeds the correction range; choose a neutral patch / 偏色超出校正范围，请重新选择中性区域');
  return {enabled:true,amount:100,red:d[0]!,green:d[1]!,blue:d[2]!};
}
export function neutralPatch(image:{width:number;height:number;data:Uint8Array;format?:string;colorSpace?:string},x:number,y:number):[number,number,number] {
  if(image.colorSpace?.toLowerCase()!=='srgb')throw new Error('Neutral sample must be sRGB');
  const wide=image.format==='rgba16',stride=wide?8:4,view=new DataView(image.data.buffer,image.data.byteOffset,image.data.byteLength);
  const centerX=Math.min(image.width-1,Math.floor(x*image.width)),centerY=Math.min(image.height-1,Math.floor(y*image.height));
  const sum=[0,0,0];let count=0;
  for(let py=Math.max(0,centerY-2);py<=Math.min(image.height-1,centerY+2);py++)for(let px=Math.max(0,centerX-2);px<=Math.min(image.width-1,centerX+2);px++) {
    for(let c=0;c<3;c++) {
      const at=(py*image.width+px)*stride+(wide?2:1)*c,v=wide?view.getUint16(at,true)/65535:image.data[at]!/255;
      if(v<.025||v>.985)throw new Error('Choose an unclipped neutral midtone / 请选择没有截断的中性灰区域');
      sum[c]!+=v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
    }count++;
  }
  return sum.map(v=>v/count) as [number,number,number];
}

