import { describe, expect, it } from 'vitest';
import stockData from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import studies from '../../../engine/resources_research/catalog.json';
import { StockCatalog } from '@shared/stocks';
import { shortcutTable } from './keys';
import { materialChapters, SHORTCUT_CHAPTERS, searchChapters } from './tutorialContent';

describe('offline tutorial', () => {
  const catalog = new StockCatalog([...stockData.stocks, ...studies.stocks]);
  const materials = materialChapters(catalog);
  it('gives every bundled profile a distinct bilingual entry and identifies prototypes', () => {
    const rows = materials.flatMap(c => c.entries).filter(e => e.stockId);
    expect(rows.map(e => e.stockId).sort()).toEqual(catalog.stocks.map(s => s.id).sort());
    for (const lang of [0, 1] as const) {
      expect(new Set(rows.map(e => e.text[lang])).size).toBe(rows.length);
      for (const row of rows) {
        expect(row.meta?.[lang]).toBeTruthy();
        if (catalog.stock(row.stockId!)?.research) expect(row.meta![lang]).toMatch(/Research|研究/);
      }
    }
    expect(searchChapters(materials, '拍立得').flatMap(c => c.entries).filter(e => e.stockId)).toHaveLength(2);
    expect(searchChapters(materials, '5207').some(c => c.id === 'films')).toBe(true);
  });
  it('covers the live editor shortcuts and searches by key, language and context', () => {
    const shortcuts = SHORTCUT_CHAPTERS.filter(c => c.id.startsWith('editor')).flatMap(c => c.entries.flatMap(e => e.keys));
    expect(shortcuts.map(k => k!.toLowerCase()).sort()).toEqual([...Object.keys(shortcutTable()), 'tab', 'space'].sort());
    expect(searchChapters(SHORTCUT_CHAPTERS, 'ctrl + shift + f')).toHaveLength(1);
    expect(searchChapters(SHORTCUT_CHAPTERS, 'C').flatMap(c => c.entries.map(e => e.name[1]))).toEqual([
      '进入或退出裁剪', '双图比较，需要筛选后至少两张',
    ]);
    expect(searchChapters(SHORTCUT_CHAPTERS, '观片台').length).toBeGreaterThan(0);
    expect(searchChapters(SHORTCUT_CHAPTERS, 'loupe').length).toBeGreaterThan(0);
  });
});
