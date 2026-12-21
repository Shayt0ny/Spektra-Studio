import { expect, it } from 'vitest';
import { cameraDecodeKey } from './cameraExposure';
import { decodeSidecar, encodeSidecar, newSidecar } from './sidecar';

it('keeps a legal large DCP reference compact across saving/reopening and caches immutable decode snapshots', () => {
  const table = Array<number>(90 * 64 * 8 * 3).fill(.123456789);
  let tableReads = 0;
  const tags: Record<string, number[]> = { '50937': [90, 64, 8], get '50938'() { tableReads++; return table; } };
  const sidecar = structuredClone(newSidecar());
  sidecar.decode = { ...sidecar.decode, apply_camera_curve: true, cameraCurve: { profile: {
    version: 1, name: 'owned-large.dcp', camera: 'Fixture', description: '', copyright: '', tags,
  } } };
  const key = cameraDecodeKey(sidecar.decode), readOnce = tableReads;
  expect(key.length).toBeLessThan(96);
  expect(cameraDecodeKey(sidecar.decode)).toBe(key); expect(tableReads).toBe(readOnce);
  sidecar.params = { ...sidecar.params, autoExposure: false, exposureBaselineEV: 1.25 };
  sidecar.cameraExposure = { mode: 'camera-preview', reference: { source: 'embedded-jpeg', ev: 1.25,
    sourceKey: 'native-owned-key', sourcePath: '/owned/large.NEF', decodeKey: key, fileKey: '[100,2]' } };
  const saved = JSON.stringify(encodeSidecar(sidecar));
  expect(saved.length).toBeGreaterThan(1024 * 1024);
  const restored = decodeSidecar(JSON.parse(saved));
  expect(restored.cameraExposure).toEqual(sidecar.cameraExposure);
  expect(cameraDecodeKey(restored.decode)).toBe(key);
  expect(cameraDecodeKey({ ...restored.decode, whiteBalance: 'Custom', temperature: 4200 })).not.toBe(key);
});
