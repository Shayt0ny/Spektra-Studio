// Styles are selected groups of edits, not a photograph's complete recipe.
import { decodeSidecar, newSidecar, type Sidecar } from './sidecar';
import type { Adjustments } from './adjustments';
import { cameraExposureAfterParams } from './cameraExposure';
import { EFFECT_RANGES, type FilmParams } from './params';
import {EXTENSION_FIELDS,EXTENSION_ENUMS} from './upstreamFeatures';
import { STOCK_COMBINATIONS } from './stockCombinations';

export const STYLE_GROUPS = ['materials', 'tone', 'colour', 'detail', 'effects', 'exposure', 'lut'] as const;
export type StyleGroup = typeof STYLE_GROUPS[number];
export const DEFAULT_STYLE_GROUPS: StyleGroup[] = ['materials', 'tone', 'colour', 'detail', 'lut'];
const materialKeys = ['filmStock', 'printStock', 'scanFilm', 'digitalIntermediate','paperGrade'] as const;
const effectKeys = ['grainActive', 'halationActive', 'densityCurveGamma', 'grainBlur', 'effects', 'printEffects', 'printContrast', 'developerExhaustion', 'preflashExposure', 'scannerWhiteCorrection', 'scannerBlackCorrection', 'scannerLensBlur', 'enlargerLensBlur', 'scannerUnsharpRadius', 'scannerUnsharpAmount','diffusionActive','diffusionStrength','extensions'] as const;
const gradeKeys: Record<StyleGroup, readonly (keyof Adjustments)[]> = {
  materials: [], effects: [], exposure: ['exposure'], lut: ['creativeLut' as keyof Adjustments],
  tone: ['contrast', 'brightness', 'highlights', 'shadows', 'blackPoint', 'whitePoint'],
  colour: ['saturation', 'vibrance', 'curves', 'colorBalance', 'hsl'],
  detail: ['texture', 'clarity', 'vignette'],
};
export interface StylePreset {
  format: 'spektra-style'; version: 1; id: string; name: string;
  kind: 'materials' | 'look'; groups: StyleGroup[];
  settings: { params?: Partial<FilmParams>; adjustments?: Partial<Adjustments> };
  source?: string;
}
const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function styleValueSize(value: unknown): number { return new TextEncoder().encode(JSON.stringify(value)).byteLength; }
function finiteTree(v: unknown, depth = 0): boolean {
  if (depth > 12 || typeof v === 'number' && !Number.isFinite(v)) return false;
  return !(v && typeof v === 'object') || Object.values(v).every(x => finiteTree(x, depth + 1));
}
function validateSettings(p: Record<string, unknown>, a: Record<string, unknown>, groups: StyleGroup[]) {
  const bounded = (o: Record<string, unknown>, key: string, lo: number, hi: number) => {
    if (!Object.hasOwn(o, key)) return;
    if (typeof o[key] !== 'number' || !Number.isFinite(o[key]) || o[key] < lo || o[key] > hi) throw new Error(`Invalid style value: ${key}`);
  };
  for (const group of groups) for (const key of gradeKeys[group]) {
    if (key === 'exposure') bounded(a, key, -5, 5);
    else if (['contrast', 'brightness', 'highlights', 'shadows', 'blackPoint', 'whitePoint', 'saturation', 'vibrance', 'texture', 'clarity'].includes(key)) bounded(a, key, -100, 100);
  }
  if (groups.includes('materials')) {
    if(Object.hasOwn(p,'paperGrade')&&(typeof p.paperGrade!=='number'||!(p.paperGrade===-1||p.paperGrade>=0&&p.paperGrade<=5&&Number.isInteger(p.paperGrade*2))))throw new Error('Invalid material: paperGrade');
    for (const key of ['filmStock', 'printStock']) if (Object.hasOwn(p, key) && (typeof p[key] !== 'string' || !p[key] || p[key].length > 100)) throw new Error(`Invalid material: ${key}`);
    for (const key of ['scanFilm', 'digitalIntermediate']) if (Object.hasOwn(p, key) && typeof p[key] !== 'boolean') throw new Error(`Invalid material stage: ${key}`);
  }
  if (groups.includes('colour')) {
    if (Object.hasOwn(a, 'hsl')) for (const band of Object.values(object(a.hsl))) {
      if (!band || typeof band !== 'object' || Array.isArray(band)) throw new Error('Invalid HSL band');
      bounded(object(band), 'hue', -30, 30); bounded(object(band), 'saturation', -100, 100); bounded(object(band), 'luminance', -100, 100);
    }
    if (Object.hasOwn(a, 'colorBalance')) for (const zone of Object.values(object(a.colorBalance))) {
      if (!zone || typeof zone !== 'object' || Array.isArray(zone)) throw new Error('Invalid colour balance');
      bounded(object(zone), 'hue', -360, 360); bounded(object(zone), 'saturation', -1, 1); bounded(object(zone), 'luminance', -1, 1);
    }
    if (Object.hasOwn(a, 'curves')) for (const curve of Object.values(object(a.curves))) {
      const points = object(curve).points;
      if (!Array.isArray(points) || points.length < 2 || points.length > 64 || points.some((point, i) => !Array.isArray(point) || point.length !== 2 || point.some(n => typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1) || i > 0 && point[0] <= points[i - 1][0])) throw new Error('Invalid style curve');
    }
  }
  if (groups.includes('detail') && Object.hasOwn(a, 'vignette')) { bounded(object(a.vignette), 'amount', -100, 100); bounded(object(a.vignette), 'midpoint', 0, 100); }
  if (groups.includes('effects')) {
    if(p.extensions!==undefined){
      if(!p.extensions||typeof p.extensions!=='object'||Array.isArray(p.extensions))throw new Error('Invalid optical extensions');
      const values=p.extensions as Record<string,unknown>;
      for(const [name,value] of Object.entries(values)){
        const f=EXTENSION_FIELDS.find(f=>f.name===name);
        if(!f||typeof value!==typeof f.default||typeof value==='string'&&value.length>4096)throw new Error('Invalid optical extension');
        if(typeof value==='string'&&EXTENSION_ENUMS[name]&&!EXTENSION_ENUMS[name]!.includes(value))throw new Error('Invalid optical enum');
        if(f.range)bounded(values,name,...f.range);
      }
    }
    for (const key of ['grainActive', 'halationActive', 'printEffects', 'scannerWhiteCorrection', 'scannerBlackCorrection','diffusionActive']) if (Object.hasOwn(p, key) && typeof p[key] !== 'boolean') throw new Error(`Invalid effect: ${key}`);
    bounded(p,'diffusionStrength',0,1);
    bounded(p,'printContrast',.6,1.6);
    bounded(p,'developerExhaustion',0,1);
    for (const [key, lo, hi] of [['densityCurveGamma', .2, 4], ['grainBlur', 0, 10], ['preflashExposure', 0, 1], ['scannerLensBlur', 0, 20], ['enlargerLensBlur', 0, 20], ['scannerUnsharpRadius', 0, 20], ['scannerUnsharpAmount', 0, 4]] as const) bounded(p, key, lo, hi);
    for (const [key, [lo, hi]] of Object.entries(EFFECT_RANGES)) bounded(object(p.effects), key, lo, hi);
  }
}
function cleanSettings(raw: unknown, groups: StyleGroup[]): StylePreset['settings'] {
  const s = object(raw), p = object(s.params), a = object(s.adjustments);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Style settings must be an object');
  for (const key of ['params', 'adjustments']) if (Object.hasOwn(s, key) && (!s[key] || typeof s[key] !== 'object' || Array.isArray(s[key]))) throw new Error(`Invalid style ${key}`);
  if (!finiteTree(s)) throw new Error('Style contains invalid numeric values');
  validateSettings(p, a, groups);
  const clean = decodeSidecar({ ...newSidecar(), params: p, adjustments: a });
  const params: Record<string, unknown> = {}, adjustments: Record<string, unknown> = {};
  const select = (keys: readonly string[], input: Record<string, unknown>, normalized: object, out: Record<string, unknown>) => {
    for (const key of keys) if (Object.hasOwn(input, key)) {
      const value = (normalized as Record<string, unknown>)[key];
      if (value !== undefined) out[key] = structuredClone(value);
    }
  };
  if (groups.includes('materials')) select(materialKeys, p, clean.params, params);
  if (groups.includes('effects')) select(effectKeys, p, clean.params, params);
  for (const group of groups) select(gradeKeys[group], a, clean.adjustments, adjustments);
  return { ...(Object.keys(params).length ? { params } : {}), ...(Object.keys(adjustments).length ? { adjustments } : {}) };
}
export function decodeStyle(raw: unknown): StylePreset {
  const o = object(raw);
  if (o.format !== 'spektra-style' || o.version !== 1 || typeof o.name !== 'string' || !o.name.trim() || o.name.length > 80 ||
      typeof o.id !== 'string' || !o.id || o.id.length > 120 || !Array.isArray(o.groups) || !o.groups.length ||
      o.groups.some(g => !STYLE_GROUPS.includes(g)) || styleValueSize(o) > 8 * 1024 * 1024) throw new Error('Invalid Spektra style');
  const groups = [...new Set(o.groups)] as StyleGroup[];
  return { format: 'spektra-style', version: 1, id: o.id, name: o.name.trim(), kind: groups.every(g => g === 'materials') ? 'materials' : 'look', groups,
    settings: cleanSettings(o.settings, groups), ...(typeof o.source === 'string' ? { source: o.source.slice(0, 160) } : {}) };
}
export function captureStyle(sidecar: Sidecar, name: string, groups: StyleGroup[] = DEFAULT_STYLE_GROUPS, id = `user:${crypto.randomUUID()}`): StylePreset {
  return decodeStyle({ format: 'spektra-style', version: 1, id, name, groups,
    settings: { params: sidecar.params, adjustments: { vibrance: 0, hsl: {}, texture: 0, clarity: 0, ...sidecar.adjustments } } });
}
export function applyStyle(style: StylePreset, target: Sidecar): Sidecar {
  const clean = decodeStyle(style);
  const adjustments = { ...target.adjustments, ...structuredClone(clean.settings.adjustments) };
  // A saved group also restores absent optional controls to neutral. Imported
  // partial styles only carry the keys they can reproduce.
  if (clean.groups.includes('lut') && !clean.settings.adjustments?.creativeLut) delete adjustments.creativeLut;
  const params = { ...target.params, ...structuredClone(clean.settings.params) };
  return { ...target, params, adjustments, ...(target.cameraExposure ? { cameraExposure: cameraExposureAfterParams(target.cameraExposure, target.params, params) } : {}) };
}
export function stylePreviewKey(base: { source: unknown; sidecar: Sidecar; display: string }, style: StylePreset): string {
  return JSON.stringify([base.source, base.sidecar.decode, base.sidecar.params, base.sidecar.adjustments, base.sidecar.geometry,
    base.sidecar.noFilm, base.sidecar.filmStrength, base.display, style.groups, style.settings]);
}
const looks: [string, string, Partial<Adjustments>][] = [
  ['soft-portrait', 'Soft portrait · 柔和人像', { contrast: -8, highlights: -12, vibrance: 8 }],
  ['warm-day', 'Warm daylight · 暖调日光', { saturation: -5, colorBalance: { ...newSidecar().adjustments.colorBalance, highlights: { hue: 42, saturation: .06, luminance: 0 } } }],
  ['quiet-colour', 'Quiet colour · 克制色彩', { saturation: -18, contrast: -5 }],
  ['deep-print', 'Deep print · 浓郁印相', { contrast: 14, blackPoint: -6, highlights: -8, vibrance: 6 }],
];
export const BUILTIN_STYLES: StylePreset[] = [
  ...STOCK_COMBINATIONS.map(c => decodeStyle({ format: 'spektra-style', version: 1, id: `builtin:${c.id}`, name: c.id.replaceAll('_', ' ').replace('/', ' + '),
    groups: ['materials'], settings: { params: { filmStock: c.filmStock, printStock: c.printStock, scanFilm: c.output === 'scan', digitalIntermediate: c.output === 'di' } } })),
  ...looks.map(([id, name, adjustments]) => decodeStyle({ format: 'spektra-style', version: 1, id: `builtin:${id}`, name,
    groups: ['tone', 'colour', 'detail'], settings: { adjustments: { hsl: {}, vibrance: 0, texture: 0, clarity: 0, ...newSidecar().adjustments, ...adjustments } } })),
];
