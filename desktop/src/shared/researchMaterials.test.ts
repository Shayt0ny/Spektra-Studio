import { describe, expect, it } from 'vitest';
import ordinary from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import research from '../../../engine/resources_research/catalog.json';
import { StockCatalog } from './stocks';
import { ALL_FEATURES, FILM_PARAMS_DEFAULT, fullDelta, normalizeStockPair, decodeFilmParams } from './params';
import { readCombinations } from './stockCombinations';
import { decodeSidecar } from './sidecar';
import { researchMaterialParams } from './researchMaterials';

const catalog = new StockCatalog([...ordinary.stocks, ...research.stocks]);
describe('provisional materials are separate, explicit study recipes', () => {
  it('keeps the ordinary selectors and all existing wire values unchanged', () => {
    const previous = new StockCatalog(ordinary.stocks);
    expect(catalog.filmGroups().filter(g => g.title !== 'Research')).toEqual(previous.filmGroups());
    expect(catalog.paperGroups().filter(g => g.title !== 'Research')).toEqual(previous.paperGroups());
    const p = structuredClone(FILM_PARAMS_DEFAULT);
    expect(fullDelta(p, ALL_FEATURES, catalog)).toEqual(fullDelta(p, ALL_FEATURES, previous));
    expect(catalog.stocks.filter(s => s.research)).toHaveLength(8);
    for (const s of research.stocks) expect(s.researchNotes.every(n => n.length > 20)).toBe(true);
  });
  it('includes distinct ortho, reversal and high-speed panchromatic studies', () => {
    expect(catalog.stock('research_ilford_ortho_plus_80')).toMatchObject({ research: true, monochrome: true });
    expect(catalog.stock('research_fujifilm_velvia_50')).toMatchObject({ research: true, type: 'positive', monochrome: false });
    expect(catalog.isInstant('research_fujifilm_velvia_50')).toBe(false);
    expect(catalog.stock('research_ilford_delta_3200')).toMatchObject({ research: true, monochrome: true });
  });
  it.each(research.stocks)('$id uses a compatible study without changing exposure or geometry preferences', stock => {
    const p = structuredClone(FILM_PARAMS_DEFAULT);p.exposureCompensationEV = 1.25;p.autoExposure = false;
    p.filmEdge.active = true;p.dateBack.active = true;
    const before = structuredClone(p), next = researchMaterialParams(p, stock.id, catalog)!;
    expect(next).not.toBeNull();expect(p).toEqual(before);
    expect(next.exposureCompensationEV).toBe(1.25);expect(next.autoExposure).toBe(false);
    expect(next.filmFrame).toEqual(p.filmFrame);
    expect(next.grainActive || next.halationActive || next.glareActive || next.extendedDynamicRange).toBe(false);
    expect(next.filmEdge.active || next.dateBack.active).toBe(false);
    expect(catalog.canPrint(next.filmStock, next.printStock)).toBe(true);
    if (stock.stage === 'printing') expect(next.printStock).toBe(stock.id);
    else expect(next.filmStock).toBe(stock.id);
    const wire = fullDelta(next, ALL_FEATURES, catalog);
    expect(wire.extended_dynamic_range).toBe(false);
    expect(wire.grain_model).toBe('standard');
    expect(wire.c_filter_neutral).toBe(0);expect(wire.m_filter_neutral).toBe(0);
    expect(wire.y_filter_neutral).toBe(next.printStock === 'ilford_multigrade_iv_rc' ? 68 : 0);
  });
  it.each(['research_instax_mini', 'research_polaroid_600_legacy'])('%s cannot accidentally print a second paper or roll-film marks', id => {
    const p = structuredClone(FILM_PARAMS_DEFAULT);p.filmStock = id;p.scanFilm = false;
    p.digitalIntermediate = true;p.extendedDynamicRange = true;p.filmEdge.active = true;p.filmEdge.pair = true;p.dateBack.active = true;
    expect(fullDelta(p, ALL_FEATURES, catalog)).toMatchObject({ scan_film: true, digital_intermediate: false,
      extended_dynamic_range: false, overscan_active: false, overscan_pair: false, date_imprint_active: false });
    expect(p.scanFilm).toBe(false);expect(p.filmEdge.active).toBe(true);
  });
  it('does not turn a normal stock into a research action', () => {
    expect(researchMaterialParams(FILM_PARAMS_DEFAULT, 'kodak_portra_400', catalog)).toBeNull();
    expect(researchMaterialParams(FILM_PARAMS_DEFAULT, 'missing', catalog)).toBeNull();
  });
  it.each(['research_ilford_fb_warmtone','research_ilford_art_300'])('removes %s and recovers an old paper choice without dropping other edits', id => {
    expect(catalog.stock(id)).toBeUndefined();
    expect(researchMaterialParams(FILM_PARAMS_DEFAULT,id,catalog)).toBeNull();
    const p={...structuredClone(FILM_PARAMS_DEFAULT),filmStock:'research_double_x_5222',printStock:id,exposureCompensationEV:1.2};
    const next=normalizeStockPair(p,catalog);
    expect(next).toEqual({...p,printStock:'ilford_multigrade_iv_rc'});
    expect(p.printStock).toBe(id);
    expect(decodeFilmParams(p).printStock).toBe('ilford_multigrade_iv_rc');
    const recovered=decodeSidecar({params:p});
    expect(recovered.params.printStock).toBe('ilford_multigrade_iv_rc');
    expect((recovered.raw.params as typeof p).printStock).toBe(id);
    expect(readCombinations([{id:'user:retired',name:'Old paper',filmStock:p.filmStock,printStock:id,output:'print'}])).toEqual([]);
    expect(normalizeStockPair({...p,filmStock:'kodak_portra_400'},catalog).printStock).toBe('kodak_portra_endura');
    expect(researchMaterialParams(FILM_PARAMS_DEFAULT,'research_double_x_warmtone',catalog)).toBeNull();
  });
});
