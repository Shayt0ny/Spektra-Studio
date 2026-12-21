import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {deflateSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {FramedHost} from './framed_host.mjs';
const [exe,resources,driver,output]=process.argv.slice(2).map(v=>v==='native'?v:resolve(v));
if(!output)throw Error('usage: cpu_pipeline_host.mjs host resources cpu-driver output');
await mkdir(output,{recursive:true});
const root=resolve(import.meta.dirname,'../..');
const ordinary=JSON.parse(await readFile(join(root,'modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json'),'utf8')).stocks;
const studies=JSON.parse(await readFile(join(root,'engine/resources_research/catalog.json'),'utf8')).stocks;
const catalog=[...ordinary,...studies];
function crc32(data){let crc=0xffffffff;for(const v of data){crc^=v;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return(crc^0xffffffff)>>>0;}
function chunk(name,data){const body=Buffer.concat([Buffer.from(name),data]),out=Buffer.alloc(data.length+12);out.writeUInt32BE(data.length);body.copy(out,4);out.writeUInt32BE(crc32(body),body.length+4);return out;}
const w=48,h=12,header=Buffer.alloc(13),raw=Buffer.alloc((w*3+1)*h);header.writeUInt32BE(w);header.writeUInt32BE(h,4);header[8]=8;header[9]=2;
const colours=[[255,0,0],[0,255,0],[0,0,255],[0,255,255],[255,0,255],[255,255,0],[160,145,125],[28,100,35]];
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const c=x<32?Array(3).fill(Math.round(x/31*255)):colours[(x-32)%colours.length];for(let ch=0;ch<3;ch++)raw[y*(w*3+1)+1+x*3+ch]=c[ch];}
const input=join(output,'synthetic-neutral-rgb-green.png');await writeFile(input,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('sRGB',Buffer.from([0])),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));
const cpu=new FramedHost(exe,resources,driver),gpu=new FramedHost(exe,resources);const rows=[];
try{
 const cpuHello=(await cpu.call('hello')).result,gpuHello=(await gpu.call('hello')).result;
 assert.equal(cpuHello.capabilities.backend.processing_device,'cpu');assert.equal(cpuHello.capabilities.backend.gpu_available,false);assert.equal(gpuHello.capabilities.backend.processing_device,'gpu');
 const recipes=catalog.filter(s=>s.stage==='filming').map(f=>({film:f.id,paper:f.monochrome?'ilford_multigrade_iv_rc':f.id==='kodak_vision3_500t'?'kodak_2383':f.targetPrint??'kodak_portra_endura',scan:f.type==='positive',monochrome:!!f.monochrome,research:!!f.research}));
 for(const paper of catalog.filter(s=>s.stage==='printing'))recipes.push({film:paper.monochrome?'kodak_tri_x_400':'kodak_portra_400',paper:paper.id,scan:false,monochrome:!!paper.monochrome,research:!!paper.research});
 let generation=1;
 for(const recipe of recipes){
  const params={film_stock:recipe.film,print_stock:recipe.paper,scan_film:recipe.scan,auto_exposure:false,grain_active:false,glare_active:false,halation_active:false,dir_couplers_active:!recipe.monochrome,overscan_active:false,date_imprint_active:false,scanner_unsharp_amount:0};
  const sessions=[];
  try{
   for(const host of [cpu,gpu])sessions.push((await host.call('open',{path:input,params})).result.session);
   const options={tier:'full',display:'srgb',format:'rgba16',instant_paper:false,adjustments:{shadows:25,highlights:-20,vibrance:15},geometry:{},generation:generation++};
   const a=await cpu.call('render_view',{...options,session:sessions[0]}),b=await gpu.call('render_view',{...options,session:sessions[1]});
   assert.equal(a.result.image.width,b.result.image.width);assert.equal(a.payload.length,b.payload.length);let max=0,sum=0;
   for(let i=0;i<a.payload.length;i+=8)for(let c=0;c<3;c++){const difference=Math.abs(a.payload.readUInt16LE(i+c*2)-b.payload.readUInt16LE(i+c*2));max=Math.max(max,difference);sum+=difference;}
   const mean=sum/(a.payload.length/8*3);rows.push({...recipe,maxCodes:max,meanCodes:mean,cpuHash:createHash('sha256').update(a.payload).digest('hex')});
   console.log(`${recipe.film} / ${recipe.paper}: CPU/GPU max ${max}, mean ${mean.toFixed(4)} codes`);
   assert(max<=32&&mean<1,`physical CPU/GPU mismatch: ${recipe.film} / ${recipe.paper}`);
   // A real output from every added film/paper must identify CPU execution.
   if(recipe.research){const file=join(output,`${recipe.film}--${recipe.paper}.png`),progress_id=`export-test-${generation}`;const result=(await cpu.call('export_frame',{session:sessions[0],source_path:input,path:file,format:'png16',color_space:'srgb',adjustments:options.adjustments,geometry:{},generation:generation++,progress_id})).result;assert.equal(result.processing_device,'cpu');const progress=cpu.events.filter(e=>e.progress_id===progress_id);assert.equal(progress.at(-1)?.fraction,1);for(let i=1;i<progress.length;i++)assert(progress[i].fraction>=progress[i-1].fraction);}
  }finally{for(let i=0;i<sessions.length;i++)await [cpu,gpu][i].call('close',{session:sessions[i]});}
 }
 assert(new Set(rows.map(r=>r.cpuHash)).size>30,'Film and paper recipes collapsed to the same image');
 assert.notEqual(rows.find(r=>r.film==='kodak_portra_400').cpuHash,rows.find(r=>r.film==='kodak_vision3_500t').cpuHash);
 await writeFile(join(output,'cpu-gpu-material-audit.json'),JSON.stringify({pass:true,cpu:cpuHello.capabilities.backend,gpu:gpuHello.capabilities.backend,input,uniqueRenders:new Set(rows.map(r=>r.cpuHash)).size,recipes:rows},null,2));
 console.log(JSON.stringify({pass:true,recipes:rows.length,added:rows.filter(r=>r.research).length,maximumCodes:Math.max(...rows.map(r=>r.maxCodes))}));
}finally{cpu.close();gpu.close();}
