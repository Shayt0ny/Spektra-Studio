import { fitPlacement, measuredFromReply, placementWindow, type LatitudeReply, type PlacementIssue } from './latitude';
import type { SceneLatitudeSettings } from './params';

export type SceneAdaptationMode = 'fit' | 'keep_exposure';
export type SceneAdaptationResult =
  | { ok: true; exposureShift: number; placement: SceneLatitudeSettings }
  | { ok: false; reason: 'measurement' | 'flat' | 'exposure' | 'latitude'; issue?: PlacementIssue };

/** Fit measured scene extremes to the current rendered medium. No stock-name
 * heuristics, image recognition, sharpening, saturation or material edits.
 * The limits are product policy; all tonal boundaries come from the engine.
 */
export function adaptMeasuredScene(reply: LatitudeReply, mode: SceneAdaptationMode, base: SceneLatitudeSettings): SceneAdaptationResult {
  const at = measuredFromReply(reply), medium = reply?.medium, scene = reply?.scene;
  if (!at || !medium || !scene || !['fit', 'keep_exposure'].includes(mode) ||
    ![medium.shadow_ev, medium.highlight_ev, scene.samples, ...Object.values(at)].every(Number.isFinite) ||
    scene.samples < 32 || medium.highlight_ev - medium.shadow_ev < .5 ||
    Math.abs(at.highlightBoundary - medium.highlight_ev) > .001 || Math.abs(at.shadowBoundary - medium.shadow_ev) > .001)
    return { ok: false, reason: 'measurement' };
  if (at.highlightExtreme - at.shadowExtreme < .25) return { ok: false, reason: 'flat' };
  const margin = .25;
  const lower = at.shadowBoundary + margin - at.shadowExtreme;
  const upper = at.highlightBoundary - margin - at.highlightExtreme;
  // If the scene fits, move only as far as necessary; if it does not, balance
  // the overflow rather than metering a dark background up into a bright face.
  const ideal = mode === 'keep_exposure' ? 0 : lower <= upper ? Math.max(lower, Math.min(upper, 0)) : (lower + upper) / 2;
  if (!Number.isFinite(ideal) || Math.abs(ideal) > 2) return { ok: false, reason: 'exposure' };
  const exposureShift = Math.abs(ideal) < .015 ? 0 : Math.round(ideal * 100) / 100;
  const shifted = { ...at, highlightExtreme: at.highlightExtreme + exposureShift, shadowExtreme: at.shadowExtreme + exposureShift };
  // Margin guides exposure, but does not justify compressing a scene whose
  // extremes already fit the actual material boundaries.
  let highlight = shifted.highlightExtreme > at.highlightBoundary ? shifted.highlightExtreme - at.highlightBoundary + margin : 0;
  let shadow = shifted.shadowExtreme < at.shadowBoundary ? at.shadowBoundary - shifted.shadowExtreme + margin : 0;
  let fit = fitPlacement(shifted, highlight, shadow, base);
  if (fit.issue?.code === 'room_below_minimum') {
    for (const side of ['highlight', 'shadow'] as const) {
      const value = side === 'highlight' ? highlight : shadow;
      if (value <= 0) continue;
      const window = placementWindow(shifted, side, side === 'highlight' ? shadow : highlight, base).span;
      if (!window || value > window[1]) continue;
      if (side === 'highlight') highlight = Math.max(value, window[0]); else shadow = Math.max(value, window[0]);
    }
    fit = fitPlacement(shifted, highlight, shadow, base);
  }
  return fit.issue ? { ok: false, reason: 'latitude', issue: fit.issue } : { ok: true, exposureShift, placement: fit.placed };
}
