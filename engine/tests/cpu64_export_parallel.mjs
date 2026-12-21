// Verify native CPU worker scheduling cannot change exported pixels or proof
// statistics. Pass a generated RGB chart, at least 16384 pixels, as input.
import {FramedHost} from './framed_host.mjs';
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
const [exe,resources,input,outArg]=process.argv.slice(2).map(p=>path.resolve(p));
await fs.mkdir(outArg,{recursive:true});const saved=process.env.SPEKTRAFILM_CPU_THREADS,rows=[];
const hash=b=>createHash('sha256').update(b).digest('hex');
function pngPixels(file){
 // Compare decoded samples: PNG timestamps/metadata may change between jobs.
 const blocks=[];let width=0,height=0;
 for(let at=8;at<file.length;){const n=file.readUInt32BE(at),type=file.toString('ascii',at+4,at+8),data=file.subarray(at+8,at+8+n);if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);assert.equal(data[8],16);assert.equal(data[9],2);assert.equal(data[12],0);}if(type==='IDAT')blocks.push(data);at+=12+n;}
 const raw=inflateSync(Buffer.concat(blocks)),stride=width*6,out=Buffer.alloc(stride*height);assert.equal(raw.length,(stride+1)*height);
 for(let y=0;y<height;y++){const filter=raw[y*(stride+1)];assert(filter<=4);for(let x=0;x<stride;x++){const a=x>=6?out[y*stride+x-6]:0,b=y?out[(y-1)*stride+x]:0,c=y&&x>=6?out[(y-1)*stride+x-6]:0;let add=0;if(filter===1)add=a;if(filter===2)add=b;if(filter===3)add=Math.floor((a+b)/2);if(filter===4){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);add=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}out[y*stride+x]=(raw[y*(stride+1)+1+x]+add)&255;}}
 return out;
}
try{
 for(const threads of [1,8]){
  process.env.SPEKTRAFILM_CPU_THREADS=String(threads);const host=new FramedHost(exe,resources,'native');
  try{
   const o=(await host.call('open',{path:input,params:{auto_exposure:false,glare_active:false}})).result;
   assert(o.width*o.height>=16384,'fixture must exercise parallel output tiles');
   for(const space of ['srgb','display-p3','prophoto','adobe-rgb','rec2020']){
    const file=path.join(outArg,`${threads}-${space}.png`);
    const params={session:o.session,source_path:input,path:file,format:'png16',overwrite:true,color_space:space,output_processor:'cpu',adjustments:{shadows:31,highlights:-22,vibrance:17,grainChromaReduction:50},geometry:{quarterTurns:1,crop:{x:.1,y:.05,width:.8,height:.9}}};
    const written=(await host.call('export_frame',params)).result;
    assert.equal(written.processing_device,'cpu');assert.equal(written.output_processor,'cpu');
    const proof=await host.call('render_proof',{...params,proof_long_edge:320,display:'srgb',generation:1});
    const row={threads,space,width:written.width,height:written.height,pixels:hash(pngPixels(await fs.readFile(file))),proof:hash(proof.payload),stats:proof.result.stats};rows.push(row);
    if(threads===8){const wanted=rows.find(r=>r.threads===1&&r.space===space);assert.deepEqual({...row,threads:1},wanted,`${space} worker count changed output`);}
   }
  }finally{host.close();}
 }
 await fs.writeFile(path.join(outArg,'parallel-report.json'),JSON.stringify({pass:true,rows},null,2));console.log('PASS CPU 1/8 workers: five PNG16 spaces and proofs have identical pixels; statistics match');
}finally{if(saved===undefined)delete process.env.SPEKTRAFILM_CPU_THREADS;else process.env.SPEKTRAFILM_CPU_THREADS=saved;}
