// CurveEditor.tsx — `Controls/CurveEditor.swift`: click to add a point, drag
// to move it, double-click (or drag off the plot) to remove it. The output
// histogram sits behind the curve.

import { useEffect, useMemo, useRef, useState } from 'react';
import { type CurveChannel, CURVES_IDENTITY,evaluateCurve, insertPoint, movePoint, removePoint } from '@shared/adjustments';
import { beginGesture, beginParameterInteraction, setParams,setAdjustments, setDecode, shownAdjustments, useSession } from '../state/session';
import { RAW_TONE_DEFAULT } from '@shared/rawTone';
import { useOutput } from '../canvas/output';
import { computeHistogram } from '../canvas/histogram';
import { t } from '../i18n';
import { NumberField } from '../controls/controls';

const S = 200;
const STROKE: Record<CurveChannel, string> = {
  rgb: 'var(--text)',
  luma: 'var(--hist-y)',
  red: 'var(--hist-r)',
  green: 'var(--hist-g)',
  blue: 'var(--hist-b)',
};

export function CurveEditor({ channel, stage='post' }: { channel: CurveChannel; stage?:'post'|'raw'|'scene' }) {
  const curve = useSession((s) => stage==='scene'?(s.sidecar.params.sceneCurves??CURVES_IDENTITY)[channel]:stage==='raw'?(s.sidecar.decode.rawTone??RAW_TONE_DEFAULT).curves[channel]:shownAdjustments(s).curves[channel]);
  const out = useOutput();
  const ref = useRef<SVGSVGElement>(null);
  const drag = useRef<number | null>(null);
  const interaction=useRef<ReturnType<typeof beginParameterInteraction>|null>(null);
  const keepUndo=useRef<(()=>void)|null>(null);
  const endInteraction=()=>{const end=interaction.current;interaction.current=null;keepUndo.current=null;end?.();};
  useEffect(()=>endInteraction,[]);
  const [readout, setReadout] = useState<string>('');
  const [selected,setSelected]=useState<number|null>(null);

  const at = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: 1 - (e.clientY - r.top) / r.height };
  };
  const set = (fn: (c: typeof curve) => typeof curve) => stage==='scene'?setParams(p=>({...p,sceneCurves:{...(p.sceneCurves??CURVES_IDENTITY),[channel]:fn((p.sceneCurves??CURVES_IDENTITY)[channel])}})):stage==='raw'?setDecode(d=>{const a=d.rawTone??RAW_TONE_DEFAULT;return{...d,rawTone:{...a,curves:{...a.curves,[channel]:fn(a.curves[channel])}}};}):setAdjustments((a) => ({ ...a, curves: { ...a.curves, [channel]: fn(a.curves[channel]) } }));

  const near = (p: { x: number; y: number }) => {
    let best = -1;
    let bd = 10 / S;
    curve.points.forEach(([x, y], i) => {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };

  const hist=useMemo(()=>{
  if (out && stage==='post') {
    const h = computeHistogram(out.data);
    const bins = channel === 'red' ? h.r : channel === 'green' ? h.g : channel === 'blue' ? h.b : h.y;
    const peak = Math.max(1, ...Array.from(bins).sort((a, b) => a - b).slice(-3, -2));
    return `M0 ${S}` + Array.from(bins, (v, i) => ` L${(i / 255) * S} ${S - (Math.min(v, peak) / peak) * S * 0.9}`).join('') + ` L${S} ${S} Z`;
  }return '';
  },[out,stage,channel]);
  const line = Array.from({ length: 101 }, (_, i) => {
    const x = i / 100;
    return `${i ? 'L' : 'M'}${x * S} ${S - evaluateCurve(curve, x) * S}`;
  }).join(' ');

  return (
    <div>
      <svg
        ref={ref}
        className="plot"
        viewBox={`0 0 ${S} ${S}`}
        style={{ aspectRatio: '1', cursor: 'crosshair', touchAction: 'none' }}
        data-testid={stage==='scene'?'scene-curve-editor':stage==='raw'?'raw-curve-editor':'curve-editor'}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture(e.pointerId);
          const p = at(e);
          endInteraction();keepUndo.current=beginGesture();interaction.current=beginParameterInteraction();
          let i = near(p);
          if (i < 0) {
            const r = insertPoint(curve, p.x, p.y);
            set(() => r.curve);
            i = r.index;
          }
          drag.current = i;
          setSelected(i);
        }}
        onPointerMove={(e) => {
          const p = at(e);
          setReadout(`${t('curveInput')}: ${Math.round(Math.min(Math.max(p.x, 0), 1) * 255)}  ${t('curveOutput')}: ${Math.round(evaluateCurve(curve, Math.min(Math.max(p.x, 0), 1)) * 255)}`);
          const i = drag.current;
          if (i == null) return;
          if(interaction.current?.isCurrent?.()===false){drag.current=null;endInteraction();return;}
          keepUndo.current?.();
          set((c) => movePoint(c, i, p.x, p.y));
        }}
        onPointerUp={(e) => {
          const p = at(e);
          const i = drag.current;
          drag.current = null;
          if(interaction.current?.isCurrent?.()===false){endInteraction();return;}
          // Dragged well off the plot: the point goes.
          if (i != null && (p.y < -0.1 || p.y > 1.1)){keepUndo.current?.();set((c) => removePoint(c, i));}
          endInteraction();
        }}
        onPointerCancel={()=>{drag.current=null;endInteraction();}}
        onLostPointerCapture={()=>{drag.current=null;endInteraction();}}
        onDoubleClick={(e) => {
          const i = near(at(e as unknown as React.PointerEvent));
          if (i >= 0) set((c) => removePoint(c, i));
        }}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} stroke="var(--plot-grid)" strokeWidth={0.5}>
            <line x1={g * S} y1={0} x2={g * S} y2={S} />
            <line x1={0} y1={g * S} x2={S} y2={g * S} />
          </g>
        ))}
        {hist && <path d={hist} fill={STROKE[channel]} fillOpacity={0.15} />}
        <line x1={0} y1={S} x2={S} y2={0} stroke="var(--plot-mid-grey)" strokeWidth={0.5} />
        <path d={line} fill="none" stroke={STROKE[channel]} strokeWidth={1.4} />
        {curve.points.map(([x, y], i) => (
          <circle key={i} cx={x * S} cy={S - y * S} r={3.5} fill="var(--card)" stroke={STROKE[channel]} strokeWidth={1.2} />
        ))}
      </svg>
      <div className="caption num">{readout || ' '}</div>
      {selected!==null&&curve.points[selected]&&<div className="row">
        <label className="caption">{t('curveInput')}<NumberField value={curve.points[selected]![0]*255} decimals={1} onCommit={v=>{beginGesture();set(c=>movePoint(c,selected,Math.max(0,Math.min(255,v))/255,c.points[selected]![1]));}}/></label>
        <label className="caption">{t('curveOutput')}<NumberField value={curve.points[selected]![1]*255} decimals={1} onCommit={v=>{beginGesture();set(c=>movePoint(c,selected,c.points[selected]![0],Math.max(0,Math.min(255,v))/255));}}/></label>
      </div>}
    </div>
  );
}
