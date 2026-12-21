import { describe, expect, it } from 'vitest';
import {
  ADJUSTMENTS_DEFAULT,
  CURVE_IDENTITY,
  SRGB_MID_GREY,
  applyLayer2,
  decodeAdjustments,
  evaluateCurve,
  insertPoint,
  isNeutral,
  tonePosition,
  layer2Tone,
  layer2Uniforms,
  PROPHOTO_MID_GREY,
} from './adjustments';

describe('layer 2', () => {
  it('opens shadows without lifting black, bleaching colour or moving mid-grey/highlights', () => {
    const u = layer2Uniforms({ ...ADJUSTMENTS_DEFAULT, shadows: 100 }, PROPHOTO_MID_GREY);
    expect(layer2Tone([0, 0, 0], u)).toEqual([0, 0, 0]);
    const lifted = layer2Tone([.04, .08, .02], u);
    expect(lifted[1]).toBeGreaterThan(.08);
    expect(lifted[0] / lifted[1]).toBeCloseTo(.5, 6);
    expect(lifted[2] / lifted[1]).toBeCloseTo(.25, 6);
    for (const v of [PROPHOTO_MID_GREY, .7, 1]) expect(layer2Tone([v,v,v], u)[0]).toBeCloseTo(v, 6);
  });

  it('keeps tone ramps ordered at both slider extremes and contrast never inverts tones', () => {
    for (const key of ['shadows','highlights','contrast'] as const) for (const amount of [-100,100]) {
      const u = layer2Uniforms({ ...ADJUSTMENTS_DEFAULT, [key]: amount }, PROPHOTO_MID_GREY);
      let previous = -1;
      for (let i=0;i<=1000;i++) {
        const out = layer2Tone([i/1000,i/1000,i/1000],u)[0];
        expect(out).toBeGreaterThanOrEqual(previous-1e-7); previous=out;
      }
    }
  });

  it('exposure is a stop of linear light in the actual working encoding', () => {
    const v=.2,u=layer2Uniforms({...ADJUSTMENTS_DEFAULT,exposure:1},PROPHOTO_MID_GREY);
    expect(layer2Tone([v,v,v],u)[0]).toBeCloseTo(v*Math.pow(2,1/1.8),6);
  });
  it('is the identity at its defaults', () => {
    const data = new Float32Array([0.1, 0.5, 0.9, 1, 0.3, 0.3, 0.3, 1]);
    const copy = data.slice();
    applyLayer2(data, 2, 1, ADJUSTMENTS_DEFAULT, SRGB_MID_GREY);
    for (let i = 0; i < data.length; i++) expect(data[i]).toBeCloseTo(copy[i]!, 6);
    expect(isNeutral(ADJUSTMENTS_DEFAULT)).toBe(true);
  });

  it('a stop of exposure brightens mid-grey', () => {
    const data = new Float32Array([SRGB_MID_GREY, SRGB_MID_GREY, SRGB_MID_GREY, 1]);
    applyLayer2(data, 1, 1, { ...ADJUSTMENTS_DEFAULT, exposure: 1 }, SRGB_MID_GREY);
    expect(data[0]).toBeGreaterThan(SRGB_MID_GREY + 0.1);
  });

  it('pivots the tone regions on mid-grey', () => {
    expect(tonePosition(SRGB_MID_GREY, SRGB_MID_GREY)).toBeCloseTo(0.5);
    expect(tonePosition(0, SRGB_MID_GREY)).toBe(0);
    expect(tonePosition(1, SRGB_MID_GREY)).toBeCloseTo(1);
  });

  it('curves: the identity is the identity, a point bends it', () => {
    for (const x of [0, 0.25, 0.5, 1]) expect(evaluateCurve(CURVE_IDENTITY, x)).toBeCloseTo(x, 6);
    const { curve } = insertPoint(CURVE_IDENTITY, 0.5, 0.7);
    expect(evaluateCurve(curve, 0.5)).toBeCloseTo(0.7, 6);
  });

  it('decodes Swift curves (CGPoint as [x, y])', () => {
    const a = decodeAdjustments({ curves: { rgb: { points: [[0, 0], [0.5, 0.6], [1, 1]] } }, exposure: 0.5 });
    expect(a.curves.rgb.points).toHaveLength(3);
    expect(a.exposure).toBe(0.5);
    expect(a.enabled).toBe(true);
  });
});
