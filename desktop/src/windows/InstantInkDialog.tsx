import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useRef, useState } from 'react';
import { tz } from '../i18n';
import { host } from '../host/client';
import { imageData, preview8 } from '../canvas/colorSpace';
import { beginGesture, setAdjustments, sessionStore, useSession } from '../state/session';
import { canvasGeometryFor, sourceGeometryFor } from '@shared/filmEdge';
import { GEOMETRY_DEFAULT } from '@shared/geometry';
import { filmStrengthWire } from '@shared/sidecar';
import { renderSeed } from '../host/renderSeed';
import { decodeInstantNotes, drawInstantInk, EMPTY_INSTANT_LAYER, INK_COLORS, INSTANT_PAPERS, instantBorderPreview, inInstantImage, type InkColor, type InkPoint, type InkStroke, type InstantKind, type InstantLayer, type PenTip } from '@shared/instantPaper';

export function InstantInkDialog({ kind, onClose }: { kind: InstantKind; onClose(): void }) {
  const [snapshot] = useState(() => structuredClone({ selection: sessionStore.getState().selection, session: sessionStore.getState().engineSession, sidecar: sessionStore.getState().sidecar, gate: sessionStore.getState().gate }));
  const selection = useSession(s => s.selection), stock = useSession(s => s.sidecar.params.filmStock), batch = useSession(s => s.batchExporting);
  const [layer, setLayer] = useState<InstantLayer>(() => structuredClone(snapshot.sidecar.adjustments.instantNotes?.[kind] ?? EMPTY_INSTANT_LAYER));
  const [history, setHistory] = useState<InstantLayer[]>([]), [redo, setRedo] = useState<InstantLayer[]>([]);
  const [color, setColor] = useState<InkColor>('black'), [tip, setTip] = useState<PenTip>('paint'), [width, setWidth] = useState(1);
  const [error, setError] = useState(''), [ready, setReady] = useState(false), [revision, setRevision] = useState(0);
  const canvas = useRef<HTMLCanvasElement>(null), background = useRef<HTMLCanvasElement | null>(null), committed = useRef<HTMLCanvasElement | null>(null), drawing = useRef<InkStroke | null>(null), raf = useRef(0);
  const pointerId = useRef<number | null>(null);
  const paper = INSTANT_PAPERS[kind], scale = 7;
  const valid = selection === snapshot.selection && stock === snapshot.sidecar.params.filmStock && !batch;
  const commit = (next: InstantLayer) => { setHistory(h => [...h.slice(-39), layer]);setRedo([]);setLayer(next); };
  useEffect(() => {
    let alive = true;
    if (!snapshot.session) return;
    const sc = snapshot.sidecar;
    const session = snapshot.session;
    void (async () => {
      await Promise.resolve();
      if (!alive) return;
      const image = await host().renderView(session, 'live', { adjustments: { ...sc.adjustments, instantNotes: {}, instantOutput:instantBorderPreview(sc.adjustments.instantOutput,kind) },
      geometry: canvasGeometryFor(sc.params, sc.geometry, snapshot.gate), source_geometry: sourceGeometryFor(sc.params, sc.geometry, snapshot.gate) ?? GEOMETRY_DEFAULT,
      ...filmStrengthWire(sc), ...(snapshot.selection?{stochastic_seed:renderSeed(snapshot.selection)}:{}), display: 'srgb', generation: 1_700_000_001, long_edge: 1000, instant_paper: true });
      if (!alive) return;
      const node = document.createElement('canvas');node.width = image.width;node.height = image.height;
      node.getContext('2d')!.putImageData(imageData(preview8(image)), 0, 0);background.current = node;setReady(true);
    })().catch(e => { if (alive) setError(String(e)); });
    return () => { alive = false;background.current = null;committed.current = null;cancelAnimationFrame(raf.current); };
  }, [kind,snapshot]);
  useEffect(() => {
    const target = canvas.current;if (!target) return;
    const c = committed.current ??= document.createElement('canvas');c.width=target.width;c.height=target.height;const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';ctx.fillRect(0, 0, c.width, c.height);
    if (background.current) ctx.drawImage(background.current, 0, 0, c.width, c.height);
    else {ctx.fillStyle = '#242629';ctx.fillRect(paper.x*scale, paper.y*scale, paper.imageWidth*scale, paper.imageHeight*scale);}
    drawInstantInk(ctx, layer, paper, scale);
  }, [layer, paper, ready]);
  // Pointer frames copy the cached paper/committed ink and draw only the
  // current stroke. No full-history redraw, host call or sidecar write.
  useEffect(() => {
    const c=canvas.current;if (!c || !committed.current) return;const ctx=c.getContext('2d')!;
    ctx.drawImage(committed.current,0,0);
    if (drawing.current) drawInstantInk(ctx,{...layer,strokes:[drawing.current]},paper,scale);
  }, [layer, paper, ready, revision]);
  const point = (e: React.PointerEvent<HTMLCanvasElement>): InkPoint => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [Math.max(0, Math.min(paper.width, (e.clientX-rect.left)/rect.width*paper.width)), Math.max(0, Math.min(paper.height, (e.clientY-rect.top)/rect.height*paper.height)), e.pointerType === 'pen' ? Math.max(.1, e.pressure) : .85];
  };
  const repaint = () => { if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0;setRevision(v => v+1); }); };
  const undo = () => {const previous = history.at(-1);if (!previous) return;setHistory(history.slice(0,-1));setRedo([...redo,layer]);setLayer(previous);};
  const redoStroke = () => {const next = redo.at(-1);if (!next) return;setRedo(redo.slice(0,-1));setHistory([...history,layer]);setLayer(next);};
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}><Dialog.Portal><Dialog.Overlay className="dialog-overlay" />
    <Dialog.Content className="dialog instant-ink-dialog" data-testid="instant-ink-dialog" aria-describedby="ink-description" onKeyDown={e => {
      e.stopPropagation();
      const key=e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) { e.preventDefault();if (key === 'y' || e.shiftKey) redoStroke();else undo(); }
    }}>
      <header className="ink-header"><Dialog.Title>{tz('To-sign / handwritten date', 'To 签／手写日期')}</Dialog.Title><Dialog.Close asChild><button className="btn">{tz('Cancel', '取消')}</button></Dialog.Close></header>
      <p className="caption" id="ink-description">{tz('Write on the white margin. Enable image signing to write over the photo. The original stays intact.', '在相纸白边书写；开启画面签绘后也可写在照片上。原图保持完整。')}</p>
      {snapshot.sidecar.adjustments.instantOutput?.[kind]?.border===false&&<p className="caption">{tz('The border is shown temporarily for writing. Margin ink stays saved and will reappear when you enable the paper border.','本页临时显示边框方便书写；白边笔迹仍会保存，开启相纸边框后重新显示。')}</p>}
      <div className="ink-layout"><div className="ink-paper-well">
        <canvas ref={canvas} width={Math.round(paper.width*scale)} height={Math.round(paper.height*scale)} data-testid="instant-ink-canvas"
          onPointerDown={e => {if (e.button!==0 || drawing.current || !ready || !valid || layer.strokes.length >= 128) return;const p = point(e);if (!layer.allowImage && inInstantImage(paper,p[0],p[1])) return;
            if (layer.strokes.reduce((n,s) => n+s.points.length,0) >= 8192) {setError(tz('Handwriting limit reached.', '已达到笔迹容量上限。'));return;}
            e.preventDefault();pointerId.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);drawing.current = { color, tip, width, points: [p] };repaint();}}
          onPointerMove={e => {const stroke=drawing.current;if (!stroke || e.pointerId!==pointerId.current) return;const p=point(e),last=stroke.points.at(-1)!;
            if (Math.hypot(p[0]-last[0],p[1]-last[1]) < .12) return;
            if (stroke.points.length < Math.min(2048,8192-layer.strokes.reduce((n,s) => n+s.points.length,0))) stroke.points.push(p);repaint();}}
          onPointerUp={e => {const stroke=drawing.current;if (!stroke || e.pointerId!==pointerId.current) return;drawing.current=null;pointerId.current=null;commit({...layer,strokes:[...layer.strokes,stroke]});}}
          onLostPointerCapture={() => {if(drawing.current){drawing.current=null;pointerId.current=null;repaint();}}}
          onPointerCancel={() => {drawing.current=null;pointerId.current=null;repaint();}} />
      </div><aside className="ink-tools">
        <div className="ink-palette" role="group" aria-label={tz('Ink colour', '墨水颜色')}>{(['gold','silver','black'] as const).map(c => <button type="button" key={c} aria-pressed={color===c} data-testid={`ink-${c}`} onClick={() => setColor(c)}><i style={{background:INK_COLORS[c]}} />{c==='gold'?tz('Gold','金色'):c==='silver'?tz('Silver','银色'):tz('Black','黑色')}</button>)}</div>
        <label>{tz('Pen tip','笔型')}<select value={tip} data-testid="ink-tip" onChange={e => setTip(e.target.value as PenTip)}><option value="fine">{tz('Fine signature','细字签字笔')}</option><option value="paint">{tz('To-sign paint pen','To 签油漆笔')}</option><option value="chisel">{tz('Chisel marker','斜头笔')}</option></select></label>
        <label>{tz('Width','笔粗')} <span>{width.toFixed(1)} mm</span><input aria-label={tz('Pen width','笔粗')} type="range" min="0.2" max="3" step="0.1" value={width} onChange={e => setWidth(Number(e.target.value))} /></label>
        <label className="ink-scope"><input type="checkbox" checked={layer.allowImage} data-testid="ink-image-scope" onChange={e => commit({...layer,allowImage:e.target.checked})} />{tz('Allow image signing','允许画面签绘')}</label>
        <div className="ink-edit-buttons"><button className="btn" disabled={!history.length} onClick={undo} data-testid="ink-undo">{tz('Undo','撤销')}</button><button className="btn" disabled={!redo.length} onClick={redoStroke}>{tz('Redo','重做')}</button><button className="btn" disabled={!layer.strokes.length} data-testid="ink-clear" onClick={() => commit({...layer,strokes:[]})}>{tz('Clear','清空')}</button></div>
        <p className="caption">{tz('Gold and silver use a fixed-light pigment finish on save. This cannot reproduce changing real-world viewing angles.', '保存后呈现金银颜料与固定光照反光；普通图片无法复现随观看角度变化的实物反射。')}</p>
        {!ready && !error && <p role="status">{tz('Preparing paper…','正在准备相纸…')}</p>}
        {(!valid || error) && <p className="caption" role="alert">{!valid?tz('Photo changed. Close and reopen this page.','照片已切换，请关闭后重新打开。'):error}</p>}
        <button className="btn primary" data-testid="ink-save" disabled={!valid || !ready} onClick={() => {
          const checked=decodeInstantNotes({[kind]:layer})[kind];if (!checked) {setError(tz('The drawing exceeds the supported limits.','笔迹超出支持范围。'));return;}
          const current=sessionStore.getState();if (current.selection !== snapshot.selection || current.engineSession !== snapshot.session || current.sidecar.params.filmStock !== stock || current.batchExporting) return;
          if(JSON.stringify(current.sidecar.adjustments.instantNotes?.[kind])!==JSON.stringify(checked)){beginGesture();setAdjustments(a => ({...a,instantNotes:{...a.instantNotes,[kind]:checked}}));}onClose();
        }}>{tz('Save handwriting','保存手写')}</button>
      </aside></div>
    </Dialog.Content></Dialog.Portal></Dialog.Root>;
}
