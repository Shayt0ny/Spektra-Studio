import {useEffect,useState} from 'react';
import {host} from '../host/client';
import {useSession} from '../state/session';
import {advanceProgress,type JobProgress} from '../shared/jobProgress';
import {tz} from '../i18n';
export function stageLabel(stage:string):string{
  const labels:Record<string,[string,string]>={queued:['Waiting','等待处理'],decode:['Decoding source','解码原片'],upload:['Preparing working pixels','准备工作图像'],ready:['Source loaded','原片读取完成'],prepare:['Preparing','准备中'],render:['Developing','正在显影'],develop:['Film and paper','胶片与相纸计算'],grade:['Applying adjustments','应用调色'],colour:['Converting output colour','转换输出色彩'],encode:['Encoding and saving','编码并保存'],done:['Complete','完成']};
  const label=labels[stage]??['Processing','处理中'];return tz(label[0]!,label[1]!);
}
export function OperationProgress({fraction,label,stage}:{fraction:number|null;label:string;stage:string}){
  const [seconds,setSeconds]=useState(0);
  useEffect(()=>{const start=Date.now(),timer=setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(timer);},[]);
  return <div className="operation-progress" role="status" data-testid="operation-progress" title={tz('Percentage estimates processing stages, not remaining time.','百分比根据处理阶段估计，不代表剩余时间。')}>
    <span>{label} · {stageLabel(stage)}{fraction!==null?` · ${Math.floor(fraction*100)}%`:''}{seconds>0?` · ${seconds}s`:''}</span>
    <progress max={1} value={fraction??undefined} aria-label={label}/>
  </div>;
}
export function ImportProgress(){
  const busy=useSession(s=>s.developing&&!s.engineSession),[job,setJob]=useState<JobProgress>({fraction:0,stage:'decode'});
  useEffect(()=>{let current='';return host().onEvent?.(event=>{
    if(typeof event.progress_id!=='string'||!event.progress_id.startsWith('import-'))return;
    if(event.progress_id!==current){if(event.fraction!==0)return;current=event.progress_id;setJob({fraction:0,stage:'decode'});}
    setJob(previous=>advanceProgress(previous,event,current));
  });},[]);
  return busy?<OperationProgress fraction={job.fraction} label={tz('Loading photograph','正在载入照片')} stage={job.stage}/>:null;
}
