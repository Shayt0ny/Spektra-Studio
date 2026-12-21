// Opt-in real GPU export under a Windows job's per-process commit cap.
// GPU_TEST_REFUSAL=1 expects a clean refusal, then exports recoveryInput on
// the same live host. No machine-wide memory settings are changed.
import {FramedHost} from './framed_host.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const [wrapper,resources,input,out,recoveryInput]=process.argv.slice(2).map(v=>path.resolve(v));
await fs.mkdir(out,{recursive:true});
const h=new FramedHost(wrapper,resources,null,180000);
const closed=new Promise(resolve=>h.child.on('close',code=>resolve(code)));
try{
 const hello=(await h.call('hello')).result;assert.equal(hello.capabilities.backend.processing_device,'gpu');
 let resident,sourceBefore,paramsBefore;
 if(process.env.GPU_TEST_RESIDENT){
  resident=(await h.call('open',{path:input,params:{auto_exposure:false,glare_active:false}})).result.session;
  sourceBefore=(await h.call('render_source',{session:resident,long_edge:64,display:'srgb',format:'rgba16',generation:1})).payload;
  paramsBefore=JSON.stringify((await h.call('get_params',{session:resident})).result);
  const before=(await h.call('memory_report')).result;assert(before.raw_decode_cache.base_bytes>0,'resident RAW cache was not exercised');
 }
 let result,refusal;
 try{
  result=(await h.call('export_frame',{session:resident,source_path:input,path:path.join(out,'gpu.tif'),format:'tiff16',color_space:'srgb',overwrite:true,
   params:{auto_exposure:false,glare_active:false},adjustments:{shadows:25,highlights:-20,vibrance:15,grainChromaReduction:50},geometry:{}})).result;
 }catch(e){if(!process.env.GPU_TEST_REFUSAL)throw e;refusal=String(e);assert.match(refusal,/memory|budget|VkResult -2|commit/i);}
 if(process.env.GPU_TEST_REFUSAL){
  assert(refusal,'test did not exercise memory refusal');assert(recoveryInput,'recovery chart required');
  await assert.rejects(fs.stat(path.join(out,'gpu.tif')),{code:'ENOENT'});
  await h.call('memory_report',{release_idle:true,release_raw_cache:true});
  result=(await h.call('export_frame',{source_path:recoveryInput,path:path.join(out,'recovered.tif'),format:'tiff16',color_space:'srgb',overwrite:true,
   params:{auto_exposure:false,grain_active:false,glare_active:false},adjustments:{},geometry:{}})).result;
 }else{
  if(process.env.GPU_TEST_WIDTH)assert.equal(result.width,Number(process.env.GPU_TEST_WIDTH));
  if(process.env.GPU_TEST_HEIGHT)assert.equal(result.height,Number(process.env.GPU_TEST_HEIGHT));
 }
 assert(result.width>0&&result.height>0);assert.equal(result.processing_device,'gpu');assert.equal(result.output_processor,'gpu');
 const export_memory=(await h.call('memory_report')).result;
 if(resident){
  assert.equal(export_memory.raw_decode_cache.base_bytes,0);assert.equal(export_memory.raw_decode_cache.preview_bytes,0);
  const sourceAfter=(await h.call('render_source',{session:resident,long_edge:64,display:'srgb',format:'rgba16',generation:2})).payload;
  assert.deepEqual(sourceAfter,sourceBefore,'cache retirement changed resident decoded pixels');
  assert.equal(JSON.stringify((await h.call('get_params',{session:resident})).result),paramsBefore,'cache retirement changed the recipe');
  await h.call('close',{session:resident});
 }
 const memory=(await h.call('memory_report')).result;
 assert.equal(memory.persistent.sessions.length,0,'private export leaked a session');
 await h.call('shutdown');assert.equal(await closed,0);
 const peak=/CPU_TEST_PEAK_COMMIT_BYTES=(\d+) LIMIT_MIB=(\d+)/.exec(h.stderr);assert(peak,'native commit measurement missing');
 const report={pass:true,refusal,backend:hello.capabilities.backend,result,export_memory,memory,process_peak_commit_bytes:Number(peak[1]),process_limit_mib:Number(peak[2])};
 assert(report.process_peak_commit_bytes<report.process_limit_mib*1024**2);
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({pass:true,refusal,device:hello.capabilities.backend.gpu,width:result.width,height:result.height,
  process_peak_commit_mib:report.process_peak_commit_bytes/1024**2,process_limit_mib:report.process_limit_mib,pool:export_memory.pool}));
}finally{h.close();}
