/** Embedded RGBA assets make recipes, batch copies and offline exports portable. */
export interface WatermarkAsset {width:number;height:number;rgba:string}
export interface Watermark {id:string;name:string;asset:WatermarkAsset;enabled:boolean;x:number;y:number;size:number;angle:number;opacity:number;color:string}
export const MAX_WATERMARKS=4;
export const MAX_WATERMARK_PIXELS=1048576;
export function decodeWatermarks(raw:unknown):Watermark[]{
  if(raw===undefined)return [];
  if(!Array.isArray(raw)||raw.length>MAX_WATERMARKS)throw new Error('A recipe supports up to four watermarks.');
  let total=0;const ids=new Set<string>();
  return raw.map(value=>{
    if(!value||typeof value!=='object')throw new Error('Invalid watermark.');
    const o=value as Record<string,unknown>,a=o.asset as WatermarkAsset|undefined;
    if(!a||!Number.isInteger(a.width)||!Number.isInteger(a.height)||a.width<1||a.height<1||a.width>1024||a.height>1024)throw new Error('Invalid watermark dimensions.');
    total+=a.width*a.height;
    const bytes=a.width*a.height*4;
    if(total>MAX_WATERMARK_PIXELS||typeof a.rgba!=='string'||a.rgba.length!==4*Math.ceil(bytes/3)||!/^[A-Za-z0-9+/]*={0,2}$/.test(a.rgba)||atob(a.rgba).length!==bytes)throw new Error('Invalid watermark pixels.');
    if(typeof o.id!=='string'||!o.id||o.id.length>128||ids.has(o.id))throw new Error('Invalid watermark identity.');ids.add(o.id);
    const n=(key:string,fallback:number,min:number,max:number)=>{const v=o[key]??fallback;if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw new Error(`Invalid watermark ${key}.`);return v;};
    return {id:o.id,name:typeof o.name==='string'?o.name.slice(0,128):'PNG',asset:{width:a.width,height:a.height,rgba:a.rgba},enabled:o.enabled!==false,x:n('x',.85,0,1),y:n('y',.9,0,1),size:n('size',.2,.005,2),angle:n('angle',0,-180,180),opacity:n('opacity',1,0,1),color:typeof o.color==='string'&&/^#[0-9a-f]{6}$/i.test(o.color)?o.color:''};
  });
}
export async function importWatermark(file:File):Promise<Watermark>{
  const signature=new Uint8Array(await file.slice(0,8).arrayBuffer());
  if(signature.join(',')!=='137,80,78,71,13,10,26,10')throw new Error('Choose a PNG image with transparency.');
  const bitmap=await createImageBitmap(file);
  try{
    const scale=Math.min(1,1024/bitmap.width,1024/bitmap.height),width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d',{colorSpace:'srgb'});if(!ctx)throw new Error('Cannot decode this PNG.');
    ctx.drawImage(bitmap,0,0,width,height);const bytes=ctx.getImageData(0,0,width,height).data;
    let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
    return {id:crypto.randomUUID(),name:file.name.replace(/\.png$/i,''),asset:{width,height,rgba:btoa(binary)},enabled:true,x:.85,y:.9,size:.2,angle:0,opacity:1,color:''};
  }finally{bitmap.close();}
}
export function watermarkActive(marks:Watermark[]|undefined){return marks?.some(m=>m.enabled&&m.opacity>0)??false;}

const LIBRARY_KEY='studio.watermarks.v1';
export function watermarkLibrary():Watermark[]{try{return decodeWatermarks(JSON.parse(localStorage.getItem(LIBRARY_KEY)??'[]'));}catch{return [];}}
export function saveWatermarkLibrary(marks:Watermark[]){const safe=decodeWatermarks(marks);localStorage.setItem(LIBRARY_KEY,JSON.stringify(safe));}
