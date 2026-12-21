// A camera JPEG is a per-source brightness reference, never a film profile or
// another automatic-meter algorithm. The frozen EV lives in the existing wire
// baseline; this metadata only explains its provenance in the photo recipe.
import type { DecodeSettings } from './sidecar';
import type { FilmParams } from './params';
import { decodeWire } from './whiteBalance';

export interface CameraExposureMeasurement {
  ev: number;
  source: 'embedded-jpeg';
  sourceKey: string;
  sourcePath: string;
  decodeKey: string;
  fileKey: string;
  sampleCount?: number;
  spreadEV?: number;
}
export interface CameraExposureSettings {
  mode: 'camera-preview' | 'custom' | 'linear' | 'meter';
  reference?: CameraExposureMeasurement;
}
const object = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown, max: number) => typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;
// Decode recipes are immutable session snapshots: setDecode and sidecar loads
// replace the root object. Cache by that owner so inspector redraws do not
// traverse a potentially large local DCP again. This is invalidation identity,
// not an authentication digest; the native source_key remains authoritative.
const decodeKeys = new WeakMap<DecodeSettings, string>();
export function cameraDecodeKey(decode: DecodeSettings): string {
  const cached = decodeKeys.get(decode); if (cached) return cached;
  const stable = (value: unknown): unknown => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, stable(v)])) : value;
  const value = JSON.stringify(stable(decodeWire(decode, true)));
  let a = 2166136261, b = 2654435769;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i); a = Math.imul(a ^ code, 16777619); b = Math.imul(b ^ code, 2246822519);
  }
  const key = `camera-decode.v1:${value.length}:${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
  decodeKeys.set(decode, key); return key;
}
export function decodeCameraExposure(value: unknown): CameraExposureSettings | undefined {
  const saved = object(value), r = object(saved.reference);
  const mode = saved.mode;
  if (mode !== 'camera-preview' && mode !== 'custom' && mode !== 'linear' && mode !== 'meter') return undefined;
  let reference: CameraExposureMeasurement | undefined;
  if (r.source === 'embedded-jpeg' && typeof r.ev === 'number' && Number.isFinite(r.ev) && Math.abs(r.ev) <= 64
    && text(r.sourceKey, 4096) && text(r.sourcePath, 32768) && text(r.decodeKey, 1024 * 1024)
    && typeof r.fileKey === 'string' && r.fileKey.length <= 4096) {
    reference = { ev: r.ev, source: 'embedded-jpeg', sourceKey: r.sourceKey as string, sourcePath: r.sourcePath as string,
      decodeKey: r.decodeKey as string, fileKey: r.fileKey,
      ...(typeof r.sampleCount === 'number' && Number.isSafeInteger(r.sampleCount) && r.sampleCount > 0 ? { sampleCount: r.sampleCount } : {}),
      ...(typeof r.spreadEV === 'number' && Number.isFinite(r.spreadEV) && r.spreadEV >= 0 ? { spreadEV: r.spreadEV } : {}) };
  }
  if (mode === 'camera-preview' && !reference) return undefined;
  return { mode, ...(reference ? { reference } : {}) };
}

/** Changing the ordinary meter/manual baseline changes the selected source of
 * brightness. Film compensation alone keeps the camera reference selected. */
export function cameraExposureAfterParams(saved: CameraExposureSettings | undefined, before: FilmParams, after: FilmParams): CameraExposureSettings | undefined {
  if (!saved || before.autoExposure === after.autoExposure && before.exposureBaselineEV === after.exposureBaselineEV) return saved;
  return { ...saved, mode: after.autoExposure ? 'meter' : after.exposureBaselineEV === 0 ? 'linear' : 'custom' };
}

export function cameraReferenceStale(reference: CameraExposureMeasurement, path: string | null, decode: DecodeSettings, fileKey: string): boolean {
  return reference.sourcePath !== path || reference.decodeKey !== cameraDecodeKey(decode)
    || !!reference.fileKey && !!fileKey && reference.fileKey !== fileKey;
}
