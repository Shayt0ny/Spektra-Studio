import {useSceneProjection} from './sceneProjection';
import {useRef} from 'react';
import {type Point} from '@shared/geometry';
import {useSession,sessionStore,beginGesture} from '../state/session';
import {useWatermarkUi,changeWatermarks} from '../state/watermarks';
import type {Layout} from './Canvas';
export function WatermarkOverlay({layout,dpr}:{layout:Layout;dpr:number}){
  const ui=useWatermarkUi(s=>s),marks=useSession(s=>ui.stage==='scene'?s.sidecar.params.sceneWatermarks:s.sidecar.adjustments.watermarks);
  const selection=useSession(s=>s.selection),disabled=useSession(s=>!s.gate.upstream||s.batchExporting||!!s.pair&&(ui.stage==='scene'||s.pairLayer!=='film')),mark=marks?.find(m=>m.id===ui.selected);
  const ref=useRef<SVGSVGElement>(null),drag=useRef<{frame:string|null;rotate:boolean;point:Point;x:number;y:number;angle:number;offset:number}|null>(null);
  const projection=useSceneProjection(ui.stage==='scene'&&!!mark);
  if(!mark||disabled||!mark.enabled||ui.stage==='scene'&&!projection.ready)return null;
  const toView=(p:Point)=>{const q=ui.stage==='scene'?projection.toOutput(p):p;return{x:(layout.offset.x+q.x*layout.outSize.width)/dpr,y:(layout.offset.y+q.y*layout.outSize.height)/dpr};};
  const fromView=(e:React.PointerEvent)=>{const r=ref.current!.getBoundingClientRect(),p={x:((e.clientX-r.left)*dpr-layout.offset.x)/layout.outSize.width,y:((e.clientY-r.top)*dpr-layout.offset.y)/layout.outSize.height};return ui.stage==='scene'?projection.fromOutput(p):p;};
  const aspect=ui.stage==='scene'?(projection.native?.width??layout.native.width)/(projection.native?.height??layout.native.height):layout.outSize.width/layout.outSize.height;
  const angle=mark.angle*Math.PI/180,w=mark.size,h=mark.size*aspect*mark.asset.height/mark.asset.width;
  const rotate=(dx:number,dy:number)=>toView({x:mark.x+Math.cos(angle)*dx-Math.sin(angle)*dy/aspect,y:mark.y+Math.sin(angle)*dx*aspect+Math.cos(angle)*dy});
  const corners=[rotate(-w/2,-h/2),rotate(w/2,-h/2),rotate(w/2,h/2),rotate(-w/2,h/2)],centre=toView(mark),handle=rotate(0,-h/2-.04),top=rotate(0,-h/2);
  return <svg ref={ref} className="watermark-overlay" width="100%" height="100%" data-testid="watermark-overlay" style={{position:'absolute',inset:0,pointerEvents:'none'}}
    onPointerDown={e=>{if(e.button!==0)return;e.stopPropagation();e.preventDefault();beginGesture();e.currentTarget.setPointerCapture(e.pointerId);const p=fromView(e);drag.current={frame:selection,rotate:(e.target as SVGElement).dataset.rotate==='true',point:p,x:mark.x,y:mark.y,angle:mark.angle,offset:Math.atan2((p.y-mark.y),(p.x-mark.x)*aspect)*180/Math.PI};}}
    onPointerMove={e=>{const d=drag.current;if(!d||d.frame!==sessionStore.getState().selection)return;e.stopPropagation();const p=fromView(e);changeWatermarks(list=>list.map(m=>{if(m.id!==mark.id)return m;if(d.rotate){let a=d.angle+Math.atan2(p.y-d.y,(p.x-d.x)*aspect)*180/Math.PI-d.offset;if(e.shiftKey)a=Math.round(a/15)*15;a=((a+180)%360+360)%360-180;return{...m,angle:a};}return{...m,x:Math.max(0,Math.min(1,d.x+p.x-d.point.x)),y:Math.max(0,Math.min(1,d.y+p.y-d.point.y))};}),ui.stage);}}
    onPointerUp={e=>{e.stopPropagation();drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
    <polygon points={corners.map(p=>`${p.x},${p.y}`).join(' ')} fill="transparent" stroke="white" strokeWidth="1.5" strokeDasharray="5 3" style={{pointerEvents:'all',cursor:'move'}}/>
    <line x1={top.x} y1={top.y} x2={handle.x} y2={handle.y} stroke="white"/>
    <circle data-rotate="true" cx={handle.x} cy={handle.y} r="7" fill="var(--accent)" stroke="white" style={{pointerEvents:'all',cursor:'grab'}}/>
    <circle cx={centre.x} cy={centre.y} r="3" fill="white"/>
  </svg>;
}
