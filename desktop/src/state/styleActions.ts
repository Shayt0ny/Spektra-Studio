import { applyStyle, captureStyle, decodeStyle, type StylePreset } from '@shared/styles';
import { historyEntry } from '@shared/editHistory';
import { normalizeStockPair } from '@shared/params';
import { parseCube } from '@shared/creativeLut';
import { parseExternalPreset, type ImportedStyle } from '@shared/externalPresets';
import { choosePresetFiles, savePresetText } from '../platform/presetFiles';
import { sessionStore, applyEditSnapshot } from './session';
import { styleLibrary } from './styleLibrary';
import { decodeSidecar } from '@shared/sidecar';
export function applyLibraryStyle(style: StylePreset, digital = false): boolean {
  const s = sessionStore.getState();
  if (!s.selection || s.pair || s.batchExporting || s.redecoding || s.developing) return false;
  if (style.settings.adjustments?.creativeLut && !s.hello?.view_options?.includes('creative_lut')) throw new Error('Update the native engine to use creative LUTs.');
  const next = applyStyle(style, s.sidecar);
  const material = style.settings.params;
  if (material?.filmStock && !s.catalog.stock(material.filmStock) || material?.printStock && !s.catalog.stock(material.printStock)) throw new Error('A material in this style is unavailable.');
  if (material && !next.params.scanFilm && !next.params.digitalIntermediate && !s.catalog.canPrint(next.params.filmStock, next.params.printStock)) throw new Error('This film and paper cannot be printed together.');
  next.params = normalizeStockPair(next.params, s.catalog);
  if (style.settings.adjustments && Object.keys(style.settings.adjustments).length) next.adjustments.enabled = true;
  if (style.groups.includes('materials')) next.noFilm = false;
  if (digital) next.noFilm = true;
  return applyEditSnapshot(historyEntry(next, s.pair), style.name);
}
export async function importStyleFiles(): Promise<ImportedStyle[]> {
  const files = await choosePresetFiles(), imported: ImportedStyle[] = [];
  for (const file of files) {
    if (/\.(xmp|lrtemplate)$/i.test(file.name)) imported.push(parseExternalPreset(file.name, file.text));
    else if (/\.cube$/i.test(file.name)) imported.push({ style: decodeStyle({ format: 'spektra-style', version: 1, id: `import:${crypto.randomUUID()}`,
      name: file.name.replace(/\.cube$/i, '').slice(0, 80), groups: ['lut'], settings: { adjustments: { creativeLut: parseCube(file.text, file.name) } }, source: 'Creative sRGB .cube' }), mapped: [], approximate: [], unsupported: [] });
    else {
      const raw = JSON.parse(file.text);
      if (raw.format === 'spektra-style') imported.push({ style: decodeStyle(raw), mapped: [], approximate: [], unsupported: [] });
      else if (raw.schemaVersion === 3 && raw.params && raw.adjustments) imported.push({ style: captureStyle(decodeSidecar(raw), file.name.replace(/\.[^.]+$/, '').slice(0, 80)),
        mapped: [], approximate: [], unsupported: ['Photo-specific RAW, exposure, crop, masks and writing are excluded from styles. Use Import recipe to restore the complete recipe.'] });
      else throw new Error(`${file.name}: unsupported style or recipe format`);
    }
  }
  return imported;
}
export async function keepImportedStyles(imports: ImportedStyle[]) {
  await styleLibrary.getState().addMany(imports.map(item => item.style));
}
export async function shareStyle(style: StylePreset) {
  const safe = [...style.name].map(c => c.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(c) ? '_' : c).join('');
  return savePresetText(`${safe}.spektra-style.json`, JSON.stringify(decodeStyle(style), null, 2));
}
