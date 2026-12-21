import {HelpNote} from '../controls/HelpBubble';
import {Section,ScrubSlider,ToggleRow} from '../controls/controls';
import {useSession,setParams,beginGesture} from '../state/session';
import {EXTENSION_FIELDS,decodeExtensions,extensionGroup} from '../shared/upstreamFeatures';
import {tz} from '../i18n';
import {useState} from 'react';
import {CurveEditor} from './CurveEditor';
const labels:Record<string,[string,string]>={
  minilab_active:['Calibrated minilab print','校准迷你冲印'],negative_hue_active:['Recover negative hue','负片色相重建'],
  scan_hdr_headroom:['Slide scan headroom','反转片扫描高光余量'],scan_hdr_stretch:['Stretch slide scan','反转片扫描伸展'],scan_hdr_output_scale:['Scan output gain','扫描输出增益'],
  grain_seed:['Grain pattern','颗粒样式'],diffusion_filter_active:['Named diffusion filter','启用命名柔光镜'],diffusion_filter_family:['Filter family','柔光镜类型'],
  diffusion_filter_strength:['Strength','柔光强度'],diffusion_filter_spatial_scale:['Spread','整体扩散范围'],diffusion_filter_halo_warmth:['Halo warmth','光晕暖度'],
  diffusion_filter_core_intensity:['Core intensity','核心强度'],diffusion_filter_core_size:['Core size','核心大小'],diffusion_filter_halo_intensity:['Halo intensity','光晕强度'],diffusion_filter_halo_size:['Halo size','光晕大小'],diffusion_filter_bloom_intensity:['Bloom intensity','泛光强度'],diffusion_filter_bloom_size:['Bloom size','泛光大小'],
  lens_aberrations_active:['Lens character','启用镜头特性'],lens_field_curvature_um:['Field curvature · µm','场曲 · µm'],lens_astigmatism_um:['Astigmatism · µm','像散 · µm'],lens_field_exponent:['Field progression','边缘变化曲线'],lens_sharp_radius:['Sharp centre radius','清晰中心半径'],lens_coma_um:['Coma · µm','彗差 · µm'],lens_spherical_amount:['Spherical aberration','球差强度'],lens_spherical_um:['Spherical spread · µm','球差范围 · µm'],lens_lateral_ca_r:['Red lateral colour','红色横向色差'],lens_lateral_ca_b:['Blue lateral colour','蓝色横向色差'],lens_loca_um:['Longitudinal colour · µm','轴向色差 · µm'],lens_loca_sign:['Fringe colour','色边方向'],lens_loca_highlight_gate:['Highlight restriction','高光限制'],
  leak_kind:['Light leak','漏光类型'],leak_amount:['Leak strength','漏光强度'],leak_rate:['Occurrence','出现概率'],leak_front:['Front light share · −1 auto','正面光比例 · −1 自动'],leak_seed:['Leak pattern','漏光样式'],leak_edge:['Edge burn','独立边缘漏光'],
  overscan_perforation:['Perforation','齿孔类型'],overscan_falloff:['Gate light falloff','片门边缘衰减'],date_imprint_data_placement:['Data placement','拍摄数据位置'],date_imprint_data_leader:['Roll leader text','卷首数据'],
};
const choices:Record<string,[string,string][]>={
  diffusion_filter_family:[['black_pro_mist','Black Pro-Mist'],['pro_mist','Pro-Mist'],['glimmerglass','Glimmerglass'],['cinebloom','CineBloom']],
  lens_loca_sign:[['purple','Purple / green'],['green','Green / purple']],
  leak_kind:[['off','关闭 / Off'],['auto','自动 / Auto'],['band','条带 / Band'],['wash','漫射 / Wash'],['spot','斑点 / Spot']],
  overscan_perforation:[['none','标准 / Standard'],['ks65','65mm KS']],date_imprint_data_placement:[['gap','帧间 / Gap'],['perfs','孔间 / Perforations']],
};
export function UpstreamControls({group}:{group:string}) {
  const p=useSession(s=>s.sidecar.params),disabled=useSession(s=>!s.selection||s.batchExporting||!s.gate.upstream);
  const values=decodeExtensions(p.extensions),fields=EXTENSION_FIELDS.filter(f=>extensionGroup(f.name)===group);
  const titles:Record<string,[string,string]>={diffusion:['Diffusion filters','命名柔光镜'],lens:['Lens character','镜头特性'],leak:['Light leaks','漏光'],edge:['Film edge details','片边细节'],print:['Print and slide scan','印相与反转片扫描'],grain:['Grain pattern','颗粒样式']};
  const title=titles[group]??['Optical controls','光学控制'];
  const set=(key:string,value:string|number|boolean)=>setParams(q=>({...q,extensions:{...decodeExtensions(q.extensions),[key]:value}}));
  return <Section id={`upstream-${group}`} title={tz(...title)} defaultCollapsed onReset={()=>{beginGesture();setParams(q=>({...q,extensions:{...decodeExtensions(q.extensions),...Object.fromEntries(fields.map(f=>[f.name,f.default]))}}));}}>
    {fields.map(f=>{const label=labels[f.name]??[f.name,f.name];const value=values[f.name]!;
      if(typeof value==='boolean')return <ToggleRow key={f.name} label={tz(...label)} on={value} disabled={disabled} onChange={v=>{beginGesture();set(f.name,v);}} testId={f.name}/>;
      if(choices[f.name])return <label className="row" key={f.name}><span className="row-label">{tz(...label)}</span><select aria-label={tz(...label)} value={String(value)} disabled={disabled} onChange={e=>{beginGesture();set(f.name,e.target.value);}}>{choices[f.name]!.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>;
      if(typeof value==='number')return <ScrubSlider key={f.name} label={tz(...label)} value={value} range={f.range??[0,1]} zero={Number(f.default)} snap={f.type==='int'?1:.01} disabled={disabled} onChange={v=>set(f.name,f.type==='int'?Math.round(v):v)} testId={f.name}/>;
      return <label className="row" key={f.name}><span className="row-label">{tz(...label)}</span><input aria-label={tz(...label)} value={String(value)} disabled={disabled} maxLength={512} onFocus={()=>beginGesture()} onChange={e=>set(f.name,e.target.value)}/></label>;
    })}
    {group==='print'&&values.minilab_active&&<HelpNote>{tz('Qualified minilab pair: Portra 400 → Portra Endura. Other pairs retain optical printing.','已校准迷你冲印配对：Portra 400 → Portra Endura；其他配对使用光学印相。')}</HelpNote>}
    {(group==='leak'||group==='grain')&&<button type="button" className="btn" disabled={disabled} onClick={()=>{beginGesture();set(group==='leak'?'leak_seed':'grain_seed',crypto.getRandomValues(new Uint32Array(1))[0]!&0x7fffffff);}}>{tz('Shuffle pattern','重新抽取样式')}</button>}
  </Section>;
}
export function SceneCurveSection(){const [channel,setChannel]=useState<'rgb'|'luma'|'red'|'green'|'blue'>('rgb');const disabled=useSession(s=>!s.selection||s.batchExporting||!s.gate.upstream);
  return <Section id="sceneCurve" title={tz('Scene curve','显影前场景曲线')} defaultCollapsed onReset={()=>{beginGesture();setParams(p=>({...p,sceneCurves:undefined}));}}>
    <div className="mask-add">{(['rgb','luma','red','green','blue']as const).map(ch=><button type="button" className={'btn'+(channel===ch?' primary':'')} key={ch} disabled={disabled} onClick={()=>setChannel(ch)}>{ch.toUpperCase()}</button>)}</div>
    <div style={{pointerEvents:disabled?'none':undefined,opacity:disabled?.5:1}}><CurveEditor channel={channel} stage="scene"/></div><HelpNote>{tz('Before film · both axes −8 to +8 stops; centre is middle grey.','胶片显影前 · 两轴均为 −8 至 +8 档；中心为中灰。')}</HelpNote>
  </Section>;
}

export function ContrastMaskSection(){
  const mask=useSession(s=>s.sidecar.params.contrastMask),disabled=useSession(s=>!s.selection||s.batchExporting||!s.gate.toneMask||!s.sidecar.params.printEffects);
  const change=(patch:Partial<typeof mask>)=>setParams(p=>({...p,contrastMask:{...p.contrastMask,...patch}}));
  return <Section id="contrastMask" title={tz('Print contrast mask','印相对比度蒙版')} defaultCollapsed>
    <ToggleRow label={tz('Enable contrast mask','启用对比度蒙版')} on={mask.active} disabled={disabled} onChange={active=>{beginGesture();change({active});}}/>
    {(['highlights','shadows','core','scale']as const).map(key=><ScrubSlider key={key} label={{highlights:tz('Highlights','高光'),shadows:tz('Shadows','阴影'),core:tz('Core','核心'),scale:tz('Scale','范围')}[key]} value={mask[key]} range={key==='scale'?[.002,.12]:[0,3]} zero={key==='core'?1:key==='scale'?.03:0} snap={key==='scale'?.002:.1} disabled={disabled||!mask.active} onChange={v=>change({[key]:v})}/>)}
  </Section>;
}
