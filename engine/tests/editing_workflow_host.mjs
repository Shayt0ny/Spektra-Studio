// Generated chart only: real host display/cache, file pixels and control bypass.
import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {deflateSync,inflateSync} from 'node:zlib';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const [host,resources,output]=process.argv.slice(2).map(p=>resolve(p));
if(!output)throw Error('usage: editing_workflow_host.mjs host resources output');
await mkdir(output,{recursive:true});
function crc32(data){let crc=0xffffffff;for(const byte of data){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
function chunk(name,data){const body=Buffer.concat([Buffer.from(name),data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc32(body),body.length+4);return out;}
const width=512,height=64,raw=Buffer.alloc((width*3+1)*height),header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*(width*3+1)+1+x*3,v=x%256;raw[i]=x<256?v:0;raw[i+1]=x<256?v:255;raw[i+2]=x<256?v:0;}
const input=join(output,'synthetic-ramp-green.png');await writeFile(input,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('sRGB',Buffer.from([0])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
function png16Pixels(bytes){
  const blocks=[];let w,h,depth,type;
  for(let at=8;at<bytes.length;){const n=bytes.readUInt32BE(at),name=bytes.toString('ascii',at+4,at+8),data=bytes.subarray(at+8,at+8+n);if(name==='IHDR'){w=data.readUInt32BE();h=data.readUInt32BE(4);depth=data[8];type=data[9];assert.equal(data[12],0);}if(name==='IDAT')blocks.push(data);at+=12+n;}
  assert.equal(depth,16);assert.equal(type,2);const packed=inflateSync(Buffer.concat(blocks)),stride=w*6,out=Buffer.alloc(h*stride),bpp=6;
  const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
  for(let y=0;y<h;y++){const filter=packed[y*(stride+1)];for(let x=0;x<stride;x++){const i=y*stride+x,a=x>=bpp?out[i-bpp]:0,b=y?out[i-stride]:0,c=y&&x>=bpp?out[i-stride-bpp]:0;assert(filter<=4);out[i]=(packed[y*(stride+1)+1+x]+[0,a,b,Math.floor((a+b)/2),paeth(a,b,c)][filter])&255;}}
  return{w,h,out};
}
const child=spawn(host,['--resources',resources],{stdio:['pipe','pipe','pipe']});let buffer=Buffer.alloc(0),sequence=0,errors='';const pending=new Map();
child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-4000);});
child.stdout.on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);while(buffer.length>=8){const h=buffer.readUInt32LE(0),n=buffer.readUInt32LE(4);if(buffer.length<8+h+n)break;const header=JSON.parse(buffer.subarray(8,8+h)),payload=Buffer.from(buffer.subarray(8+h,8+h+n));buffer=buffer.subarray(8+h+n);const waiter=pending.get(header.id);if(waiter){pending.delete(header.id);clearTimeout(waiter.timer);if(header.ok)waiter.resolve({result:header.result,payload});else waiter.reject(Error(JSON.stringify(header.error)));}}});
child.on('error',error=>{for(const w of pending.values())w.reject(error);});
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence,body=Buffer.from(JSON.stringify({id,method,params})),prefix=Buffer.alloc(8);prefix.writeUInt32LE(body.length);pending.set(id,{resolve,reject,timer:setTimeout(()=>reject(Error(`timeout ${method}\n${errors}`)),30000)});child.stdin.write(Buffer.concat([prefix,body]));});}
try{
  const hello=(await call('hello')).result;assert(hello.view_options.includes('cast_removal'));assert(!hello.capabilities.backend.experimental_features.includes('divere_5219'));
  const opened=(await call('open',{path:input,params:{grain_active:false,glare_active:false,halation_active:false,auto_exposure:false}})).result,session=opened.session;
  const snapshot={session,tier:'full',no_film:true,display:'srgb',format:'rgba16',geometry:{},generation:1,adjustments:{}};
  const base=await call('render_view',snapshot);
  const disabled=await call('render_view',{...snapshot,generation:2,adjustments:{castRemoval:{enabled:false,red:.1,blue:-.1}}});assert(base.payload.equals(disabled.payload));
  const adjustments={shadows:65,highlights:-25,contrast:10,vibrance:20,castRemoval:{enabled:true,amount:65,red:-.06,green:-.02,blue:.08}};
  const preview=await call('render_view',{...snapshot,generation:3,adjustments}),repeat=await call('render_view',{...snapshot,generation:4,adjustments});assert(preview.payload.equals(repeat.payload));
  const file=join(output,'corrected-chart.png');const exported=(await call('export_frame',{session,path:file,format:'png16',color_space:'srgb',no_film:true,adjustments,geometry:{},generation:5})).result;
  const png=png16Pixels(await readFile(file));assert.equal(png.w,width);assert.equal(png.h,height);let maxDifference=0;
  for(let i=0;i<width*height;i++)for(let c=0;c<3;c++)maxDifference=Math.max(maxDifference,Math.abs(preview.payload.readUInt16LE(i*8+c*2)-png.out.readUInt16BE(i*6+c*2)));
  assert(maxDifference<=3,`preview/export mismatch ${maxDifference}`);
  await writeFile(join(output,'host-check.json'),JSON.stringify({pass:true,build:hello.build_info,input,exported,maxDifference,checks:['trial hidden','cast off identity','cached view deterministic','PNG16 pixels match display']},null,2));
  await call('close',{session});await call('shutdown');console.log(JSON.stringify({pass:true,maxDifference,output}));
}finally{child.kill();for(const w of pending.values())clearTimeout(w.timer);}
