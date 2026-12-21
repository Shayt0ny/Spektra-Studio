// StockList.tsx — the film and paper lists: group headers, a rounded white
// selection, the orange CINE pill, a cover where the catalogue has one.

import { materialMatches } from '@shared/stockCombinations';
import { tz } from '../i18n';
import { useSession } from '../state/session';
import { stockPreviewsAvailable, stockPreviewKey, requestStockPreview } from '../state/stylePreviews';
import { paintOutput } from '../canvas/colorSpace';
import { useEffect, useRef, useState } from 'react';
import { materialFavorites, toggleMaterialFavorite, MATERIAL_FAVORITES_EVENT } from '../shared/materialFavorites';

export interface StockRow {
  id: string;
  name: string;
  header?: boolean;
  cine?: boolean;
  research?: boolean;
  cover?: string | null;
  disabled?: boolean;
  reason?: string | null;
}

function revealSelection(box: HTMLDivElement | null) {
  if (!box) return;
  const bounds = box.getBoundingClientRect();
  if (bounds.width <= 0 || bounds.height <= 0) return;
  const row = box.querySelector('[aria-selected="true"]');
  if (!row) return;
  const rect = row.getBoundingClientRect();
  if (rect.top < bounds.top) box.scrollTop += rect.top - bounds.top;
  else if (rect.bottom > bounds.bottom) box.scrollTop += rect.bottom - bounds.bottom;
}

// Only mounted for visible, compatible rows. Reuse the real host's private
// thumbnail session. A late result must never paint a different photograph.
export function StockPhoto({ id, cover, edge = 96 }: { id: string; cover?: string | null; edge?: 96 | 192 }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = useSession(s => stockPreviewsAvailable(s) ? stockPreviewKey(s) : null);
  const [painted, setPainted] = useState<string | null>(null);
  useEffect(() => {
    if (!source) return;
    const cancel = new AbortController();
    const timer = setTimeout(() => {
      void requestStockPreview(id, cancel.signal, edge).then(image => {
        if (!cancel.signal.aborted && canvas.current && paintOutput(canvas.current, image)) setPainted(source);
      }).catch(() => { /* Keep the stock cover if the host is busy or unavailable. */ });
    }, 280);
    return () => { clearTimeout(timer); cancel.abort(); };
  }, [id, source, edge]);
  const ready = !!source && painted === source;
  return <span className="stock-photo" aria-hidden="true">
    {!ready && cover && <img src={cover} alt="" />}
    <canvas ref={canvas} hidden={!ready} />
  </span>;
}

export function useMaterialFavorites() {
  const [favorites, setFavorites] = useState(materialFavorites);
  useEffect(() => {
    const sync = () => setFavorites(materialFavorites());
    window.addEventListener(MATERIAL_FAVORITES_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(MATERIAL_FAVORITES_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return [favorites, setFavorites] as const;
}

export function useVisibleStocks(list: React.RefObject<HTMLDivElement | null>, live: boolean, visibleOrder: string) {
  const [visible, setVisible] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    const box = list.current;
    if (!live || !box) return;
    const shown = new Set<string>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.stock;
        if (!id) continue;
        if (entry.isIntersecting) shown.add(id);
        else shown.delete(id);
      }
      setVisible(new Set(shown));
    });
    box.querySelectorAll('[data-stock]:not([aria-disabled="true"])').forEach(row => observer.observe(row));
    return () => { observer.disconnect(); setVisible(new Set()); };
  }, [list, live, visibleOrder]);
  return visible;
}

export function StockList({ rows, selected, onSelect, testId }: { rows: StockRow[]; selected: string; onSelect: (id: string) => void; testId?: string }) {
  const [query, setQuery] = useState('');
  const [showPhotos, setShowPhotos] = useState(true);
  const supported = useSession(s => !!s.selection && !s.pair && !!s.hello?.methods?.includes('render_style_preview'))
    && typeof IntersectionObserver !== 'undefined';
  const live = supported && showPhotos;
  const [favorites, setFavorites] = useMaterialFavorites();
  const list = useRef<HTMLDivElement>(null);
  const needle = query.trim().toLocaleLowerCase();
  const searching = useRef(false); searching.current = !!needle;
  // Catalogues arrive after mount. Parent renders recreate their row objects,
  // so depend on their identities rather than reset a user's scroll each time.
  const rowIds = JSON.stringify(rows.map(row => row.id));
  const matches = (r: StockRow) => materialMatches(r, needle);
  const filtered: StockRow[] = [];
  const favoriteRows=rows.filter(r=>!r.header&&favorites.includes(r.id)&&matches(r));
  if(favoriteRows.length)filtered.push({id:'__favorites',name:tz('Favourites','收藏'),header:true},...favoriteRows);
  let group: StockRow | undefined;
  for (const row of rows) {
    if (row.header) group = row;
    else if (matches(row) && !favorites.includes(row.id)) {
      if (group) { filtered.push(group); group = undefined; }
      filtered.push(row);
    }
  }
  const current = rows.find(r => r.id === selected);
  const visibleOrder = JSON.stringify(filtered.filter(r => !r.header && !r.disabled).map(r => r.id));
  const visible = useVisibleStocks(list, live, visibleOrder);
  useEffect(() => {
    if (!needle) revealSelection(list.current);
  }, [selected, needle, rowIds, live]);
  useEffect(() => {
    const box = list.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    let { width, height } = box.getBoundingClientRect();
    const observer = new ResizeObserver(() => {
      const bounds = box.getBoundingClientRect();
      // Resource tabs keep their picker mounted. Reveal it when its viewport
      // returns or changes size, never on ordinary scroll/observer repeats.
      if (bounds.width > 0 && bounds.height > 0 && (bounds.width !== width || bounds.height !== height)
        && !searching.current) revealSelection(box);
      width = bounds.width; height = bounds.height;
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="stock-picker">
      <div className="stock-current" title={current?.name} data-testid={`${testId}-current`}>
        <span className="name">{current?.name ?? '—'}</span>{current?.research && <ResearchBadge />}
      </div>
      <div className="stock-filter">
      <input className="stock-search" type="search" value={query}
        aria-label={testId === 'film-list' ? tz('Search film', '搜索胶片') : tz('Search paper', '搜索相纸')}
        placeholder={tz('Search materials…', '搜索材料…')} onChange={e => setQuery(e.target.value)} />
      {supported && <button type="button" className="stock-photo-toggle" aria-pressed={live}
        title={tz('Preview on the current photograph', '用当前照片预览材料效果')}
        onClick={() => setShowPhotos(value => !value)}>{tz('Live', '实拍')}</button>}
      </div>
      <div ref={list} role="listbox" className="stock-list" data-live={live} data-testid={testId}>
      {filtered.map((r) =>
        r.header ? (
          <div key={r.id} className="stock-group">
            {r.name}
          </div>
        ) : (
          <div
            key={r.id}
            role="option"
            aria-selected={r.id === selected}
            aria-disabled={r.disabled}
            tabIndex={r.disabled ? -1 : 0}
            className={'stock-row' + (r.id === selected ? ' selected' : '') + (r.disabled ? ' disabled' : '')}
            title={r.disabled ? (r.reason ?? undefined) : r.name}
            onClick={() => !r.disabled && onSelect(r.id)}
            onKeyDown={e => { if (e.target===e.currentTarget && !r.disabled && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); onSelect(r.id); } }}
            data-stock={r.id}
          >
            <span className="name">{r.name}</span>
            <button type="button" className="material-favorite icon-btn" aria-pressed={favorites.includes(r.id)}
              aria-label={`${favorites.includes(r.id)?tz('Unfavourite','取消收藏'):tz('Favourite','收藏')} ${r.name}`}
              onClick={event=>{event.stopPropagation();setFavorites(toggleMaterialFavorite(r.id));}}>{favorites.includes(r.id)?'★':'☆'}</button>
            {live && !r.disabled && visible.has(r.id) && !r.id.startsWith('__')
              ? <StockPhoto id={r.id} cover={r.cover} />
              : r.cover && <img className="cover" src={r.cover} alt="" />}
            {r.cine && <span className="cine-pill">CINE</span>}
            {r.research && <ResearchBadge />}
          </div>
        ),
      )}
      {!filtered.length && <p className="caption">{tz('No matching material', '没有匹配的材料')}</p>}
      </div>
    </div>
  );
}

export function ResearchBadge() {
  return <span className="research-pill" data-testid="research-badge">{tz('TEST', '测试版')}</span>;
}
