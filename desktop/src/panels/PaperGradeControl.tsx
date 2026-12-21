import {HelpNote} from '../controls/HelpBubble';
import {PillMenu} from '../controls/controls';
import {tz} from '../i18n';
import {beginGesture,setParams,useSession} from '../state/session';
import {PAPER_GRADES,normalizePaperGrade,paperGradeLabel,SILVER_PAPER} from '@shared/paperGrades';

export function PaperGradeControl(){
  const p=useSession(s=>s.sidecar.params),catalog=useSession(s=>s.catalog);
  const noFilm=useSession(s=>s.sidecar.noFilm),batch=useSession(s=>s.batchExporting);
  if(p.printStock!==SILVER_PAPER||!catalog.isMonochrome(p.filmStock)||p.scanFilm||p.digitalIntermediate||p.divereInversion||noFilm)return null;
  return <div data-testid="paper-grade-control">
    <PillMenu label={tz('Paper contrast grade','相纸反差级别')} value={String(normalizePaperGrade(p.paperGrade))}
      options={PAPER_GRADES.map(value=>({value:String(value),label:paperGradeLabel(value)}))}
      disabled={batch} testId="paper-grade" onChange={value=>{if(Number(value)!==p.paperGrade){beginGesture();setParams(q=>({...q,paperGrade:Number(value)}));}}}/>
    <HelpNote>{tz('00 is softest; 5 is hardest. Half grades interpolate the filter pack and exposure. Grade 2 is the neutral default.','00 最柔和，5 最硬；半级通过滤色与曝光插值。2 级保持默认中性结果。')}</HelpNote>
  </div>;
}
