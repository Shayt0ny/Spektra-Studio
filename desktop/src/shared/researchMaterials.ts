import { type FilmParams, normalizeStockPair } from './params';
import type { StockCatalog } from './stocks';

/** An explicit study recipe. It never alters RAW, exposure, crop or Post-Dev. */
export function researchMaterialParams(p: FilmParams, id: string, catalog: StockCatalog): FilmParams | null {
  const stock = catalog.stock(id);
  if (!stock?.research) return null;
  const filmStock = stock.stage === 'filming' ? id : stock.monochrome
    ? catalog.isMonochrome(p.filmStock) ? p.filmStock : 'research_double_x_5222'
    : !catalog.isMonochrome(p.filmStock) && !catalog.isPositive(p.filmStock) ? p.filmStock : 'kodak_portra_400';
  const printStock = stock.stage === 'printing' ? id : stock.targetPrint ?? p.printStock;
  if (!catalog.stock(filmStock) || !catalog.stock(printStock) || !catalog.canPrint(filmStock, printStock)) return null;
  return normalizeStockPair({ ...p, filmStock, printStock, scanFilm: catalog.isPositive(filmStock), digitalIntermediate: false,
    extendedDynamicRange: false, grainActive: false, halationActive: false, glareActive: false,
    printBrightnessStops: 0, mFilterShift: 0, yFilterShift: 0,
    scannerUnsharpAmount: 0, scannerWhiteCorrection: false, scannerBlackCorrection: false,
    filmEdge: { ...p.filmEdge, active: false, pair: false }, dateBack: { ...p.dateBack, active: false },
    effects: { ...p.effects, couplersActive: false },
  }, catalog);
}
