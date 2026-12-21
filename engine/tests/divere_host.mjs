// Real framed host, generated PNG only. No user edits or photographs.
import {spawn} from 'node:child_process';
import {mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const [host,resources,input,output]=process.argv.slice(2).map(p=>resolve(p));
if(!output)throw new Error('usage: divere_host.mjs host.exe resources pure-green.png output-directory');
await mkdir(output,{recursive:true});
const child=spawn(host,['--resources',resources],{stdio:['pipe','pipe','pipe']});
let buffer=Buffer.alloc(0),sequence=0,errors='';const pending=new Map();
child.stderr.on('data',chunk=>{errors=(errors+chunk).slice(-4000)});
child.stdout.on('data',chunk=>{
  buffer=Buffer.concat([buffer,chunk]);
  while(buffer.length>=8){const h=buffer.readUInt32LE(0),n=buffer.readUInt32LE(4);if(buffer.length<8+h+n)break;
    const header=JSON.parse(buffer.subarray(8,8+h)),payload=Buffer.from(buffer.subarray(8+h,8+h+n));buffer=buffer.subarray(8+h+n);
    const waiter=pending.get(header.id);if(waiter){pending.delete(header.id);clearTimeout(waiter.timer);if(header.ok)waiter.resolve({result:header.result,payload});else waiter.reject(new Error(JSON.stringify(header.error)));}
  }
});
child.on('error',e=>{for(const w of pending.values())w.reject(e)});
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence,body=Buffer.from(JSON.stringify({id,method,params})),prefix=Buffer.alloc(8);prefix.writeUInt32LE(body.length);pending.set(id,{resolve,reject,timer:setTimeout(()=>reject(new Error(`timeout: ${method}\n${errors}`)),30000)});child.stdin.write(Buffer.concat([prefix,body]));});}
function center(frame){const {width,height,format}=frame.result.image;const bytes=format==='rgba16'?2:1;const offset=(Math.floor(height/2)*width+Math.floor(width/2))*4*bytes;return [0,1,2].map(c=>bytes===2?frame.payload.readUInt16LE(offset+2*c)/65535:frame.payload[offset+c]/255);}
try{
  const hello=(await call('hello')).result;assert(hello.capabilities.backend.experimental_features.includes('divere_5219'));
  const opened=(await call('open',{path:input})).result,session=opened.session;
  const defaults=(await call('get_params',{session})).result.params;
  const params={...defaults,film_stock:'kodak_vision3_500t',print_stock:'kodak_2383',auto_exposure:false,grain_active:false,glare_active:false,halation_active:false,dir_couplers_active:true,scanner_unsharp_amount:0};
  const snapshot={session,tier:'full',display:'srgb',format:'rgba16',params,adjustments:{},geometry:{},generation:1};
  const print=await call('render_view',snapshot);
  const scanParams={...params,divere_inversion:true,film_input_illuminant:'balanced'};
  const scan=await call('render_view',{...snapshot,params:scanParams,generation:2});
  const again=await call('render_view',{...snapshot,params:scanParams,generation:3});assert(scan.payload.equals(again.payload));assert(again.result.print_cached);
  const printRGB=center(print),scanRGB=center(scan);assert(scanRGB[1]>scanRGB[0]+.25);assert(scanRGB[0]<printRGB[0]-.1);
  const file=join(output,`synthetic-scan-${Date.now()}.png`);
  const exported=(await call('export_frame',{session,path:file,format:'png16',color_space:'srgb',params:scanParams,adjustments:{},geometry:{},generation:4})).result;
  assert((await stat(file)).size>100);assert(exported.width===512&&exported.height===512);
  await writeFile(join(output,'host-check.json'),JSON.stringify({build:hello.build_info,input:input,printRGB,scanRGB,exported},null,2));
  await call('close',{session});await call('shutdown');
  console.log(JSON.stringify({pass:true,printRGB,scanRGB,exported:file}));
}finally{child.kill();for(const w of pending.values())clearTimeout(w.timer);}
