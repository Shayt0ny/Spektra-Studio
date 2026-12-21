import {HelpNote} from '../controls/HelpBubble';
import { lazy, Suspense, useState } from 'react';
import { PillMenu, Section, ToggleRow } from '../controls/controls';
import { tz } from '../i18n';
import { beginGesture, setAdjustments, useSession } from '../state/session';
import { instantKind, INSTANT_PAPERS, INSTANT_OUTPUT_DEFAULT, type InstantOutputOptions } from '@shared/instantPaper';
const InkDialog=lazy(() => import('../windows/InstantInkDialog').then(m => ({default:m.InstantInkDialog})));
const FramingDialog=lazy(() => import('../windows/InstantFramingDialog').then(m => ({default:m.InstantFramingDialog})));
export function InstantPaperSection() {
  const kind=useSession(s => instantKind(s.sidecar.params.filmStock)), supported=useSession(s => s.hello?.view_options?.includes('instant_paper'));
  const disabled=useSession(s => !s.selection || !s.engineSession || s.batchExporting || !!s.pair || !!s.sidecar.noFilm || s.rawEditing);
  const notes=useSession(s => s.sidecar.adjustments.instantNotes), [open,setOpen]=useState<'ink'|'frame'|null>(null);
  const framingSupported=useSession(s=>s.hello?.view_options?.includes('instant_framing'));
  const outputSupported=useSession(s=>s.hello?.view_options?.includes('instant_output'));
  const savedOutput=useSession(s=>kind?s.sidecar.adjustments.instantOutput?.[kind]:undefined);
  if (!kind) return null;const paper=INSTANT_PAPERS[kind],output=savedOutput??INSTANT_OUTPUT_DEFAULT;
  const update=(patch:Partial<InstantOutputOptions>)=>{
    if(disabled||!outputSupported)return;
    if(Object.entries(patch).every(([key,value])=>output[key as keyof InstantOutputOptions]===value))return;
    beginGesture();setAdjustments(a=>({...a,instantOutput:{...a.instantOutput,[kind]:{...INSTANT_OUTPUT_DEFAULT,...a.instantOutput?.[kind],...patch}}}));
  };
  const resolutions=[0,1600,1200,800,600];
  if(!resolutions.includes(output.resolution))resolutions.push(output.resolution);
  const reason=outputSupported?undefined:tz('Update the engine for instant-paper output options.','请更新引擎以使用相纸输出选项。');
  return <Section id="instantPaper" title={tz('Instant paper', '拍立得相纸')}>
    <p className="caption instant-paper-size">{paper.width} × {paper.height} mm · {tz('Image','图窗')} {paper.imageWidth} × {paper.imageHeight} mm</p>
    <ToggleRow label={tz('Paper border','相纸边框')} on={output.border} onChange={border=>update({border})} disabled={disabled||!outputSupported} reason={reason} testId="instant-border" />
    <PillMenu label={tz('Photo resolution','照片分辨率')} value={output.resolution} onChange={resolution=>update({resolution})}
      options={resolutions.map(value=>({value,label:value===0?tz('Source detail','原图细节'):`${value} px`}))}
      disabled={disabled||!outputSupported} reason={reason} testId="instant-resolution" />
    {kind==='polaroid600'&&<ToggleRow label={tz('Historical T-600 response','历史 T-600 空间响应')} sublabel={tz('Reference approximation','参考近似')}
      on={output.mtf} onChange={mtf=>update({mtf})} disabled={disabled||!outputSupported} reason={reason} testId="instant-mtf" />}
    <details className="research-details"><summary>{tz('Paper output options','相纸输出说明')}</summary>
      <HelpNote>{tz('Photo resolution limits the detail long edge inside the image window; the final file dimensions stay unchanged. Source detail preserves the previous output.','照片分辨率限制图窗内成像细节的长边，最终文件尺寸不变；原图细节沿用之前的输出。')}</HelpNote>
      <HelpNote>{tz('Hiding the border keeps your framing and saved ink. Margin handwriting is hidden; image signing remains visible. The editors temporarily show the complete paper.','关闭边框仍保留取景与已存笔迹；白边笔迹隐藏，画面签绘保留。取景／手写页会临时显示完整相纸。')}</HelpNote>
      {kind==='polaroid600'&&<HelpNote>{tz('The spatial response is approximated from historical T-600 data. It does not reproduce a modern 600/i-Type batch or a complete camera lens.','空间响应依据历史 T-600 资料近似，不代表现代 600／i-Type 批次或整套相机镜头。')}</HelpNote>}
    </details>
    <div className="instant-paper-actions"><button className="btn" data-testid="instant-framing" disabled={disabled||!framingSupported} onClick={()=>setOpen('frame')}>{tz('Compose inside paper…','调整图窗取景…')}</button>
    <button className="btn" data-testid="instant-handwriting" disabled={disabled || !supported} onClick={() => setOpen('ink')}>{tz('To-sign / handwritten date…','To 签／手写日期…')}</button></div>
    {!!notes?.[kind]?.strokes.length && <p className="caption">{notes[kind]!.strokes.length} {tz('saved strokes','条已存笔迹')}{!output.border?tz(' · margin ink hidden',' · 白边笔迹已隐藏'):''}</p>}
    {!supported && <HelpNote>{tz('This engine does not support instant paper.','当前引擎不支持拍立得相纸。')}</HelpNote>}
    {open && <Suspense fallback={null}>{open==='frame'?<FramingDialog key={kind} kind={kind} onClose={()=>setOpen(null)}/>:<InkDialog key={kind} kind={kind} onClose={() => setOpen(null)} />}</Suspense>}
  </Section>;
}
