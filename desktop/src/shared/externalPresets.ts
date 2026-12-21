// Partial Adobe preset compatibility. Values target Post-Dev; no Adobe maths,
// camera profiles, physical grain or capture white balance are substituted.
import { ADJUSTMENTS_DEFAULT, type Adjustments, type CurvePoint } from './adjustments';
import { decodeStyle, type StyleGroup, type StylePreset } from './styles';
import { HSL_NAMES } from './colorDetail';
export interface ImportedStyle { style: StylePreset; mapped: string[]; approximate: string[]; unsupported: string[] }
const CRS = 'http://ns.adobe.com/camera-raw-settings/1.0/';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
function number(v: unknown): number | null { const n = typeof v === 'string' && v.trim() ? Number(v) : typeof v === 'number' ? v : NaN; return Number.isFinite(n) ? n : null; }
const basic: Record<string, keyof Adjustments> = {
  Exposure2012: 'exposure', Exposure: 'exposure', Contrast2012: 'contrast', Highlights2012: 'highlights', Shadows2012: 'shadows',
  Whites2012: 'whitePoint', Blacks2012: 'blackPoint', Vibrance: 'vibrance', Saturation: 'saturation', Clarity2012: 'clarity', Texture: 'texture',
};
const metadata = new Set(['Name', 'Version', 'ProcessVersion', 'PresetType', 'Cluster', 'UUID', 'Copyright', 'ContactInfo', 'HasSettings', 'AlreadyApplied', 'SupportsAmount', 'SupportsAmount2', 'SupportsColor', 'SupportsMonochrome', 'SupportsHighDynamicRange', 'SupportsNormalDynamicRange', 'SupportsSceneReferred', 'SupportsOutputReferred', 'CameraModelRestriction', 'ToneCurveName', 'ToneCurveName2012']);
function xmp(text: string): { name?: string; values: Record<string, unknown> } {
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('XML entities and document types are not supported');
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('Malformed XMP preset');
  const values: Record<string, unknown> = {}; let name: string | undefined;
  for (const node of [...xml.getElementsByTagNameNS(RDF, 'Description')]) {
    for (const attribute of [...node.attributes]) if (attribute.namespaceURI === CRS) values[attribute.localName] = attribute.value;
    for (const child of [...node.children]) if (child.namespaceURI === CRS) {
      const items = [...child.getElementsByTagNameNS(RDF, 'li')].map(item => item.textContent?.trim() ?? '');
      if (child.localName === 'Name') name = items[0] || child.textContent?.trim();
      else values[child.localName] = items.length ? items : child.textContent?.trim() || true;
    }
  }
  return { name: name || (typeof values.Name === 'string' ? values.Name : undefined), values };
}
function legacy(text: string): { name?: string; values: Record<string, unknown> } {
  const start = /\bsettings\s*=\s*\{/.exec(text);
  if (!start) throw new Error('No Lightroom settings table found');
  let i = start.index + start[0].length, depth = 1, quote = '', escaped = false, end = i;
  for (; i < text.length; i++) {
    const c = text[i]!;
    if (quote) { if (escaped) escaped = false; else if (c === '\\') escaped = true; else if (c === quote) quote = ''; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && !--depth) { end = i; break; }
  }
  if (depth) throw new Error('Malformed Lightroom settings table');
  const values: Record<string, unknown> = {}, body = text.slice(start.index + start[0].length, end);
  for (const match of body.matchAll(/(\w+)\s*=\s*(\{[^{}]*\}|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[-+\d.eE]+|true|false)/g)) {
    const [, key, raw] = match;
    if (raw!.startsWith('{')) values[key!] = raw!.slice(1, -1).split(',').map(x => x.trim()).filter(Boolean);
    else values[key!] = raw!.replace(/^["']|["']$/g, '');
  }
  return { name: /\btitle\s*=\s*(?:ZSTR\s*)?["']([^"']+)/.exec(text)?.[1], values };
}
function curve(raw: unknown): CurvePoint[] {
  if (!Array.isArray(raw)) throw new Error('Invalid preset curve');
  const nums = raw.flatMap(v => String(v).split(/[ ,]+/).filter(Boolean).map(Number));
  if (nums.length < 4 || nums.length > 128 || nums.length % 2 || nums.some(n => !Number.isFinite(n) || n < 0 || n > 255)) throw new Error('Invalid preset curve');
  const points: CurvePoint[] = [];
  for (let i = 0; i < nums.length; i += 2) points.push([nums[i]! / 255, nums[i + 1]! / 255]);
  if (points.some((p, i) => i > 0 && p[0] <= points[i - 1]![0])) throw new Error('Preset curve input must increase');
  return points;
}
export function parseExternalPreset(filename: string, text: string): ImportedStyle {
  if (new TextEncoder().encode(text).length > 8 * 1024 * 1024) throw new Error('Preset exceeds 8 MB');
  const source = /\.xmp$/i.test(filename) ? xmp(text) : /\.lrtemplate$/i.test(filename) ? legacy(text) : null;
  if (!source || !Object.keys(source.values).length) throw new Error('No supported Lightroom / Camera Raw settings found');
  const adjustments: Partial<Adjustments> = {}, mapped: string[] = [], approximate: string[] = [], unsupported: string[] = [];
  const used = new Set<string>();
  for (const [key, field] of Object.entries(basic)) {
    const n = number(source.values[key]); if (n === null) continue;
    (adjustments as Record<string, unknown>)[field] = clamp(n, field === 'exposure' ? -5 : -100, field === 'exposure' ? 5 : 100);
    approximate.push(key); used.add(key);
  }
  const curveNames = { ToneCurvePV2012: 'rgb', ToneCurvePV2012Red: 'red', ToneCurvePV2012Green: 'green', ToneCurvePV2012Blue: 'blue' } as const;
  for (const [key, channel] of Object.entries(curveNames)) if (source.values[key]) {
    adjustments.curves ??= structuredClone(ADJUSTMENTS_DEFAULT.curves);
    adjustments.curves[channel] = { points: curve(source.values[key]) }; used.add(key); mapped.push(key);
  }
  for (const name of HSL_NAMES) {
    const adobe = name[0]!.toUpperCase() + name.slice(1), band = { hue: 0, saturation: 0, luminance: 0 }; let found = false;
    for (const [stem, field] of [['Hue', 'hue'], ['Saturation', 'saturation'], ['Luminance', 'luminance']] as const) {
      const key = `${stem}Adjustment${adobe}`, n = number(source.values[key]);
      if (n !== null) { band[field] = clamp(n, -100, 100) * (field === 'hue' ? .3 : 1); used.add(key); approximate.push(key); found = true; }
    }
    if (found) { adjustments.hsl ??= {}; adjustments.hsl[name] = band; }
  }
  const zones = [
    ['shadows', 'SplitToningShadowHue', 'SplitToningShadowSaturation'],
    ['highlights', 'SplitToningHighlightHue', 'SplitToningHighlightSaturation'],
    ['midtones', 'ColorGradeMidtoneHue', 'ColorGradeMidtoneSat'],
  ] as const;
  for (const [zone, hue, saturation] of zones) if (number(source.values[hue]) !== null || number(source.values[saturation]) !== null) {
    adjustments.colorBalance ??= structuredClone(ADJUSTMENTS_DEFAULT.colorBalance);
    adjustments.colorBalance[zone] = { hue: clamp(number(source.values[hue]) ?? 0, 0, 360), saturation: clamp(number(source.values[saturation]) ?? 0, 0, 100) / 100, luminance: 0 };
    for (const key of [hue, saturation]) if (Object.hasOwn(source.values, key)) { used.add(key); approximate.push(key); }
  }
  if (String(source.values.ConvertToGrayscale).toLowerCase() === 'true') { adjustments.saturation = -100; adjustments.vibrance = 0; used.add('ConvertToGrayscale'); approximate.push('ConvertToGrayscale'); }
  for (const [key, value] of Object.entries(source.values)) if (!used.has(key) && !metadata.has(key)) {
    const n = number(value); if (n !== 0 && value !== 'false' && value !== false && value !== '') unsupported.push(key);
  }
  const groups: StyleGroup[] = ['tone', 'colour', 'detail']; if (Object.hasOwn(adjustments, 'exposure')) groups.push('exposure');
  const name = (source.name || filename.replace(/\.[^.]+$/, '')).slice(0, 80);
  return { style: decodeStyle({ format: 'spektra-style', version: 1, id: `import:${crypto.randomUUID()}`, name, groups,
    settings: { adjustments }, source: /\.xmp$/i.test(filename) ? 'Lightroom / Camera Raw XMP' : 'Lightroom legacy preset' }), mapped, approximate, unsupported: [...new Set(unsupported)].sort() };
}
