import { expect, it } from 'vitest';
import { loadSettings } from './settings';
const saved = (value: unknown) => ({ getItem: () => JSON.stringify(value) });
it('preselects GPU for new settings without changing preview resolution', () => {
  expect(loadSettings(null).gpuAcceleration).toBe('on');
  const settings = loadSettings(saved({ previewLongEdge: 1920 }));
  expect(settings.gpuAcceleration).toBe('on'); expect(settings.previewLongEdge).toBe(1920);
});
it('migrates legacy automatic and hybrid preferences to the GPU choice', () => {
  for (const mode of ['auto', 'hybrid', 'cuda']) expect(loadSettings(saved({ gpuAcceleration: mode })).gpuAcceleration).toBe('on');
});
it('retains the explicit CPU or GPU preselection', () => {
  for (const mode of ['off', 'on']) expect(loadSettings(saved({ gpuAcceleration: mode })).gpuAcceleration).toBe(mode);
});
