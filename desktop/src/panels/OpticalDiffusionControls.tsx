import {HelpNote} from '../controls/HelpBubble';
import {ScrubSlider,Section,ToggleRow} from '../controls/controls';
import {tz} from '../i18n';
import {beginGesture,setParams,useSession} from '../state/session';

/** An optical PSF before film development, independent of film halation. */
export function OpticalDiffusionControls(){
  const p=useSession(s=>s.sidecar.params),batch=useSession(s=>s.batchExporting);
  const noFilm=useSession(s=>s.sidecar.noFilm),hello=useSession(s=>s.hello);
  const supported=!!hello;
  return <Section id="opticalDiffusion" title={tz('Optical diffusion','光学柔光镜')}
    onReset={()=>{beginGesture();setParams(q=>({...q,diffusionActive:false,diffusionStrength:.25}));}}
    resetEnabled={!batch&&!noFilm&&(p.diffusionActive||p.diffusionStrength!==.25)}>
    <ToggleRow label={tz('Optical diffusion','启用柔光镜')} on={p.diffusionActive}
      onChange={diffusionActive=>{beginGesture();setParams(q=>({...q,diffusionActive}));}} disabled={batch||noFilm||!supported} testId="optical-diffusion-active" />
    <ScrubSlider label={tz('Strength','强度')} value={p.diffusionStrength} range={[0,1]} zero={0} snap={.05}
      format={value=>`${Math.round(value*100)}%`} disabled={batch||noFilm||!supported||!p.diffusionActive}
      onChange={diffusionStrength=>setParams(q=>({...q,diffusionStrength}))} testId="optical-diffusion-strength" />
    <HelpNote>{tz('Scatters light before film development. A neutral, generic filter; independent of halation.','显影前散射光线的通用中性柔光镜，与胶片光晕独立。')}</HelpNote>
  </Section>;
}
