import {HelpNote} from '../controls/HelpBubble';
import {useRef,useState} from 'react';
import {Section,ScrubSlider,ToggleRow} from '../controls/controls';
import {useSession,sessionStore,beginGesture} from '../state/session';
import {useWatermarkUi,selectWatermark,changeWatermarks,type WatermarkStage} from '../state/watermarks';
import {importWatermark,watermarkLibrary,saveWatermarkLibrary,MAX_WATERMARKS,type Watermark} from '@shared/watermarks';
import {tz} from '../i18n';
export function WatermarksSection({stage='post'}:{stage?:WatermarkStage}){
  const marks=useSession(s=>stage==='scene'?s.sidecar.params.sceneWatermarks:s.sidecar.adjustments.watermarks)??[];
  const disabled=useSession(s=>!s.selection||!s.gate.upstream||s.batchExporting||!!s.pair&&(stage==='scene'||s.pairLayer!=='film')),ui=useWatermarkUi(s=>s);
  const [library,setLibrary]=useState(watermarkLibrary),[busy,setBusy]=useState(false),file=useRef<HTMLInputElement>(null);
  const selected=marks.find(m=>m.id===ui.selected&&ui.stage===stage);
  const change=(patch:Partial<Watermark>)=>selected&&changeWatermarks(list=>list.map(m=>m.id===selected.id?{...m,...patch}:m),stage);
  const add=(mark:Watermark)=>{beginGesture();const m={...mark,id:crypto.randomUUID()};changeWatermarks(list=>[...list,m],stage);selectWatermark(m.id,stage);};
  return <Section id={stage==='scene'?'sceneWatermarks':'watermarks'} title={stage==='scene'?tz('Negative signature / logo','负片签名／Logo'):tz('Signature / logo watermark','签名／Logo 水印')} defaultCollapsed onReset={()=>{beginGesture();changeWatermarks(()=>[],stage);selectWatermark(null,stage);}}>
    <HelpNote>{stage==='scene'?tz('Printed into the scene before film development.','在显影前加入场景，经过胶片成像。'):tz('Placed on the finished image, including exports.','加入成片，预览和导出使用同一水印。')}</HelpNote>
    <input ref={file} type="file" accept="image/png" hidden onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);try{add(await importWatermark(f));}catch(error){sessionStore.setState({status:String(error)});}finally{setBusy(false);}}}/>
    <button className="btn" disabled={disabled||busy||marks.length>=MAX_WATERMARKS} onClick={()=>file.current?.click()}>{busy?tz('Reading PNG…','正在读取 PNG…'):tz('Import transparent PNG','导入透明 PNG')}</button>
    {library.length>0&&<select aria-label={tz('Saved signatures','已保存签名')} value="" disabled={disabled||marks.length>=MAX_WATERMARKS} onChange={e=>{const m=library.find(m=>m.id===e.target.value);if(m)try{add(m);}catch(error){sessionStore.setState({status:String(error)});}}}><option value="">{tz('Add a saved signature…','添加已保存的签名…')}</option>{library.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select>}
    <div className="mask-list">{marks.map(m=><button className={'btn'+(selected?.id===m.id?' primary':'')} key={m.id} disabled={disabled} onClick={()=>selectWatermark(m.id,stage)}>{m.enabled?'●':'○'} {m.name}</button>)}</div>
    {selected&&<>
      <label className="row"><span className="row-label">{tz('Name','名称')}</span><input value={selected.name} maxLength={128} disabled={disabled} onFocus={()=>beginGesture()} onChange={e=>change({name:e.target.value})}/></label>
      <ToggleRow label={tz('Show watermark','显示水印')} on={selected.enabled} disabled={disabled} onChange={enabled=>{beginGesture();change({enabled});}}/>
      {(['x','y','size','angle','opacity']as const).map(key=><ScrubSlider key={key} label={{x:tz('Horizontal','水平位置'),y:tz('Vertical','垂直位置'),size:tz('Width','宽度'),angle:tz('Rotation','旋转'),opacity:tz('Opacity','不透明度')}[key]} value={selected[key]} range={key==='angle'?[-180,180]:key==='size'?[.005,2]:[0,1]} zero={key==='angle'?0:key==='opacity'?1:.5} snap={key==='angle'?1:.01} disabled={disabled} onChange={v=>change({[key]:v})} testId={`watermark-${stage}-${key}`}/>)}
      <ToggleRow label={tz('Single colour','单色签名')} on={!!selected.color} disabled={disabled} onChange={on=>{beginGesture();change({color:on?'#ffffff':''});}}/>
      {selected.color&&<input aria-label={tz('Signature colour','签名颜色')} type="color" value={selected.color} disabled={disabled} onChange={e=>{beginGesture();change({color:e.target.value});}}/>}
      <div className="mask-add"><button className="btn" disabled={disabled} onClick={()=>{try{const next=[...library.filter(m=>m.name!==selected.name),selected].slice(-MAX_WATERMARKS);saveWatermarkLibrary(next);setLibrary(next);}catch(error){sessionStore.setState({status:String(error)});}}}>{tz('Save for reuse','保存为常用签名')}</button>
      <button className="btn" disabled={disabled} onClick={()=>{beginGesture();changeWatermarks(list=>list.filter(m=>m.id!==selected.id),stage);selectWatermark(null,stage);}}>{tz('Delete','删除')}</button>
      <button className="btn" onClick={()=>selectWatermark(null,stage)}>{tz('Finish positioning','完成定位')}</button></div>
      <HelpNote>{tz('Drag the frame to move; drag its round handle to rotate. Hold Shift for 15° steps.','拖动画框移动，拖动圆柄旋转；按住 Shift 以 15° 为步进。')}</HelpNote>
    </>}
  </Section>;
}
