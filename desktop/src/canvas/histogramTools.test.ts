import { describe, expect, it } from 'vitest';
import { histogramRegion, histogramValue, clippingCounts } from './histogramTools';

describe('output histogram tools', () => {
  it('maps five regions to Post-Dev controls without changing physical exposure', () => {
    expect([0, .2, .4, .6, .8, 1].map(histogramRegion)).toEqual(['blackPoint', 'shadows', 'exposure', 'highlights', 'whitePoint', 'whitePoint']);
    expect(histogramValue('exposure', 1, .5)).toBe(3);
    expect(histogramValue('shadows', 90, .5)).toBe(100);
    expect(histogramValue('blackPoint', -90, -.5)).toBe(-100);
  });
  it('counts display black and clipped channels independently, ignoring transparent padding', () => {
    const pixels = new Uint8Array([0,0,0,255, 255,30,10,255, 0,100,60,255, 0,0,0,0]);
    expect(clippingCounts(pixels)).toEqual({ total: 3, shadows: 1, highlights: 1 });
  });
});
