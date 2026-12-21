// Portable display-sRGB creative LUT. The table travels with the recipe;
// paper-density and camera-log tables have different input contracts.
export interface CreativeLut {
  version: 1;
  name: string;
  kind: '1d' | '3d';
  size: number;
  inputSpace: 'srgb';
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Standard .cube order: red changes fastest, then green, then blue. */
  table: number[];
  amount: number;
}
export const CREATIVE_LUT_MAX_TEXT = 8 * 1024 * 1024;
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const error = () => new Error('Invalid creative LUT: use a display-sRGB 1D (2–4096) or 3D (2–33) .cube table / 创意 LUT 无效：仅支持显示 sRGB 的 1D（2–4096）或 3D（2–33）.cube 表');
const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const numeric=(text:string)=>decimal.test(text)?Number(text):NaN;
const triple = (v: unknown): v is [number,number,number] => Array.isArray(v) && v.length === 3 && v.every(x=>finite(x)&&Math.abs(x)<=65536);
export function decodeCreativeLut(raw: unknown): CreativeLut | undefined {
  if(raw === undefined || raw === null) return undefined;
  if(!raw || typeof raw !== 'object' || Array.isArray(raw)) throw error();
  const q=raw as Partial<CreativeLut>;
  if(q.version!==1 || q.inputSpace!=='srgb' || !['1d','3d'].includes(q.kind??'') || !Number.isInteger(q.size) || q.size!<2 || q.size!>(q.kind==='3d'?33:4096) ||
    typeof q.name!=='string' || !q.name.trim() || q.name.length>120 || !triple(q.domainMin) || !triple(q.domainMax) || q.domainMin.some((v,i)=>q.domainMax![i]!-v<1e-9||Math.fround(q.domainMax![i]!)<=Math.fround(v)) ||
    !finite(q.amount)||q.amount<0||q.amount>100 || !Array.isArray(q.table) || q.table.length!==3*(q.kind==='3d'?q.size!**3:q.size!) || q.table.some(v=>!finite(v)||Math.abs(v)>16)) throw error();
  return {version:1,name:q.name.trim(),kind:q.kind!,size:q.size!,inputSpace:'srgb',domainMin:[...q.domainMin],domainMax:[...q.domainMax],table:[...q.table],amount:q.amount};
}
export function parseCube(text: string, fallbackName='Imported LUT'): CreativeLut {
  if(text.length>CREATIVE_LUT_MAX_TEXT)throw error();
  let kind: '1d'|'3d'|undefined, size=0, name=fallbackName.trim().slice(0,120)||'Imported LUT';
  let domainMin:[number,number,number]=[0,0,0],domainMax:[number,number,number]=[1,1,1];
  const seen=new Set<string>(),table:number[]=[];
  for(const original of text.replace(/^\uFEFF/,'').split(/\r?\n/)) {
    let quoted=false,comment=original.length;for(let i=0;i<original.length;i++){if(original[i]==='"')quoted=!quoted;else if(original[i]==='#'&&!quoted){comment=i;break;}}
    const line=original.slice(0,comment).trim();if(!line)continue;
    const values=line.split(/\s+/),key=values[0]!.toUpperCase();
    if(key==='TITLE') {const match=/^TITLE\s+"([^"\r\n]*)"\s*$/i.exec(line);if(!match||seen.has(key))throw error();seen.add(key);name=match[1]!.trim().slice(0,120)||name;continue;}
    if(key==='LUT_1D_SIZE'||key==='LUT_3D_SIZE') {if(kind||values.length!==2)throw error();kind=key==='LUT_1D_SIZE'?'1d':'3d';size=numeric(values[1]!);if(!Number.isInteger(size)||size<2||size>(kind==='3d'?33:4096))throw error();continue;}
    if(key==='DOMAIN_MIN'||key==='DOMAIN_MAX') {if(seen.has(key)||values.length!==4)throw error();seen.add(key);const domain=values.slice(1).map(numeric);if(!triple(domain))throw error();if(key==='DOMAIN_MIN')domainMin=domain;else domainMax=domain;continue;}
    if(key==='LUT_1D_INPUT_RANGE'||key==='LUT_3D_INPUT_RANGE') {if(seen.has('DOMAIN_MIN')||seen.has('DOMAIN_MAX')||values.length!==3)throw error();const lo=numeric(values[1]!),hi=numeric(values[2]!);if(!finite(lo)||!finite(hi))throw error();domainMin=[lo,lo,lo];domainMax=[hi,hi,hi];seen.add('DOMAIN_MIN');seen.add('DOMAIN_MAX');continue;}
    if(!kind||values.length!==3)throw error();
    const row=values.map(numeric);if(row.some(v=>!finite(v)||Math.abs(v)>16))throw error();table.push(...row);
    if(table.length>3*(kind==='3d'?size**3:size))throw error();
  }
  return decodeCreativeLut({version:1,name,kind,size,inputSpace:'srgb',domainMin,domainMax,table,amount:100})!;
}
const identities=new WeakMap<CreativeLut,boolean>();
export function creativeLutIdentity(lut: CreativeLut): boolean {
  const prior=identities.get(lut);if(prior!==undefined)return prior;
  let identity=lut.domainMin.every(v=>v===0)&&lut.domainMax.every(v=>v===1);
  if(identity)for(let i=0;i<lut.table.length;i++) {
    const ch=i%3,row=Math.floor(i/3),coordinate=lut.kind==='1d'?row:ch===0?row%lut.size:ch===1?Math.floor(row/lut.size)%lut.size:Math.floor(row/(lut.size*lut.size));
    if(Math.abs(lut.table[i]!-coordinate/(lut.size-1))>1e-8){identity=false;break;}
  }
  identities.set(lut,identity);return identity;
}
export function creativeLutActive(lut?: CreativeLut): boolean { return !!lut && lut.amount>0 && !creativeLutIdentity(lut); }
const sat=(v:number)=>Math.max(0,Math.min(1,v));
const photoDecode=(v:number)=>v<.03125?v/16:v**1.8;
const photoEncode=(v:number)=>v<1/512?v*16:v**(1/1.8);
const srgbDecode=(v:number)=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
const srgbEncode=(v:number)=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
// Bradford D65↔D50, same working-space conversion used by scan cast sampling.
const TO_PHOTO=[.5293459,.3300728,.1405813,.0983743,.8734616,.0281641,.0168832,.1176725,.8654443];
const TO_SRGB=[2.03407588,-.727333627,-.306742253,-.228813069,1.231729148,-.002916079,-.008569822,-.153286502,1.161856324];
const matrix=(m:readonly number[],c:readonly number[])=>[0,1,2].map(i=>m[i*3]!*c[0]!+m[i*3+1]!*c[1]!+m[i*3+2]!*c[2]!);
export function sampleCreativeLut(rgb: readonly number[], lut: CreativeLut): [number,number,number] {
  const p=rgb.map((v,c)=>sat((v-lut.domainMin[c]!)/(lut.domainMax[c]!-lut.domainMin[c]!))*(lut.size-1));
  const lo=p.map(Math.floor),hi=lo.map(v=>Math.min(v+1,lut.size-1)),f=p.map((v,c)=>v-lo[c]!);
  if(lut.kind==='1d')return [0,1,2].map(c=>lut.table[lo[c]!*3+c]!*(1-f[c]!)+lut.table[hi[c]!*3+c]!*f[c]!) as [number,number,number];
  const out:[number,number,number]=[0,0,0];
  for(let b=0;b<2;b++)for(let g=0;g<2;g++)for(let r=0;r<2;r++) {
    const weight=(r?f[0]!:1-f[0]!)*(g?f[1]!:1-f[1]!)*(b?f[2]!:1-f[2]!);
    const at=((b?hi[2]!:lo[2]!)*lut.size*lut.size+(g?hi[1]!:lo[1]!)*lut.size+(r?hi[0]!:lo[0]!))*3;
    for(let c=0;c<3;c++)out[c]!+=lut.table[at+c]!*weight;
  }
  return out;
}
export function applyCreativeLut(rgb: [number,number,number], lut: CreativeLut | undefined, space: 'srgb'|'prophoto'): [number,number,number] {
  if(!creativeLutActive(lut))return rgb;
  const source=space==='prophoto'?matrix(TO_SRGB,rgb.map(photoDecode)).map(srgbEncode):rgb;
  const sampled=sampleCreativeLut(source,lut!),amount=lut!.amount/100;
  const mixed=source.map((v,c)=>v+(sampled[c]!-v)*amount);
  return (space==='prophoto'?matrix(TO_PHOTO,mixed.map(srgbDecode)).map(photoEncode):mixed) as [number,number,number];
}
