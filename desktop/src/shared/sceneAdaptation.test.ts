import { describe, expect, it } from 'vitest';
import { adaptMeasuredScene } from './sceneAdaptation';
import { SCENE_LATITUDE_DEFAULT } from './params';
import type { LatitudeReply } from './latitude';
function measured(low: number, high: number, black = -5, white = 3): LatitudeReply {
  const side = { on: false, pull_back: 0, minimum_pull_back: 0, landing_ev: 0, slope_at_extreme: 1 };
  return { medium: { shadow_ev: black, highlight_ev: white }, scene: { samples: 1024 },
    fit: { highlight: { ...side, scene_extreme_ev: high, medium_boundary_ev: white },
      shadow: { ...side, scene_extreme_ev: low, medium_boundary_ev: black } } } as LatitudeReply;
}
const adapt = (r: LatitudeReply, mode: 'fit' | 'keep_exposure' = 'fit') => adaptMeasuredScene(r, mode, SCENE_LATITUDE_DEFAULT);
describe('measured scene adaptation', () => {
  it('leaves an already fitting scene at its current exposure without adding compression', () => {
    expect(adapt(measured(-4, 2))).toMatchObject({ ok: true, exposureShift: 0, placement: { active: false, highlightPullBack: 0, shadowPullBack: 0 } });
  });
  it('moves a slightly low scene into the medium without the global meter overexposing its bright subject', () => {
    const r = adapt(measured(-5.5326, 1.7313, -5.0926, 2.5326));
    expect(r).toMatchObject({ ok: true, exposureShift: .62, placement: { active: false } });
    expect(adapt(measured(-5.5326 + .62, 1.7313 + .62, -5.0926, 2.5326))).toMatchObject({ ok: true, exposureShift: 0 });
  });
  it('is representation-invariant when an existing exposure and its inverse adjustment describe the same scene', () => {
    const a = adapt(measured(-5.5326, 1.7313, -5.0926, 2.5326));
    const b = adapt(measured(-5.5326 + 1, 1.7313 + 1, -5.0926, 2.5326));
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.exposureShift).toBeCloseTo(b.exposureShift + 1, 10);
  });
  it('fits overflow using the selected medium rather than assigning a universal curve', () => {
    const narrow = adapt(measured(-7, 5)), wide = adapt(measured(-7, 5, -8, 6));
    expect(narrow).toMatchObject({ ok: true, placement: { active: true, highlightPullBack: 2.25, shadowPullBack: 2.25 } });
    expect(wide).toMatchObject({ ok: true, exposureShift: 0, placement: { active: false } });
  });
  it('supports keeping intentional low-key exposure while fitting the shadows', () => {
    expect(adapt(measured(-5.5326, 1.7313, -5.0926, 2.5326), 'keep_exposure')).toMatchObject({ ok: true, exposureShift: 0, placement: { shadowPullBack: .6900000000000004, highlightPullBack: 0 } });
  });
  it('refuses missing, flat, out-of-policy and impossible scenes rather than inventing recoverable detail', () => {
    expect(adapt({} as LatitudeReply)).toEqual({ ok: false, reason: 'measurement' });
    expect(adapt(measured(0, .01))).toEqual({ ok: false, reason: 'flat' });
    expect(adapt(measured(-20, -15))).toEqual({ ok: false, reason: 'exposure' });
    expect(adapt(measured(-20, 20), 'keep_exposure')).toMatchObject({ ok: false, reason: 'latitude' });
    const invalid = measured(-4, 2); invalid.medium.highlight_ev = NaN;
    expect(adapt(invalid)).toEqual({ ok: false, reason: 'measurement' });
  });
});
