import {spawn} from 'node:child_process';
export class FramedHost {
  buffer=Buffer.alloc(0);sequence=0;pending=new Map();stderr='';events=[];
  constructor(program,resources,cpu,timeoutMs=180000){
    this.timeoutMs=timeoutMs;
    const env={...process.env,LP_NUM_THREADS:'8'};delete env.SPEKTRAFILM_CPU_DRIVER;delete env.SPEKTRAFILM_NATIVE_CPU64;delete env.VK_DRIVER_FILES;delete env.VK_ICD_FILENAMES;
    this.child=spawn(program,['--resources',resources,...(cpu==='native'?['--cpu']:cpu?['--cpu-driver',cpu]:[])],{env,stdio:['pipe','pipe','pipe'],windowsHide:true});
    this.child.stderr.on('data',b=>{this.stderr=(this.stderr+b).slice(-6000);});
    this.child.stdout.on('data',b=>{this.buffer=Buffer.concat([this.buffer,b]);while(this.buffer.length>=8){const h=this.buffer.readUInt32LE(0),n=this.buffer.readUInt32LE(4);if(this.buffer.length<8+h+n)break;
      const header=JSON.parse(this.buffer.subarray(8,8+h)),payload=Buffer.from(this.buffer.subarray(8+h,8+h+n));this.buffer=this.buffer.subarray(8+h+n);const pending=this.pending.get(header.id);
      if(pending){this.pending.delete(header.id);clearTimeout(pending.timer);header.ok?pending.resolve({result:header.result,payload}):pending.reject(Error(JSON.stringify(header.error)));}
      else if(header.event==='progress'){this.events.push(header);if(this.events.length>2048)this.events.shift();}
    }});
    const fail=e=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(e);}this.pending.clear();};
    this.child.on('error',fail);this.child.on('exit',code=>fail(Error(`host exited ${code}\n${this.stderr}`)));
  }
  call(method,params={}){return new Promise((resolve,reject)=>{const id=++this.sequence,body=Buffer.from(JSON.stringify({id,method,params})),prefix=Buffer.alloc(8);prefix.writeUInt32LE(body.length);
    this.pending.set(id,{resolve,reject,timer:setTimeout(()=>{this.pending.delete(id);reject(Error(`timeout ${method}\n${this.stderr}`));},this.timeoutMs)});this.child.stdin.write(Buffer.concat([prefix,body]));
  });}
  close(){this.child.kill();for(const p of this.pending.values())clearTimeout(p.timer);this.pending.clear();}
}
