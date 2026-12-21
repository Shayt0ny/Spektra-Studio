// Owned generated input only. Interleave two native CPU hosts, compare complete
// RGBA16 pixels and record cold/warm costs; no timing assertion on shared PCs.
import {FramedHost} from './framed_host.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [candidate,resources,input,report,baseline]=process.argv.slice(2).map(p=>path.resolve(p));
if(!candidate||!resources||!input||!report)throw Error('candidate resources generated-input report [baseline] required');
const arms=baseline?[['before',baseline],['after',candidate]]:[['candidate',candidate]];
const hosts=arms.map(([name,exe])=>({name,host:new FramedHost(exe,resources,'native',600000)}));
const rows=[];
const hash=b=>createHash('sha256').update(b).digest('hex');
try{
 for(const {host} of hosts){const h=(await host.call('hello')).result;assert.equal(h.capabilities.backend.render_core,'native-cpu-fp64');}
 for(const [name,effects] of [
  ['pointwise',{grain_active:false,glare_active:false,halation_active:false,dir_couplers_active:false,scanner_lens_blur:0,scanner_unsharp_amount:0}],
  ['spatial',{grain_active:false,glare_active:false,halation_active:true,dir_couplers_active:true,scanner_lens_blur:2,scanner_unsharp_radius:2,scanner_unsharp_amount:1}],
  ['grain',{glare_active:false,grain_active:true,halation_active:true,dir_couplers_active:true}],
 ]){
  const sessions=[];
  for(const arm of hosts){const t=performance.now(),opened=(await arm.host.call('open',{path:input,params:{auto_exposure:false,...effects}})).result;
   sessions.push({...arm,sid:opened.session,openMs:performance.now()-t});}
  try{
   for(let pass=0;pass<3;pass++)for(const arm of (pass%2?[...sessions].reverse():sessions)){
    await arm.host.call('set_params',{session:arm.sid,delta:{exposure_compensation_ev:pass*.25}});
    const t=performance.now();const rendered=await arm.host.call('render_view',{session:arm.sid,tier:'full',display:'srgb',format:'rgba16',generation:pass});
    const elapsed=performance.now()-t;
    const progress=(await arm.host.call('progress',{session:arm.sid})).result;
    const row={arm:arm.name,case:name,pass,openMs:arm.openMs,totalMs:elapsed,timings:rendered.result.timings_ms,hash:hash(rendered.payload),nodes:progress.node_times??{}};
    rows.push(row);console.log(JSON.stringify(row));
    if(baseline){const other=rows.find(r=>r.arm!==row.arm&&r.case===name&&r.pass===pass);if(other)assert.equal(row.hash,other.hash,`${name} pass ${pass}: CPU scheduling changed pixels`);}
   }
  }finally{for(const arm of sessions)await arm.host.call('close',{session:arm.sid});}
 }
 await fs.writeFile(report,JSON.stringify({pass:true,profile:!!process.env.SPEKTRAFILM_NODE_TIMINGS,rows},null,2));
}finally{for(const {host} of hosts)host.close();}
