// sidecar.ts — a frame's edits, in the macOS `Sidecar` JSON shape
// (`Model/Sidecar.swift`, schemaVersion 3).
//
// Where it lives is the core's business (`src-tauri/src/files.rs`:
// `<app data>/Sidecars/<file>-<sha256(path)[:16]>.spektra.json`). What is in
// it is this file's. Keys the port does not model (masks, the
// pair's fields) are carried through untouched, so opening a Mac sidecar here
// and saving it does not lose anything the Mac wrote.

import { type Adjustments, ADJUSTMENTS_DEFAULT, decodeAdjustments } from './adjustments.ts';
import { type Geometry, GEOMETRY_DEFAULT, decodeGeometry, encodeGeometry } from './geometry.ts';
import { type FilmParams, FILM_PARAMS_DEFAULT, decodeFilmParams } from './params.ts';
import type { LensCalibrationProfile } from './lensProfile.ts';
import type { CameraCurveConfiguration } from './rawDevelopment.ts';
import { decodeRawTone, type RawTone } from './rawTone';
import { decodeCameraExposure, type CameraExposureSettings } from './cameraExposure';
export type RawDecoder = 'auto' | 'libraw' | 'candidate';

export type FrameState = 'unprocessed' | 'processed' | 'stale';

export interface DecodeSettings {
  whiteBalance: string;
  temperature: number;
  tint: number;
  temperatureAsShot?: boolean;
  tintAsShot?: boolean;
  lensCorrection: boolean;
  lensProfile?: LensCalibrationProfile;
  apply_camera_curve?: boolean;
  cameraCurve?: CameraCurveConfiguration;
  rawDecoder?: RawDecoder;
  rawTone?: RawTone;
}
export const DECODE_DEFAULT: DecodeSettings = {
  whiteBalance: 'As Shot',
  temperature: 5500,
  tint: 0,
  lensCorrection: false,
  apply_camera_curve: false,
};

export interface Sidecar {
  schemaVersion: number;
  decoder: string;
  decode: DecodeSettings;
  params: FilmParams;
  adjustments: Adjustments;
  geometry: Geometry;
  /** Per photograph viewing choice; never a film parameter or clipboard group. */
  noFilm: boolean;
  filmStrength: number;
  /** The user's crop, restored when a film gate is switched off. */
  heldCrop?: Geometry | null;
  solvedEV?: number | null;
  /** Photo-specific brightness reference provenance; never an engine field. */
  cameraExposure?: CameraExposureSettings;
  placementNeedsFit: boolean;
  state: FrameState;
  /** Everything as read, for the keys the port carries but does not model. */
  raw: Record<string, unknown>;
}

export function newSidecar(): Sidecar {
  return {
    schemaVersion: 3,
    decoder: 'libraw',
    decode: DECODE_DEFAULT,
    params: FILM_PARAMS_DEFAULT,
    adjustments: ADJUSTMENTS_DEFAULT,
    geometry: GEOMETRY_DEFAULT,
    noFilm: false,
    filmStrength: 1,
    solvedEV: null,
    placementNeedsFit: false,
    state: 'unprocessed',
    raw: {},
  };
}

/** Swift encodes a payload-less enum case as `{"processed": {}}`. */
function decodeState(v: unknown): FrameState {
  if (typeof v === 'string' && ['unprocessed', 'processed', 'stale'].includes(v)) return v as FrameState;
  if (v && typeof v === 'object') {
    const k = Object.keys(v)[0];
    if (k === 'processed' || k === 'stale' || k === 'unprocessed') return k;
  }
  return 'unprocessed';
}

export function decodeSidecar(raw: unknown): Sidecar {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const carry = { ...o }; delete carry.spektraHistory; // UI history must not enter render/cache/portable-recipe identities.
  const d = o.decode && typeof o.decode === 'object' ? (o.decode as Record<string, unknown>) : {};
  const cameraExposure = decodeCameraExposure(o.cameraExposure);
  let geometry = GEOMETRY_DEFAULT;
  if (o.geometry) geometry = decodeGeometry(o.geometry);
  else if (o.crop) geometry = decodeGeometry({ crop: o.crop });
  const result:Sidecar = {
    schemaVersion: 3,
    decoder: typeof o.decoder === 'string' ? o.decoder : 'coreimage',
    decode: {
      whiteBalance: typeof d.whiteBalance === 'string' ? d.whiteBalance : DECODE_DEFAULT.whiteBalance,
      temperature: typeof d.temperature === 'number' ? d.temperature : DECODE_DEFAULT.temperature,
      tint: typeof d.tint === 'number' ? d.tint : DECODE_DEFAULT.tint,
      ...(typeof d.temperatureAsShot==='boolean'?{temperatureAsShot:d.temperatureAsShot}:{}),
      ...(typeof d.tintAsShot==='boolean'?{tintAsShot:d.tintAsShot}:{}),
      lensCorrection: d.lensCorrection === true,
      ...(d.lensProfile && typeof d.lensProfile === 'object' ? { lensProfile: d.lensProfile as LensCalibrationProfile } : {}),
      apply_camera_curve: d.apply_camera_curve === true,
      ...(['auto', 'libraw', 'candidate'].includes(String(d.rawDecoder)) ? { rawDecoder: d.rawDecoder as RawDecoder } : {}),
      ...(d.cameraCurve && typeof d.cameraCurve === 'object' ? { cameraCurve: d.cameraCurve as CameraCurveConfiguration } : {}),
      ...(d.rawTone&&typeof d.rawTone==='object'?{rawTone:decodeRawTone(d.rawTone)}:{}),
    },
    params: o.params ? decodeFilmParams(o.params) : FILM_PARAMS_DEFAULT,
    adjustments: o.adjustments ? decodeAdjustments(o.adjustments) : ADJUSTMENTS_DEFAULT,
    geometry,
    noFilm: o.noFilm === true,
    filmStrength: typeof o.filmStrength === 'number' && Number.isFinite(o.filmStrength) ? Math.max(0, Math.min(1, o.filmStrength)) : 1,
    heldCrop: o.heldCrop ? decodeGeometry(o.heldCrop) : null,
    solvedEV: typeof o.solvedEV === 'number' ? o.solvedEV : null,
    ...(cameraExposure ? { cameraExposure } : {}),
    placementNeedsFit: o.placementNeedsFit === true,
    state: decodeState(o.state),
    raw: carry,
  };
  const oldParams=o.params&&typeof o.params==='object'?o.params as Record<string,unknown>:{};
  const oldEdge=oldParams.filmEdge&&typeof oldParams.filmEdge==='object'?oldParams.filmEdge as Record<string,unknown>:{};
  if(result.params.filmEdge.active&&oldEdge.followCrop===undefined&&result.heldCrop){result.geometry=result.heldCrop;result.heldCrop=null;}
  return result;
}

/** Carry newer parameter keys without putting them on the engine wire.
 * Current modeled values always win, including false, null and whole arrays.
 * Known optional fields that the editor clears must stay absent. */
function preserveUnknownParams(raw: unknown, current: unknown): unknown {
  if (!current || typeof current !== 'object' || Array.isArray(current)) return current;
  const old = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const out: Record<string, unknown> = { ...old, ...current };
  for (const [key, value] of Object.entries(current)) out[key] = preserveUnknownParams(old[key], value);
  return out;
}

function preservedSection(raw: unknown, current: object, optional: string[], atomic: string[] = []) {
  const prior = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...raw } as Record<string, unknown> : {};
  for (const key of optional) if (!Object.hasOwn(current, key)) delete prior[key];
  // A replacement profile or LUT is one asset. Don't mix in fields of the previous asset.
  for (const key of atomic) delete prior[key];
  return preserveUnknownParams(prior, current);
}

function savedGeometry(raw: unknown, geometry: Geometry) {
  return preservedSection(raw, encodeGeometry(geometry), ['intendedSize', 'lockedRatio']);
}

export function encodeSidecar(s: Sidecar): Record<string, unknown> {
  const out: Record<string, unknown> = { ...s.raw };
  delete out.crop; // legacy key, superseded by geometry
  out.schemaVersion = 3;
  out.decoder = s.decoder;
  out.decode = preservedSection(s.raw.decode, s.decode,
    ['temperatureAsShot', 'tintAsShot', 'rawDecoder', 'rawTone'], ['cameraCurve', 'lensProfile']);
  out.params = preserveUnknownParams(s.raw.params, s.params);
  out.adjustments = preservedSection(s.raw.adjustments, s.adjustments,
    ['watermarks', 'vibrance', 'castRemoval', 'instantNotes', 'instantFraming', 'instantOutput',
      'materialDetail', 'localMasks', 'hsl', 'texture', 'clarity'], ['creativeLut']);
  out.geometry = savedGeometry(s.raw.geometry, s.geometry);
  if (s.noFilm) out.noFilm = true;
  else delete out.noFilm;
  if (s.filmStrength !== 1) out.filmStrength = s.filmStrength;
  else delete out.filmStrength;
  if (s.heldCrop) out.heldCrop = savedGeometry(s.raw.heldCrop, s.heldCrop);
  else delete out.heldCrop;
  if (s.solvedEV != null) out.solvedEV = s.solvedEV;
  else delete out.solvedEV;
  if (s.cameraExposure) out.cameraExposure = s.cameraExposure;
  else delete out.cameraExposure;
  if (s.placementNeedsFit) out.placementNeedsFit = true;
  else delete out.placementNeedsFit;
  out.state = { [s.state]: {} };
  // `source` is written by the core from the file itself.
  return out;
}

/** DI codes and explicit source viewing do not contain a film-look blend. */
export function filmStrengthWire(s: Pick<Sidecar, 'filmStrength' | 'noFilm' | 'params'>): { film_strength?: number } {
  return !s.noFilm && !s.params.digitalIntermediate && s.filmStrength !== 1 ? { film_strength: s.filmStrength } : {};
}

/** Share edits without local source fingerprints, revision paths or history. */
export function portableRecipe(s:Sidecar):Record<string,unknown> {
  const value=encodeSidecar(s);delete value.source;delete value._spkRevision;delete value.spektraHistory;delete value.cameraExposure;return value;
}
