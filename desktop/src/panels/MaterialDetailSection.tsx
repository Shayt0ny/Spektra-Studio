import {HelpNote} from '../controls/HelpBubble';
import { PillMenu, Section, ToggleRow } from '../controls/controls';
import { tz } from '../i18n';
import { beginGesture, setAdjustments, useSession } from '../state/session';
import { hasMaterialMtf, MATERIAL_DETAIL_DEFAULT, supportsMaterialDetail, type MaterialDetailOptions } from '@shared/materialDetail';

/** Separate opt-in presentation controls, scoped to the selected research film. */
export function MaterialDetailSection(){
  const stock=useSession(s=>s.sidecar.params.filmStock);
  const saved=useSession(s=>supportsMaterialDetail(stock)?s.sidecar.adjustments.materialDetail?.[stock]:undefined);
  const supported=useSession(s=>s.hello?.view_options?.includes('material_detail'));
  const disabled=useSession(s=>!s.selection||!s.engineSession||s.batchExporting||!!s.pair||!!s.sidecar.noFilm||s.rawEditing);
  if(!supportsMaterialDetail(stock))return null;
  const value=saved??MATERIAL_DETAIL_DEFAULT,hasMtf=hasMaterialMtf(stock);
  const update=(patch:Partial<MaterialDetailOptions>)=>{
    if(disabled||!supported||Object.entries(patch).every(([key,v])=>value[key as keyof MaterialDetailOptions]===v))return;
    beginGesture();setAdjustments(a=>({...a,materialDetail:{...a.materialDetail,[stock]:{...MATERIAL_DETAIL_DEFAULT,...a.materialDetail?.[stock],...patch}}}));
  };
  const resolutions=[0,3000,2000,1600,1200,800];if(!resolutions.includes(value.resolution))resolutions.push(value.resolution);
  const reason=supported?undefined:tz('Update the engine for research-film detail controls.','请更新引擎以使用研究胶片细节选项。');
  return <Section id="materialDetail" title={tz('Film spatial detail · test','胶片空间细节 · 测试')} defaultCollapsed>
    {hasMtf?<ToggleRow label={tz('Manufacturer response','厂家空间响应')} sublabel={tz('Reference approximation','参考近似')}
      on={value.mtf} onChange={mtf=>update({mtf})} disabled={disabled||!supported} reason={reason} testId="material-detail-mtf" />
      :<HelpNote>{tz('No usable manufacturer MTF curve is available for this study. Use the optional detail limit below.','此研究版本暂无可用的厂家 MTF 曲线，可手动选择下方细节上限。')}</HelpNote>}
    <PillMenu label={tz('Detail long edge','细节长边上限')} value={value.resolution} onChange={resolution=>update({resolution})}
      options={resolutions.map(resolution=>({value:resolution,label:resolution===0?tz('Source detail','原图细节'):`${resolution} px`}))}
      disabled={disabled||!supported} reason={reason} testId="material-detail-resolution" />
    <details className="research-details"><summary>{tz('Detail study scope','细节研究说明')}</summary>
      <HelpNote>{tz('Optional and saved separately for each film. Source detail with the response off retains the previous output. The final file dimensions stay unchanged.','选项默认关闭，按胶片分别保存；关闭空间响应并选择原图细节时沿用之前的输出，最终文件尺寸不变。')}</HelpNote>
      {hasMtf&&<HelpNote>{tz('The manufacturer MTF chart is approximated and can include increased mid-frequency contrast. This is not a simple blur or a calibrated camera/film/print chain.','依据厂家 MTF 图表近似空间响应，可包含中频反差增强；并非单纯模糊，也非已标定的相机／胶片／冲印整链路。')}</HelpNote>}
    </details>
  </Section>;
}
