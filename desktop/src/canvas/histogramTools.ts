// Display-only tools. Nothing in this store enters a recipe or exported pixels.
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Histogram } from './histogram-core';
export const HISTOGRAM_FIELDS = ['blackPoint', 'shadows', 'exposure', 'highlights', 'whitePoint'] as const;
export type HistogramField = typeof HISTOGRAM_FIELDS[number];
export type ClippingMode = 0 | 1 | 2 | 3; // shadow bit, highlight bit
export function histogramRegion(fraction: number): HistogramField {
  return HISTOGRAM_FIELDS[Math.max(0, Math.min(4, Math.floor(fraction * 5)))]!;
}
export function histogramValue(field: HistogramField, start: number, fraction: number) {
  const span = field === 'exposure' ? 4 : 200, limit = field === 'exposure' ? 5 : 100;
  return Math.max(-limit, Math.min(limit, start + fraction * span));
}
export function clippingCounts(px: Uint8Array) {
  let total = 0, shadows = 0, highlights = 0;
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (!px[i + 3]) continue;
    total++;
    if (Math.max(px[i]!, px[i + 1]!, px[i + 2]!) === 0) shadows++;
    if (Math.max(px[i]!, px[i + 1]!, px[i + 2]!) === 255) highlights++;
  }
  return { total, shadows, highlights };
}
interface HistogramToolsState {
  histogram: Histogram | null;
  counts: ReturnType<typeof clippingCounts>;
  colorSpace: 'srgb' | 'display-p3';
  clipping: ClippingMode;
}
export const histogramTools = createStore<HistogramToolsState>(() => ({ histogram: null, counts: { total: 0, shadows: 0, highlights: 0 }, colorSpace: 'srgb', clipping: 0 }));
export const useHistogramTools = <T>(selector: (s: HistogramToolsState) => T) => useStore(histogramTools, selector);
export function publishHistogram(histogram: Histogram | null, px?: Uint8Array, colorSpace: 'srgb' | 'display-p3' = 'srgb') {
  histogramTools.setState({ histogram, counts: px ? clippingCounts(px) : { total: 0, shadows: 0, highlights: 0 }, colorSpace });
}
export function toggleClipping(bit?: 1 | 2) {
  const clipping = histogramTools.getState().clipping;
  histogramTools.setState({ clipping: (bit ? clipping ^ bit : clipping ? 0 : 3) as ClippingMode });
}
