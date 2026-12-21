// Exercise the packaged host boundary without a GPU/driver prerequisite.
import {FramedHost} from './framed_host.mjs';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const [exe,resources,input,output]=process.argv.slice(2).map(v=>resolve(v));
await mkdir(output,{recursive:true});
const root=resolve(import.meta.dirname,'../..');
const ordinary=JSON.parse(await readFile(join(root,'modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json'),'utf8')).stocks;
const studies=JSON.parse(await readFile(join(root,'engine/resources_research/catalog.json'),'utf8')).stocks;
const catalog=[...ordinary,...studies];
const host=new FramedHost(exe,resources,'native');const rows=[];
try{
 const hello=(await host.call('hello')).result;
 assert.equal(hello.capabilities?.backend?.working_precision,'float64',JSON.stringify(hello));
 assert.equal(hello.capabilities.backend.processing_device,'cpu');
 assert.equal(hello.capabilities.backend.gpu_available,false);
 const recipes=catalog.filter(s=>s.stage==='filming').map(f=>({film:f.id,paper:f.monochrome?'ilford_multigrade_iv_rc':f.id==='kodak_vision3_500t'?'kodak_2383':f.targetPrint??'kodak_portra_endura',scan:f.type==='positive',monochrome:!!f.monochrome,research:!!f.research}));
 for(const p of catalog.filter(s=>s.stage==='printing'))recipes.push({film:p.monochrome?'kodak_tri_x_400':'kodak_portra_400',paper:p.id,scan:false,monochrome:!!p.monochrome,research:!!p.research});
 for(const recipe of recipes){
  const opened=(await host.call('open',{path:input,params:{film_stock:recipe.film,print_stock:recipe.paper,scan_film:recipe.scan,auto_exposure:false,grain_active:false,glare_active:false,halation_active:false,dir_couplers_active:!recipe.monochrome,overscan_active:false}})).result;
  try{
   const {payload}=await host.call('render_view',{session:opened.session,tier:'full',display:'srgb',format:'rgba16',adjustments:{shadows:25,highlights:-20,vibrance:15},geometry:{},generation:rows.length+1});
   assert(payload.length>0);
   const hash=createHash('sha256').update(payload).digest('hex');
   if(recipe.research){const file=join(output,`${recipe.film}--${recipe.paper}.png`);const r=(await host.call('export_frame',{session:opened.session,source_path:input,path:file,format:'png16',overwrite:true,color_space:'srgb',adjustments:{vibrance:15},geometry:{},generation:1})).result;assert.equal(r.processing_device,'cpu');}
   rows.push({...recipe,hash});console.log(`${rows.length}: ${recipe.film} / ${recipe.paper}`);
  }finally{await host.call('close',{session:opened.session});}
 }
 // Complete stochastic/default chain. The withdrawn experimental grain model
 // must remain rejected rather than being revived by the new executor.
 for(const grain_model of ['standard']){
  const o=(await host.call('open',{path:input,params:{grain_model,auto_exposure:false}})).result;
  try{assert((await host.call('render_view',{session:o.session,tier:'full',display:'srgb',format:'rgba16',adjustments:{grainChromaReduction:50},geometry:{},generation:100})).payload.length>0);}finally{await host.call('close',{session:o.session});}
 }
 await assert.rejects(host.call('open',{path:input,params:{grain_model:'film'}}),/withdrawn/);
 const unique=new Set(rows.map(r=>r.hash)).size;assert(unique>=35,`${unique} distinct material results`);
 await writeFile(join(output,'native-report.json'),JSON.stringify({pass:true,backend:hello.capabilities.backend,recipes:rows.length,unique,added:rows.filter(r=>r.research).length,rows},null,2));
 console.log(JSON.stringify({pass:true,recipes:rows.length,unique,added:rows.filter(r=>r.research).length}));
}finally{host.close();}
