import { describe, expect, it } from 'vitest';
import { newSidecar } from './sidecar';
import { applyStyle, captureStyle, decodeStyle, stylePreviewKey, BUILTIN_STYLES } from './styles';

describe('portable styles', () => {
  it('retains named optics when saving and reloading an effects style',()=>{
    const source=structuredClone(newSidecar());source.params.extensions={diffusion_filter_active:true,diffusion_filter_family:'cinebloom',diffusion_filter_strength:.75,leak_kind:'spot',leak_seed:345};
    const saved=captureStyle(source,'Optical style',['effects']);
    const restored=decodeStyle(JSON.parse(JSON.stringify(saved)));
    expect(applyStyle(restored,newSidecar()).params.extensions).toMatchObject(source.params.extensions);
  });
  it('keeps photo-specific capture, exposure, geometry and marks out of a default style', () => {
    const source = structuredClone(newSidecar());
    source.decode.temperature = 3200; source.adjustments.exposure = 2;
    source.adjustments.contrast = 23; source.adjustments.localMasks = [];
    source.params.filmEdge.active = true;
    const style = captureStyle(source, 'Soft print');
    const target = structuredClone(newSidecar()); target.adjustments.exposure = -.7;
    const after = applyStyle(style, target);
    expect(after.adjustments.contrast).toBe(23);
    expect(after.adjustments.exposure).toBe(-.7);
    expect(after.decode).toEqual(target.decode);
    expect(after.geometry).toEqual(target.geometry);
    expect(after.params.filmEdge).toEqual(target.params.filmEdge);
    expect(JSON.stringify(style)).not.toContain('localMasks');
  });
  it('material combinations change only material and output selections', () => {
    const source = structuredClone(newSidecar()); source.params.filmStock = 'kodak_gold_200';
    const style = captureStyle(source, 'Gold', ['materials']);
    const target = structuredClone(newSidecar()); target.adjustments.contrast = 31;
    expect(applyStyle(style, target).adjustments).toEqual(target.adjustments);
    expect(applyStyle(style, target).params.filmStock).toBe('kodak_gold_200');
  });
  it('preserves paper grade and optional optical diffusion in their intended groups',()=>{
    const photo=structuredClone(newSidecar());photo.params.paperGrade=4.5;photo.params.diffusionActive=true;photo.params.diffusionStrength=.5;
    expect(captureStyle(photo,'Silver',['materials']).settings.params?.paperGrade).toBe(4.5);
    expect(captureStyle(photo,'Diffusion',['effects']).settings.params).toMatchObject({diffusionActive:true,diffusionStrength:.5});
    const style=captureStyle(photo,'Silver',['materials']);
    expect(()=>decodeStyle({...style,settings:{params:{paperGrade:-.5}}})).toThrow('paperGrade');
  });
  it('round trips embedded style values and rejects wrong formats and nonfinite settings', () => {
    const style = captureStyle(newSidecar(), 'Neutral');
    expect(decodeStyle(JSON.parse(JSON.stringify(style)))).toEqual(style);
    expect(() => decodeStyle({ ...style, format: 'random-json' })).toThrow();
    expect(() => decodeStyle({ ...style, settings: { adjustments: { contrast: NaN } } })).toThrow();
  });
  it('preview identities include source revision, base edits, style values and display', () => {
    const style = captureStyle(newSidecar(), 'Neutral');
    const base = { source: ['x.raw', 42, 100], sidecar: newSidecar(), display: 'srgb' };
    const key = stylePreviewKey(base, style);
    expect(stylePreviewKey({ ...base, source: ['x.raw', 42, 101] }, style)).not.toBe(key);
    expect(stylePreviewKey({ ...base, display: 'display-p3' }, style)).not.toBe(key);
    const next = structuredClone(style); next.settings.adjustments!.contrast = 10;
    expect(stylePreviewKey(base, next)).not.toBe(key);
  });
  it('built-in looks clear prior optional colour/detail settings and use native colour-zone ranges', () => {
    const target = structuredClone(newSidecar()); target.adjustments.hsl = { red: { hue: 10, saturation: 50, luminance: 10 } }; target.adjustments.texture = 50;
    const quiet = BUILTIN_STYLES.find(s => s.id === 'builtin:quiet-colour')!;
    expect(applyStyle(quiet, target).adjustments.hsl).toEqual({}); expect(applyStyle(quiet, target).adjustments.texture).toBe(0);
    const warm = BUILTIN_STYLES.find(s => s.id === 'builtin:warm-day')!;
    expect(warm.settings.adjustments?.colorBalance?.highlights.saturation).toBe(.06);
    expect(() => decodeStyle({ ...warm, settings: { adjustments: { colorBalance: { highlights: { saturation: 6 } } } } })).toThrow();
    expect(() => decodeStyle({ ...quiet, settings: { adjustments: { contrast: '20' } } })).toThrow();
    expect(() => decodeStyle({ ...quiet, settings: { adjustments: { curves: { rgb: { points: [[0, 0], [0, 1]] } } } } })).toThrow();
  });
});
