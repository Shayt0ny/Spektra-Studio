import {HelpBubble,HelpNote} from '../controls/HelpBubble';
import { Section } from '../controls/controls';
import { tz } from '../i18n';
import { selectResearchMaterial, useSession } from '../state/session';
import type { Stock } from '@shared/stocks';
import { ResearchBadge } from './StockList';

export function ResearchNotice({ stock }: { stock: Stock | undefined }) {
  if (!stock?.research) return null;
  return <HelpNote data-testid="research-credit">
    <p className="caption research-credit">{stock.createdBy ?? 'Shayt0ny'}{tz(' created · Test version, unofficial filter', ' 创建 · 测试版，非正式版滤镜')}</p>
    <p className="caption">{tz(stock.researchNotes?.[0] ?? '', stock.researchNotes?.[1] ?? '')}</p>
  </HelpNote>;
}

export function ResearchMaterials() {
  const catalog = useSession(s => s.catalog), params = useSession(s => s.sidecar.params);
  const disabled = useSession(s => !s.selection || s.batchExporting || !!s.pair || !!s.sidecar.noFilm || s.rawEditing);
  const studies = catalog.stocks.filter(s => s.research);
  if (!studies.length) return null;
  return <Section id="materialStudies" title={tz('Material studies · provisional', '材料研究 · 验证版')} defaultCollapsed>
    <div className="combination-list" data-testid="material-studies">
      <HelpNote>{tz('Chart-based studies with stated approximations. Try on this photo; Ctrl+Z restores the previous recipe. Existing materials keep their original response.', '基于图表的研究版本，含明确列出的近似。仅作用于当前照片；Ctrl+Z 撤销。原有材料响应保留。')}</HelpNote>
      <HelpNote>{tz('Fixed validation start: grain, halation, glare, couplers, scan levels, sharpening, film edge/date and EDR off. Exposure, RAW, crop and Post-Dev stay yours.', '试用起点：关闭颗粒、晕光、眩光、耦合、扫描黑白校正、锐化、片边／印字及 EDR。保留曝光、RAW、裁剪与显影后调整。')}</HelpNote>
      <HelpNote>{tz('Print exposure/filter shifts reset; the explicit starting filter pack is provisional, not a calibrated neutral balance.', '重置冲印曝光与滤镜偏移；使用明确的起始配光，不代表已标定中性平衡。')}</HelpNote>
      {studies.map(stock => <div className="combination-row" key={stock.id} style={{ display: 'flex', flexWrap: 'wrap' }}>
        <button type="button" className="combination-pick" disabled={disabled} data-testid={`study-${stock.id}`}
          aria-pressed={params.filmStock === stock.id || params.printStock === stock.id} onClick={() => selectResearchMaterial(stock.id)}>
          <span>{stock.name} <ResearchBadge /></span><small>{tz('Try study', '试用研究版本')}</small>
        </button>
        <HelpBubble label={`${stock.name} · ${tz('Validation scope','验证范围')}`}><p>{stock.createdBy ?? 'Shayt0ny'}{tz(' created · Test version, unofficial filter', ' 创建 · 测试版，非正式版滤镜')}</p><p>{tz(stock.researchNotes?.[0] ?? '', stock.researchNotes?.[1] ?? '')}</p></HelpBubble>
      </div>)}
      <HelpNote>{tz('Instant studies use an integrated receiving layer and their own paper frame. Open To-sign / handwritten date to write on the paper.', '即时成像使用自带收像层与专用相纸白边；通过 To 签／手写日期页面书写。')}</HelpNote>
    </div>
  </Section>;
}
