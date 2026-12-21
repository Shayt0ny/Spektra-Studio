import{useEffect,useState}from'react';
import * as Dialog from '@radix-ui/react-dialog';
import{settingsStore,useSettings}from'../state/settings';
import{useSession}from'../state/session';
import{useLighttable}from'../lighttable/review';
import{useTutorial}from'../state/tutorial';
import{platform}from'../platform';
import{inTauri}from'../host/transport';
import{tz}from'../i18n';
import{checkWindowsUpdate,type UpdateStatus}from'./updateCheck';
export const automaticUpdateDue=(now:number,last:number)=>!Number.isFinite(last)||last<=0||last>now||now-last>=86400000;
type Release=Extract<UpdateStatus,{version:string}>;
/** A notification and trusted download link, never an in-place installer. */
export function UpdateNotice(){
  const enabled=useSettings(s=>s.autoCheckUpdates),busy=useSession(s=>s.batchExporting||s.developing||s.redecoding||s.settingsOpen||s.exportOpen||s.aboutOpen||s.hostState.phase!=='ready');
  const review=useLighttable(s=>s.open),tutorial=useTutorial(s=>s.open);
  const [pending,setPending]=useState<Release|null>(null),[shown,setShown]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!enabled||!inTauri())return;
    let alive=true;
    const timer=setTimeout(()=>{void(async()=>{
      try{
        const info=await platform().appPaths(),now=Date.now();
        if(!alive||!/windows/i.test(info.os)||!automaticUpdateDue(now,settingsStore.getState().updateLastChecked))return;
        settingsStore.getState().set('updateLastChecked',now);
        const result=await checkWindowsUpdate(info.version);
        if(alive&&result.kind==='available')setPending(result);
      }catch{/* Automatic failures stay quiet; Settings offers an explicit retry. */}
    })();},20000);
    return()=>{alive=false;clearTimeout(timer);};
  },[enabled]);
  useEffect(()=>{
    if(!pending||shown||busy||review||tutorial)return;
    const timer=setInterval(()=>{if(!document.querySelector('[role=dialog],[role=menu]'))setShown(true);},500);
    return()=>clearInterval(timer);
  },[pending,shown,busy,review,tutorial]);
  const close=()=>{setShown(false);setPending(null);};
  const open=async(url:string)=>{setError('');try{await platform().openUrl(url);}catch(e){setError(String(e));}};
  return <Dialog.Root open={enabled&&!!pending&&shown&&!busy&&!review&&!tutorial} onOpenChange={value=>!value&&close()}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay"/><Dialog.Content className="dialog" data-testid="update-notice" data-update-notice aria-describedby="update-description" onKeyDown={e=>e.stopPropagation()}>
      <Dialog.Title asChild><h2>{tz('Windows update available','发现 Windows 新版本')} · {pending?.version}</h2></Dialog.Title>
      <div className="dialog-body"><Dialog.Description id="update-description">{tz('A new release is available from Shayt0ny/Spektra-Studio. Download the complete ZIP, close the application and extract it to a new folder. Your edits are kept separately.','Shayt0ny/Spektra-Studio 已发布新版本。下载完整压缩包后关闭程序，解压到新目录使用。已有调色记录保存在独立位置。')}</Dialog.Description><p className="caption">{pending?.asset}</p>{error&&<p role="alert">{error}</p>}</div>
      <div className="dialog-actions"><button className="btn" onClick={close}>{tz('Remind me later','稍后提醒')}</button><button className="btn" onClick={()=>pending&&void open(pending.url)}>{tz('Open release page','打开发布页面')}</button>{pending?.downloadUrl&&<button className="btn primary" onClick={()=>void open(pending.downloadUrl!)}>{tz('Download Windows ZIP','下载 Windows 压缩包')}</button>}</div>
    </Dialog.Content></Dialog.Portal>
  </Dialog.Root>;
}
