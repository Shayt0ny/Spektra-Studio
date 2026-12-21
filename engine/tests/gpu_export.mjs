// The selected hardware host owns preview, full export and proof. No second
// CPU physical session may be substituted for the resident full print.
import {FramedHost} from './framed_host.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';
const [exe,resources,input,out]=process.argv.slice(2).map(p=>path.resolve(p));await fs.mkdir(out,{recursive:true});
const h=new FramedHost(exe,resources,null);
try{
 const hello=(await h.call('hello')).result;assert.equal(hello.capabilities.backend.processing_device,'gpu');
 const frame=(await h.call('open',{path:input,params:{auto_exposure:false,grain_active:false,glare_active:false}})).result;
 const q={session:frame.session,source_path:input,format:'tiff16',color_space:'srgb',overwrite:true,adjustments:{shadows:25,vibrance:15},geometry:{quarterTurns:1}};
 await h.call('render_view',{session:frame.session,tier:'full',display:'srgb',format:'rgba16',adjustments:q.adjustments,geometry:q.geometry,generation:1});
 const written=(await h.call('export_frame',{...q,path:path.join(out,'default-gpu.tif')})).result;
 assert.equal(written.processing_device,'gpu');assert.equal(written.output_processor,'gpu');assert(written.print_cached);assert.equal(written.width,frame.height);assert.equal(written.height,frame.width);
 const proof=await h.call('render_proof',{...q,proof_long_edge:200,display:'srgb',generation:2});assert.equal(proof.result.output_processor,'gpu');assert(proof.result.print_cached);assert(proof.payload.length>0);
 const cpu=(await h.call('export_frame',{...q,path:path.join(out,'cpu-colour.tif'),output_processor:'cpu'})).result;assert.equal(cpu.processing_device,'gpu');assert.equal(cpu.output_processor,'cpu');assert(cpu.print_cached);
 const report={pass:true,backend:hello.capabilities.backend,written,proof:proof.result,cpu_colour:cpu};await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{h.close();}
