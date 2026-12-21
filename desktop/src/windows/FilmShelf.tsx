import { useEffect, useMemo, useRef, useState } from 'react';
import { materialMatches } from '@shared/stockCombinations';
import { instantKind, INSTANT_PAPERS } from '@shared/instantPaper';
import { BUILTIN_STYLES, type StylePreset } from '@shared/styles';
import { toggleMaterialFavorite } from '@shared/materialFavorites';
import { ScrubSlider } from '../controls/controls';
import { tz } from '../i18n';
import { ResearchBadge, StockPhoto, useMaterialFavorites, useVisibleStocks } from '../panels/StockList';
import { StyleThumbnail } from '../panels/StylesSection';
import { selectFilmStock, selectPrintStock, selectResearchMaterial, setFilmStrength, setTool, showDevelopedView, useSession } from '../state/session';
import { type ShelfPage, useStudioLayout } from '../state/studioLayout';
import { useStyleLibrary, styleLibrary, openStyleLibrary } from '../state/styleLibrary';
import { applyLibraryStyle } from '../state/styleActions';
import { stockPreviewsAvailable } from '../state/stylePreviews';
import { Filmstrip } from './Filmstrip';

function Strength() {
  const value = useSession(s => s.sidecar.filmStrength);
  const disabled = useSession(s => s.batchExporting || s.sidecar.noFilm || s.sidecar.params.digitalIntermediate ||
    !s.hello?.view_options?.includes('film_strength'));
  return <div className="shelf-strength">
    <ScrubSlider label={tz('Strength', '强度')} value={value * 100} range={[0, 100]} zero={100} snap={10}
      format={v => Math.round(v) + '%'} disabled={disabled} testId="shelf-strength" onChange={v => setFilmStrength(v / 100)} />
  </div>;
}

function StyleChoices() {
  const saved = useStyleLibrary(s => s.styles);
  const [problem, setProblem] = useState('');
  const enabled = useSession(stockPreviewsAvailable);
  const blocked = useSession(s => s.batchExporting || s.developing || s.redecoding || !!s.pair);
  useEffect(() => { void styleLibrary.getState().init(); }, []);
  const apply = (style: StylePreset) => {
    try {
      if (applyLibraryStyle(style)) showDevelopedView();
      setProblem('');
    } catch (error) { setProblem(String(error)); }
  };
  return <>
    {problem && <span className="shelf-message" role="alert">{problem}</span>}
    {[...saved, ...BUILTIN_STYLES].map(style =>
      <button key={style.id} className="shelf-tile" type="button" disabled={blocked}
        title={style.name} onClick={() => apply(style)}>
        <StyleThumbnail style={style} enabled={enabled} />
        <span className="shelf-name">{style.name}</span>
      </button>)}
  </>;
}

function ShelfChoices({ page, needle }: { page: Exclude<ShelfPage, 'photos'>; needle: string }) {
  const list = useRef<HTMLDivElement>(null);
  const [favorites, setFavorites] = useMaterialFavorites();
  const catalog = useSession(s => s.catalog);
  const film = useSession(s => s.sidecar.params.filmStock);
  const paper = useSession(s => s.sidecar.params.scanFilm || s.sidecar.params.digitalIntermediate ? null : s.sidecar.params.printStock);
  const noFilm = useSession(s => s.sidecar.noFilm);
  const live = useSession(s => !!s.hello?.methods?.includes('render_style_preview')) && typeof IntersectionObserver !== 'undefined';
  const favorite = page === 'favorites';
  const positive = catalog.isPositive(film);
  const rows = useMemo(() => [
    ...(page === 'film' || favorite ? catalog.filmGroups().flatMap(g => g.films.map(stock => ({ stock, paper: false }))) : []),
    ...(page === 'paper' || favorite ? catalog.paperGroups().flatMap(g => g.papers.map(stock => ({ stock, paper: true }))) : []),
  ].filter(row => (!favorite || favorites.includes(row.stock.id)) &&
    (!row.paper || (!positive && catalog.canPrint(film, row.stock.id))) && materialMatches(row.stock, needle)),
    [page, catalog, film, favorites, favorite, needle, positive]);
  const order = useMemo(() => JSON.stringify(rows.map(r => r.stock.id)), [rows]);
  const visible = useVisibleStocks(list, live && page !== 'styles', order);
  useEffect(() => {
    // Keep native vertical scrolling over drawers. Only convert a vertical
    // wheel when the shelf can actually scroll; preserve trackpad gestures.
    const box = list.current!;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || e.deltaX || !e.deltaY || box.scrollWidth <= box.clientWidth) return;
      e.preventDefault();
      box.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? box.clientWidth : 1);
    };
    box.addEventListener('wheel', wheel, { passive: false });
    return () => box.removeEventListener('wheel', wheel);
  }, []);
  useEffect(() => {
    const box = list.current!;
    box.scrollLeft = 0;
  }, [page]);
  useEffect(() => {
    const box = list.current!;
    const current = box.querySelector('[data-stock][aria-pressed=true]');
    if (!current) return;
    const rect = current.getBoundingClientRect(), area = box.getBoundingClientRect();
    if (rect.left < area.left || rect.right > area.right) box.scrollLeft += rect.left - area.left - (area.width - rect.width) / 2;
  }, [page, order, film, paper, noFilm]);
  const kind = page === 'paper' ? instantKind(film) : null;
  const sheet = kind && INSTANT_PAPERS[kind];
  const drawer = useStudioLayout(s => s.drawer);
  return <div ref={list} className="shelf-choices" data-testid="shelf-choices"
    onKeyDown={e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const current = (e.target as HTMLElement).closest<HTMLButtonElement>('.shelf-tile');
      if (!current) return;
      e.preventDefault();
      e.stopPropagation();
      const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('.shelf-tile:enabled'));
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 :
        buttons.indexOf(current) + (e.key === 'ArrowRight' ? 1 : -1);
      buttons[next]?.focus();
    }}>
    {sheet && <div className="instant-shelf">
      <span className="instant-size" style={{ aspectRatio: sheet.width / sheet.height }}>
        <span style={{ left: 100 * sheet.x / sheet.width + '%', top: 100 * sheet.y / sheet.height + '%',
          width: 100 * sheet.imageWidth / sheet.width + '%', height: 100 * sheet.imageHeight / sheet.height + '%' }} />
      </span>
      <div><strong>{kind === 'mini' ? 'Instax mini' : 'Polaroid T-600'}</strong>
        <p>{tz('Image window', '成像图窗')} · {sheet.imageWidth} × {sheet.imageHeight} mm</p>
        <span className="caption">{tz('Integrated paper with independent framing and ink.', '自带相纸，取景和笔迹按相纸分别保存。')}</span>
      </div>
      <button type="button" className="btn" data-testid="shelf-instant" aria-pressed={drawer === 'instant'} onClick={() => {
        setTool('select');
        useStudioLayout.setState({drawer: drawer === 'instant' ? null : 'instant'});
      }}>{drawer === 'instant' ? tz('Close paper tools', '收起相纸设置') : tz('Framing & ink', '取景与手写')}</button>
    </div>}
    {page === 'styles' ? <StyleChoices /> : rows.map(({ stock, paper: isPaper }) => {
      const { id, name, research } = stock;
      const selected = !noFilm && id === (isPaper ? paper : film);
      const cover = catalog.coverURL(id);
      const starred = favorites.includes(id);
      const select = isPaper ? research ? selectResearchMaterial : selectPrintStock : selectFilmStock;
      return <div key={id} className="shelf-item">
        <button type="button" className="shelf-tile" data-stock={id} title={name}
          aria-pressed={selected} onClick={() => select(id)}>
          {live && visible.has(id) ? <StockPhoto id={id} cover={cover} edge={192} /> :
            <span className="stock-photo">{cover && <img alt="" src={cover} />}</span>}
          <span className="shelf-name">{name}</span>
          {research && <ResearchBadge />}
        </button>
        <button type="button" className="shelf-star" aria-pressed={starred}
          aria-label={(starred ? tz('Unfavourite', '取消收藏') : tz('Favourite', '收藏')) + ' ' + name}
          onClick={() => setFavorites(toggleMaterialFavorite(id))}>{starred ? '★' : '☆'}</button>
      </div>;
    })}
    {!sheet && page !== 'styles' && !rows.length && <span className="caption">
      {needle ? tz('No matches. Try another name or code.', '没有匹配的小样，试试其他名称或编号。') : favorite ? tz('Star films and compatible papers to see them here.', '点星标可收藏胶片和兼容的相纸。')
        : tz('No compatible paper for this film.', '当前胶片没有可用的相纸。')}
    </span>}
  </div>;
}

export function FilmShelf() {
  const page = useStudioLayout(s => s.page);
  const [query, setQuery] = useState('');
  const searching = page === 'film' || page === 'favorites';
  const pages = [
    ['film', tz('Film', '胶片')], ['paper', tz('Paper', '相纸')], ['styles', tz('Styles', '风格')],
    ['favorites', tz('Favourites', '收藏')], ['photos', tz('Photos', '照片')],
  ] as const;
  return <section className="film-shelf" data-testid="film-shelf" aria-label={tz('Live previews', '实拍预览')}>
    <div className="shelf-toolbar">
      {pages.map(([id, label]) => <button type="button" className="shelf-tab" key={id} data-testid={'shelf-' + id}
        aria-pressed={page === id} onClick={() => useStudioLayout.setState({ page: id })}>{label}</button>)}
      {searching && <input type="search" className="shelf-search" data-testid="shelf-search"
        aria-label={tz('Search by material name or film code', '搜索材料名称或胶片编号')}
        placeholder={tz('Name or code', '名称或编号，如 5207')} value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape' && query) {
            e.stopPropagation(); e.preventDefault(); setQuery('');
          }
        }} />}
      {page === 'styles' && <button className="btn" onClick={openStyleLibrary}>{tz('Manage styles', '管理风格')}</button>}
      {page !== 'photos' && <Strength />}
    </div>
    {page === 'photos' ? <Filmstrip /> : <ShelfChoices page={page} needle={searching ? query.trim().toLowerCase() : ''} />}
  </section>;
}
