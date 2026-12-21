// Frozen CPU physical print -> hardware postprocess, through the real host.
// Input must be an owned generated chart. The default must actually select a
// hardware device, not just label CPU-executed GPU-style kernels as "gpu".
import {FramedHost} from './framed_host.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const [exe,resources,input,out]=process.argv.slice(2).map(p=>path.resolve(p));
await fs.mkdir(out,{recursive:true});
const h=new FramedHost(exe,resources,'native');
try{
 const hello=(await h.call('hello')).result;
 assert.equal(hello.capabilities.backend.working_precision,'float64');
 const frame=(await h.call('open',{path:input,params:{auto_exposure:false,grain_active:false,glare_active:false}})).result;
 const request={session:frame.session,source_path:input,format:'tiff16',color_space:'srgb',overwrite:true,
  adjustments:{shadows:31,highlights:-22,vibrance:17,grainChromaReduction:50},
  geometry:{quarterTurns:1,crop:{x:.1,y:.05,width:.8,height:.9}}};
 const hybrid=(await h.call('export_frame',{...request,path:path.join(out,'hybrid.tif'),output_processor:'gpu'})).result;
 const fallback=!!process.env.HYBRID_EXPECT_CPU;
 assert.equal(hybrid.processing_device,'cpu');assert.equal(hybrid.output_processor,fallback?'cpu':'gpu');
 if(fallback){assert(hybrid.output_fallback);assert.equal(hybrid.timings_ms.transfer_bytes,0);}
 else{assert(hybrid.output_device&&!/native cpu|llvmpipe|lavapipe/i.test(hybrid.output_device),JSON.stringify(hybrid));
 assert(hybrid.timings_ms.transfer_bytes>=frame.width*frame.height*8,'physical print never crossed to the hardware device');}
 const cpu=(await h.call('export_frame',{...request,path:path.join(out,'cpu.tif'),output_processor:'cpu'})).result;
 assert.equal(cpu.processing_device,'cpu');assert.equal(cpu.output_processor,'cpu');assert(cpu.print_cached);
 assert.equal(hybrid.width,cpu.width);assert.equal(hybrid.height,cpu.height);
 const proof=(await h.call('render_proof',{...request,output_processor:'gpu',proof_long_edge:200,display:'srgb',generation:1}));
 assert.equal(proof.result.output_processor,fallback?'cpu':'gpu');assert(proof.result.print_cached);assert(proof.payload.length>0);
 const report={pass:true,physical:hello.capabilities.backend,hybrid,cpu,proof:proof.result};
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{h.close();}
