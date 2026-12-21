import { expect, it } from 'vitest';
import { renderSeed } from './renderSeed';

it('keeps a source seed across Windows path spelling and processor changes', () => {
  expect(renderSeed('C:\\OWNED\\chart.raw')).toBe(renderSeed('c:/owned/chart.raw'));
  expect(renderSeed('C:/owned/chart.raw')).toBeGreaterThanOrEqual(0);
  expect(renderSeed('C:/owned/chart.raw')).toBeLessThanOrEqual(0xffffffff);
  expect(renderSeed('C:/owned/chart.raw')).not.toBe(renderSeed('C:/owned/other.raw'));
});
