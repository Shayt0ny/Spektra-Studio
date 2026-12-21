import {HelpNote} from '../controls/HelpBubble';
import { useEffect, useRef, useState } from 'react';
import { Section } from '../controls/controls';
import { tz } from '../i18n';
import { platform } from '../platform';
import { openTutorial } from '../state/tutorial';
import { selectStockCombination, useSession } from '../state/session';
import { combinationParams, currentCombination, FILM_CODES, readCombinations, sameCombination, STOCK_COMBINATIONS, type StockCombination } from '@shared/stockCombinations';

export function StockCombinations() {
  return <Section id="stockCombinations" title={tz('Film + print combinations', '胶卷＋相纸快捷组合')} defaultCollapsed>
    <CombinationList />
  </Section>;
}
function CombinationList() {
  const catalog = useSession(s => s.catalog), params = useSession(s => s.sidecar.params);
  const selection = useSession(s => s.selection), batch = useSession(s => s.batchExporting);
  const hole = useSession(s => !!s.pair && s.pairLayer !== 'film'), noFilm = useSession(s => s.sidecar.noFilm);
  const [saved, setSaved] = useState<StockCombination[]>([]), [name, setName] = useState('');
  const [ready, setReady] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const writing = useRef(false);
  const disabled = !selection || batch || hole;
  useEffect(() => {
    let alive = true;
    void platform().storeRead('StockCombinations', 'saved').then(value => { if (alive) { setSaved(readCombinations(value)); setReady(true); } })
      .catch(() => { if (alive) setError(tz('Could not load saved combinations. Reopen this section to retry.', '无法读取已存组合，请重新展开面板重试。')); });
    return () => { alive = false; };
  }, []);
  const label = (c: StockCombination) => {
    const film = catalog.stock(c.filmStock)?.name ?? c.filmStock, code = FILM_CODES[c.filmStock];
    return `${film}${code ? ` (${code})` : ''} ＋ ${c.output === 'scan' ? tz('Direct film scan', '直接扫描胶片') : c.output === 'di' ? tz('Digital intermediate', '数字中间片') : catalog.stock(c.printStock)?.name ?? c.printStock}`;
  };
  async function persist(next: StockCombination[]) {
    if (writing.current || !ready) return;
    writing.current = true; setBusy(true); setError('');
    try { await platform().storeWrite('StockCombinations', 'saved', next); setSaved(next); setName(''); }
    catch { setError(tz('Could not save. Your previous combinations are retained.', '保存失败，原有组合仍保留。')); }
    finally { writing.current = false; setBusy(false); }
  }
  const row = (c: StockCombination, custom = false) => <div className="combination-row" key={c.id}>
    <button type="button" className="combination-pick" data-testid={custom ? 'custom-combination' : `combination-${c.id.replace('/', '-')}`}
      disabled={disabled || !combinationParams(params, c, catalog)} aria-pressed={!noFilm && sameCombination(params, c)}
      onClick={() => selectStockCombination(c)} title={label(c)}>
      <span>{c.name ?? label(c)}</span>{c.name && <small>{label(c)}</small>}
    </button>
    {custom && <button type="button" className="icon-btn" aria-label={tz('Remove combination', '移除组合') + ` ${c.name}`} disabled={busy || !ready} onClick={() => void persist(saved.filter(v => v.id !== c.id))}>×</button>}
  </div>;
  return <div className="combination-list" data-testid="stock-combinations">
    <HelpNote>{tz('Changes only the film, print material and viewing stage. Exposure, RAW, effects and crop stay yours. Ctrl+Z undoes the pair.', '只切换胶卷、印相材料和输出阶段；保留你的曝光、RAW、效果强度和裁剪。Ctrl+Z 整体撤销。')}</HelpNote>
    <HelpNote>{tz('5207 is VISION3 250D; 2383/2393 are motion-picture print films.', '5207 就是 VISION3 250D；2383／2393 是电影印片，并非摄影相纸。')}</HelpNote>
    {STOCK_COMBINATIONS.map(c => row(c))}
    <h4>{tz('My combinations', '我的组合')}</h4>
    {saved.map(c => row(c, true))}
    {!saved.length && <HelpNote>{tz('Save your current material pair for later.', '可以保存当前搭配，留待下次使用。')}</HelpNote>}
    <input className="combination-name" aria-label={tz('Combination name', '组合名称')} placeholder={tz('Name this combination', '为当前组合命名')} value={name} maxLength={80} onChange={e => setName(e.target.value)} disabled={!ready || busy} data-testid="combination-name" />
    <button type="button" className="btn" disabled={disabled || busy || !ready || saved.length >= 32 || !name.trim() || !!noFilm}
      data-testid="save-combination" onClick={() => {
        const c = { ...currentCombination(params, `user:${crypto.randomUUID()}`), name: name.trim() };
        if (combinationParams(params, c, catalog)) void persist([...saved, c]);
      }}>{tz('Save current combination', '保存当前组合')}</button>
    {saved.length >= 32 && <HelpNote>{tz('32 saved combinations. Remove one to add another.', '已保存 32 个组合，移除一个后可继续保存。')}</HelpNote>}
    {error && <p className="caption" role="alert">{error}</p>}
    <button type="button" className="btn" onClick={() => openTutorial('materials')}>{tz('About film, paper and scanning', '了解胶卷、相纸与扫描')}</button>
  </div>;
}
