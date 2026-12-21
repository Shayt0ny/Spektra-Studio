import { instantKind } from './instantPaper';
import type { FilmParams } from './params';
import type { StockCatalog } from './stocks';
import { isRetiredResearchPaper } from './retiredMaterials';

/** A shortcut to existing materials, never a second look or a full recipe. */
export interface StockCombination {
  id: string;
  name?: string;
  filmStock: string;
  printStock: string;
  output: 'print' | 'scan' | 'di';
}

export const FILM_CODES: Record<string, string> = {
  kodak_vision3_50d: '5203', kodak_vision3_250d: '5207',
  kodak_vision3_200t: '5213', kodak_vision3_500t: '5219',
};
/** Same search vocabulary in the rail and the immersive film shelf. */
export function materialMatches(row: {id: string; name: string}, needle: string) {
  if (!needle) return true;
  const instant = instantKind(row.id);
  return [row.name, row.id, FILM_CODES[row.id], instant ? 'instant 拍立得 一次成像' : '']
    .some(value => value?.toLowerCase().includes(needle));
}
const print = (filmStock: string, printStock: string): StockCombination => ({ id: `${filmStock}/${printStock}`, filmStock, printStock, output: 'print' });
export const STOCK_COMBINATIONS: readonly StockCombination[] = [
  print('kodak_vision3_250d', 'kodak_2383'), print('kodak_vision3_250d', 'kodak_2393'),
  print('kodak_vision3_50d', 'kodak_2383'), print('kodak_vision3_200t', 'kodak_2383'), print('kodak_vision3_500t', 'kodak_2383'),
  print('kodak_portra_160', 'kodak_portra_endura'), print('kodak_portra_400', 'kodak_portra_endura'),
  print('kodak_portra_800', 'kodak_portra_endura'), print('kodak_portra_400', 'kodak_supra_endura'),
  print('kodak_ektar_100', 'kodak_ultra_endura'), print('kodak_gold_200', 'kodak_ektacolor_edge'),
  print('fujifilm_pro_400h', 'fujifilm_crystal_archive_typeii'), print('fujifilm_c200', 'fujifilm_crystal_archive_typeii'),
  print('kodak_tri_x_400', 'ilford_multigrade_iv_rc'), print('ilford_hp5_plus_400', 'ilford_multigrade_iv_rc'),
];

export function combinationParams(p: FilmParams, c: StockCombination, catalog: StockCatalog): FilmParams | null {
  const film = catalog.stock(c.filmStock), paper = catalog.stock(c.printStock);
  if (film?.stage !== 'filming' || !['print', 'scan', 'di'].includes(c.output)) return null;
  if (catalog.isPositive(c.filmStock) && c.output !== 'scan') return null;
  if (paper?.stage !== 'printing' || (c.output === 'print' && !catalog.canPrint(c.filmStock, c.printStock))) return null;
  if (c.output === 'di' && film.monochrome) return null;
  return { ...p, filmStock: c.filmStock, printStock: c.printStock,
    scanFilm: c.output === 'scan', digitalIntermediate: c.output === 'di' };
}

export function currentCombination(p: FilmParams, id: string): StockCombination {
  return { id, filmStock: p.filmStock, printStock: p.printStock, output: p.scanFilm ? 'scan' : p.digitalIntermediate ? 'di' : 'print' };
}
export function sameCombination(p: FilmParams, c: StockCombination): boolean {
  const current = currentCombination(p, '');
  return current.filmStock === c.filmStock && current.output === c.output && (c.output !== 'print' || current.printStock === c.printStock);
}
export function readCombinations(value: unknown): StockCombination[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.filter((v): v is StockCombination => {
    if (!v || typeof v !== 'object') return false;
    const c = v as Partial<StockCombination>;
    if (typeof c.id !== 'string' || !c.id.startsWith('user:') || ids.has(c.id) || c.id.length > 100 ||
      typeof c.name !== 'string' || !c.name.trim() || c.name.length > 80 ||
      typeof c.filmStock !== 'string' || c.filmStock.length > 100 || typeof c.printStock !== 'string' || c.printStock.length > 100 ||
      !['print', 'scan', 'di'].includes(c.output ?? '') || isRetiredResearchPaper(c.printStock)) return false;
    ids.add(c.id); return true;
  }).slice(0, 32).map(({ id, name, filmStock, printStock, output }) => ({ id, name, filmStock, printStock, output }));
}
