import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useRef, useState } from 'react';
import { tz } from '../i18n';
import { host } from '../host/client';
import { imageData, preview8 } from '../canvas/colorSpace';
import { applyInstantComposition, sessionStore, useSession } from '../state/session';
import { filmStrengthWire } from '@shared/sidecar';
import { renderSeed } from '../host/renderSeed';
import { GEOMETRY_DEFAULT, isIdentity, outputPoint, outputSize } from '@shared/geometry';
import { constrainInstantPlacement, drawInstantInk, drawInstantPhoto, INSTANT_PAPERS, INSTANT_PLACEMENT, instantBorderPreview, instantPhotoRect, inInstantImage, reorientInstantPlacement, zoomInstantAt, type InstantKind, type InstantPlacement } from '@shared/instantPaper';

/** Two bounded native snapshots on entry; every gesture thereafter is local. */
export function InstantFramingDialog({kind,onClose}:{kind:InstantKind;onClose():void}){
  const [baseline]=useState(()=>sessionStore.getState().sidecar);
  const [snapshot]=useState(()=>structuredClone({selection:sessionStore.getState().selection,session:sessionStore.getState().engineSession,sidecar:baseline,tier:sessionStore.getState().badge==='full'?'full' as const:'live' as const}));
  const selection=useSession(s=>s.selection),sid=useSession(s=>s.engineSession),sidecar=useSession(s=>s.sidecar),batch=useSession(s=>s.batchExporting);
  const valid=selection===snapshot.selection&&sid===snapshot.session&&sidecar===baseline&&!batch;
  const paper=INSTANT_PAPERS[kind],scale=7;
  const [frame,setFrame]=useState(()=>snapshot.sidecar.adjustments.instantFraming?.[kind]??INSTANT_PLACEMENT),current=useRef(frame);
  const [whole,setWhole]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState('');
  const [steps,setSteps]=useState({undo:false,redo:false});
  const canvas=useRef<HTMLCanvasElement>(null),paperImage=useRef<HTMLCanvasElement|null>(null),fullPhoto=useRef<HTMLCanvasElement|null>(null),cropped=useRef<HTMLCanvasElement|null>(null);
  const ink=useRef<HTMLCanvasElement|null>(null);
  const photo=useRef({width:1,height:1}),raf=useRef(0),wheelTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const history=useRef<InstantPlacement[]>([]),redo=useRef<InstantPlacement[]>([]);
  const drag=useRef<{id:number;x:number;y:number;frame:InstantPlacement;w:number;h:number}|null>(null);
  // Record only the first effective move of a gesture. A click, a blocked
  // pan at the window edge or focus on a slider must not erase redo.
  const pendingGesture=useRef(false);
  const endWheel=()=>{
    if(wheelTimer.current)clearTimeout(wheelTimer.current);
    wheelTimer.current=null;
  };
  const remember=()=>{endWheel();pendingGesture.current=true;};
  const change=(value:InstantPlacement)=>{
    const next=constrainInstantPlacement(paper,photo.current,value),prev=current.current;
    if(next.x===prev.x&&next.y===prev.y&&next.turns===prev.turns&&next.zoom===prev.zoom&&next.flipH===prev.flipH)return;
    if(pendingGesture.current){
      history.current=[...history.current.slice(-39),prev];redo.current=[];
      pendingGesture.current=false;
      setSteps({undo:true,redo:false});
    }
    current.current=next;
    if(!raf.current)raf.current=requestAnimationFrame(()=>{raf.current=0;setFrame(current.current);});
  };
  useEffect(()=>{
    let alive=true;
    if(!snapshot.session)return;
    const base={adjustments:{...snapshot.sidecar.adjustments,instantNotes:{},instantOutput:instantBorderPreview(snapshot.sidecar.adjustments.instantOutput,kind)},geometry:GEOMETRY_DEFAULT,source_geometry:GEOMETRY_DEFAULT,
      ...filmStrengthWire(snapshot.sidecar),...(snapshot.selection?{stochastic_seed:renderSeed(snapshot.selection)}:{}),display:'srgb' as const,generation:1_710_000_001,long_edge:1600};
    const node=(image:Awaited<ReturnType<ReturnType<typeof host>['renderView']>>)=>{
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;c.getContext('2d')!.putImageData(imageData(preview8(image)),0,0);return c;
    };
    void (async()=>{
      // Skip a render if the dialog closed or React replayed the effect on mount.
      await Promise.resolve();
      if (!alive) return;
      const image=await host().renderView(snapshot.session!,snapshot.tier,{...base,instant_paper:false});if(!alive)return;
      fullPhoto.current=node(image);
      const card=await host().renderView(snapshot.session!,snapshot.tier,{...base,long_edge:1000,instant_paper:true});if(!alive)return;
      paperImage.current=node(card);
      const notes=snapshot.sidecar.adjustments.instantNotes?.[kind];
      if(notes?.strokes.length){
        // Ink lives in fixed paper coordinates. Rasterize once for this dialog
        // instead of replaying up to 8192 pressure samples on every pointer move.
        const layer=ink.current=document.createElement('canvas');
        layer.width=Math.round(paper.width*scale);layer.height=Math.round(paper.height*scale);
        drawInstantInk(layer.getContext('2d')!,notes,paper,scale);
      }
      setReady(true);
    })().catch(e=>{if(alive)setError(String(e));});
    return()=>{alive=false;cancelAnimationFrame(raf.current);if(wheelTimer.current)clearTimeout(wheelTimer.current);
      for(const ref of [paperImage,fullPhoto,cropped,ink]){if(ref.current)ref.current.width=ref.current.height=1;ref.current=null;}};
  },[kind,paper,snapshot]);
  // Changing the existing crop basis resamples once; dragging never does.
  const basis=whole?GEOMETRY_DEFAULT:snapshot.sidecar.geometry;
  useEffect(()=>{
    const src=fullPhoto.current;if(!ready||!src)return;
    const size={width:src.width,height:src.height},out=outputSize(basis,size),c=cropped.current??=document.createElement('canvas');
    c.width=out.width;c.height=out.height;photo.current=out;
    const ctx=c.getContext('2d')!,a=outputPoint(basis,{x:0,y:0},size),b=outputPoint(basis,{x:1,y:0},size),d=outputPoint(basis,{x:0,y:1},size);
    ctx.fillStyle='#000';ctx.fillRect(0,0,c.width,c.height);
    ctx.setTransform((b.x-a.x)*out.width/src.width,(b.y-a.y)*out.height/src.width,(d.x-a.x)*out.width/src.height,(d.y-a.y)*out.height/src.height,a.x*out.width,a.y*out.height);
    ctx.imageSmoothingQuality='high';ctx.drawImage(src,0,0);ctx.resetTransform();
    current.current=constrainInstantPlacement(paper,out,current.current);setFrame(current.current);
  },[basis,paper,ready]);
  useEffect(()=>{
    const c=canvas.current;if(!c)return;const ctx=c.getContext('2d')!;
    ctx.fillStyle='#f7f7f6';ctx.fillRect(0,0,c.width,c.height);
    if(paperImage.current)ctx.drawImage(paperImage.current,0,0,c.width,c.height);
    if(cropped.current)drawInstantPhoto(ctx,cropped.current,photo.current,paper,frame,scale);
    if(ink.current)ctx.drawImage(ink.current,0,0);
  },[frame,paper,ready]);
  useEffect(()=>{
    const c=canvas.current;if(!c||!ready||!valid)return;
    const wheel=(e:WheelEvent)=>{
      e.preventDefault();e.stopPropagation();
      const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?c.clientHeight:1);
      const zoom=Math.min(8,Math.max(1,current.current.zoom*Math.exp(-Math.max(-100,Math.min(100,delta))*.0025)));
      if(zoom===current.current.zoom)return;
      if(!wheelTimer.current)remember();else clearTimeout(wheelTimer.current);
      wheelTimer.current=setTimeout(()=>{wheelTimer.current=null;},180);
      const r=c.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*paper.width,y=(e.clientY-r.top)/r.height*paper.height;
      const at=inInstantImage(paper,x,y)?{x:(x-paper.x)/paper.imageWidth,y:(y-paper.y)/paper.imageHeight}:{x:.5,y:.5};
      change(zoomInstantAt(paper,photo.current,current.current,zoom,at));
    };
    c.addEventListener('wheel',wheel,{passive:false});return()=>c.removeEventListener('wheel',wheel);
    // Gesture data is held in refs; the listener does not change per frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[paper,ready,valid]);
  const stepUndo=(forward=false)=>{
    if (!ready || !valid || drag.current) return;
    const from=forward?redo.current:history.current,to=forward?history.current:redo.current;
    const value=from.pop();if(!value)return;
    endWheel();pendingGesture.current=false;
    to.push(current.current);change(value);
    setSteps({undo:!!history.current.length,redo:!!redo.current.length});
  };
  const reset=()=>{if(ready && valid){remember();change(INSTANT_PLACEMENT);}};
  return <Dialog.Root open onOpenChange={open=>{if(!open)onClose();}}><Dialog.Portal><Dialog.Overlay className="dialog-overlay"/>
    <Dialog.Content className="dialog instant-ink-dialog instant-frame-dialog" data-testid="instant-framing-dialog" aria-describedby="instant-frame-description" onKeyDown={e=>{
      e.stopPropagation();
      const key=e.key.toLowerCase();
      if((e.ctrlKey||e.metaKey)&&(key==='z'||key==='y')){e.preventDefault();stepUndo(key==='y'||e.shiftKey);}
    }}>
      <header className="ink-header"><Dialog.Title>{tz('Compose inside the paper','图窗取景')}</Dialog.Title><Dialog.Close asChild><button className="btn">{tz('Cancel','取消')}</button></Dialog.Close></header>
      <p className="caption" id="instant-frame-description">{tz('Drag the photo to choose the area. Wheel to zoom around the pointer. The paper and handwriting stay fixed.','拖动照片选择显示区域，滚轮围绕鼠标缩放；相纸和手写保持原位。')}</p>
      <div className="ink-layout"><div className="ink-paper-well framing-paper-well"><canvas ref={canvas} width={Math.round(paper.width*scale)} height={Math.round(paper.height*scale)} data-testid="instant-framing-canvas" tabIndex={0} aria-label={tz('Drag photo inside the instant window','在拍立得图窗内拖动照片')}
        onPointerDown={e=>{
          if(e.button!==0||!ready||!valid||drag.current)return;const r=e.currentTarget.getBoundingClientRect();
          const x=(e.clientX-r.left)/r.width*paper.width,y=(e.clientY-r.top)/r.height*paper.height;if(!inInstantImage(paper,x,y))return;
          e.preventDefault();e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);remember();
          drag.current={id:e.pointerId,x:e.clientX,y:e.clientY,frame:current.current,w:r.width,h:r.height};
        }}
        onPointerMove={e=>{const d=drag.current;if(!d||d.id!==e.pointerId)return;const rect=instantPhotoRect(paper,photo.current,d.frame);
          change({...d.frame,x:d.frame.x-(e.clientX-d.x)/(rect.width*d.w),y:d.frame.y-(e.clientY-d.y)/(rect.height*d.h)});}}
        onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}} onLostPointerCapture={()=>{drag.current=null;}}
        onDoubleClick={reset} onKeyDown={e=>{
          if (!ready || !valid) return;
          const dx=e.key==='ArrowLeft'?1:e.key==='ArrowRight'?-1:0,dy=e.key==='ArrowUp'?1:e.key==='ArrowDown'?-1:0;if(!dx&&!dy)return;
          e.preventDefault();if(!e.repeat)remember();const r=instantPhotoRect(paper,photo.current,current.current),step=e.shiftKey?.04:.01;
          change({...current.current,x:current.current.x+dx*step*paper.imageWidth/(r.width*paper.width),y:current.current.y+dy*step*paper.imageHeight/(r.height*paper.height)});
        }}/></div>
        <aside className="ink-tools">
          <label>{tz('Zoom','缩放')} <span>{Math.round(frame.zoom*100)}%</span><input type="range" min="1" max="8" step=".01" value={frame.zoom} data-testid="instant-framing-zoom" aria-label={tz('Photo zoom inside paper','相纸内照片缩放')} disabled={!ready||!valid}
            onPointerDown={remember} onKeyDown={e=>{if(!e.repeat)remember();}} onChange={e=>change(zoomInstantAt(paper,photo.current,current.current,Number(e.target.value)))}/></label>
          <div className="ink-edit-buttons"><button className="btn" data-testid="instant-framing-rotate" disabled={!ready||!valid} onClick={()=>{remember();change(reorientInstantPlacement(paper,photo.current,current.current,true));}}>{tz('Rotate 90°','旋转 90°')}</button>
            <button className="btn" data-testid="instant-framing-flip" disabled={!ready||!valid} aria-pressed={frame.flipH} onClick={()=>{remember();change(reorientInstantPlacement(paper,photo.current,current.current));}}>{tz('Flip','镜像')}</button></div>
          <div className="ink-edit-buttons framing-history">
            <button className="btn" data-testid="instant-framing-undo" disabled={!valid||!steps.undo} onClick={()=>stepUndo()}>{tz('Undo','撤销')}</button>
            <button className="btn" data-testid="instant-framing-redo" disabled={!valid||!steps.redo} onClick={()=>stepUndo(true)}>{tz('Redo','重做')}</button>
          </div>
          <button className="btn" data-testid="instant-framing-reset" disabled={!ready||!valid} onClick={reset}>{tz('Reset framing','重置取景')}</button>
          {!isIdentity(snapshot.sidecar.geometry)&&<label className="ink-scope"><input type="checkbox" data-testid="instant-framing-whole" checked={whole} onChange={e=>{endWheel();pendingGesture.current=false;setSteps({undo:false,redo:false});history.current=[];redo.current=[];current.current=INSTANT_PLACEMENT;setWhole(e.target.checked);}}/>{tz('Use the whole photograph','从整张照片重新取景')}</label>}
          <p className="caption">{kind==='mini'?'Instax mini':'Polaroid T-600'}<br/>{paper.width} × {paper.height} mm<br/>{tz('The image fills the fixed window without stretching. Each paper keeps its own framing.','图窗比例固定，照片不拉伸；两种相纸分别保存取景。')}</p>
          <p className="caption">{tz('This page shows the complete paper for framing. Final border and detail settings appear after Save; gestures use a local preview.','本页临时显示完整相纸方便取景；保存后显示最终边框与细节设置，手势使用本地预览。')}</p>
          {!ready&&!error&&<p role="status">{tz('Preparing preview…','正在准备预览…')}</p>}
          {(error||!valid)&&<p className="caption" role="alert">{!valid?tz('Photo changed. Close and reopen.','照片已变化，请关闭后重新打开。'):error}</p>}
          <button className="btn primary" data-testid="instant-framing-save" disabled={!ready||!valid} onClick={()=>{
            const now=sessionStore.getState();if(now.sidecar!==baseline||now.engineSession!==snapshot.session||now.selection!==snapshot.selection)return;
            if(applyInstantComposition(kind,current.current,basis))onClose();
          }}>{tz('Save framing','保存取景')}</button>
        </aside>
      </div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
