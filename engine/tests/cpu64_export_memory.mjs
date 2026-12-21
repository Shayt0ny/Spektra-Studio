import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import crypto from 'node:crypto';
import assert from 'node:assert/strict';
// Owned synthetic full-resolution export. A Windows job wrapper can constrain
// only this test host via CPU_TEST_HOST and CPU_TEST_LIMIT_MIB, without changing
// the machine's page file, other applications, precision or film settings.
import {FramedHost} from './framed_host.mjs';
const [exe,resources,outArg]=process.argv.slice(2);const out=path.resolve(outArg);fs.mkdirSync(out,{recursive:true});
const w=Number(process.env.CPU_TEST_WIDTH??6000),h=Number(process.env.CPU_TEST_HEIGHT??4000),input=path.join(out,`generated-${w}x${h}.png`);
function crc(b){let n=0xffffffff;for(const v of b){n^=v;for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);}return (n^0xffffffff)>>>0;}
function chunk(type,data){const body=Buffer.concat([Buffer.from(type),data]),b=Buffer.alloc(12+data.length);b.writeUInt32BE(data.length);body.copy(b,4);b.writeUInt32BE(crc(body),b.length-4);return b;}
if(!fs.existsSync(input)){const raw=Buffer.alloc((w*3+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*(w*3+1)+1+x*3;raw[p]=Math.round(255*x/(w-1));raw[p+1]=Math.round(255*y/(h-1));raw[p+2]=Math.round(255*((x*3+y)%w)/(w-1));}const ih=Buffer.alloc(13);ih.writeUInt32BE(w);ih.writeUInt32BE(h,4);ih[8]=8;ih[9]=2;fs.writeFileSync(input,Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]));}
const host=new FramedHost(path.resolve(exe),path.resolve(resources),'native',1800000);let report;
try{
 const hello=(await host.call('hello')).result;if(hello.capabilities.backend.working_precision!=='float64')throw Error('not FP64');
 const frame=path.join(out,'rendered.png');
 const result=(await host.call('export_frame',{source_path:input,path:frame,format:'png16',color_space:'srgb',output_processor:'cpu',overwrite:true,params:{auto_exposure:false,glare_active:false},adjustments:{shadows:25,highlights:-20,vibrance:15,grainChromaReduction:50},geometry:{quarterTurns:1},progress_id:'memory-test'})).result;
 assert.equal(result.processing_device,'cpu');assert.equal(result.output_processor,'cpu');
 assert.equal(result.width,h);assert.equal(result.height,w);assert(fs.statSync(frame).size>0);
 const memory=(await host.call('memory_report')).result;
 assert.equal(memory.persistent.sessions.length,0,'private export leaked a session');
 report={pass:true,input:{w,h},result,memory,hash:crypto.createHash('sha256').update(fs.readFileSync(frame)).digest('hex')};
 console.log(JSON.stringify({pass:true,input:{w,h},result,memory}));
}catch(e){report={pass:false,input:{w,h},error:String(e),stderr:host.stderr};console.log(JSON.stringify(report));process.exitCode=1;}
finally{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));try{await host.call('shutdown');}catch{}await new Promise(r=>setTimeout(r,300));console.log(host.stderr);host.close();}
