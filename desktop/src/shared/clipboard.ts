// clipboard.ts — RFC-027's settings clipboard (`Model/SettingsClipboard.swift`):
// what Copy Settings takes and what Paste Settings writes, in groups ticked
// at copy time. Pure: Sidecar in, Sidecar out.
//
// A paste writes *settings, not solved numbers*: the target meters its own
// exposure and fits its own Scene Placement (`placementNeedsFit`).

import type { Sidecar } from './sidecar.ts';
import { jsonEqual } from './params.ts';
import { placementIntent } from './latitude.ts';
import { decodeRawTone, RAW_TONE_DEFAULT } from './rawTone';

export const CLIPBOARD_GROUPS = [
  'filmAndPaper',
  'exposure',
  'rawExposure', 'rawTemperature', 'rawTint', 'rawCurve', 'rawTone', 'enlargerFilters',
  'filmEffects',
  'printEffects',
  'scenePlacement',
  'postExposure','postTemperature','postTint','postCurve',
  'postOther', 'watermarks', 'optics',
] as const;
export type ClipboardGroup = (typeof CLIPBOARD_GROUPS)[number] | 'whiteBalance' | 'postDevelopment';

export const GROUP_PATHS: Record<ClipboardGroup, string[]> = {
  filmAndPaper: ['filmStrength', 'params.filmStock', 'params.printStock', 'params.paperGrade', 'params.scanFilm', 'params.digitalIntermediate', 'params.extendedDynamicRange', 'params.divereInversion', 'params.filmInputIlluminant', 'params.divereDensityGamma'],
  exposure: ['params.autoExposure', 'params.autoExposureMethod', 'params.exposureCompensationEV', 'params.exposureBaselineEV', 'params.printBrightnessStops'],
  whiteBalance: ['decode.whiteBalance', 'decode.temperature', 'decode.tint', 'decode.rawTone', 'params.yFilterShift', 'params.mFilterShift'],
  rawExposure: ['decode.rawTone.exposure'],
  rawTemperature: ['decode.temperature'],
  rawTint: ['decode.tint'],
  rawCurve: ['decode.rawTone.curves','decode.apply_camera_curve','decode.cameraCurve'],
  rawTone: ['contrast','highlights','shadows','whites','blacks','colorBalance','hsl','saturation','vibrance'].map(k=>`decode.rawTone.${k}`),
  enlargerFilters: ['params.yFilterShift','params.mFilterShift'],
  filmEffects: [
    'params.filmFormatMM',
    'params.filmFrame',
    'params.filmSide',
    'params.sideLengthMM',
    'params.grainActive',
    'params.cameraLensBlurUm',
    'params.diffusionActive',
    'params.diffusionStrength',
    'params.grainBlur',
    'params.densityCurveGamma',
    'params.halationActive',
    'params.glareActive',
    'params.effects',
  ],
  printEffects: ['params.printEffects', 'params.printContrast', 'params.developerExhaustion', 'params.preflashExposure', 'params.scannerWhiteCorrection', 'params.scannerBlackCorrection', 'params.scannerLensBlur', 'params.enlargerLensBlur', 'params.scannerUnsharpRadius', 'params.scannerUnsharpAmount'],
  scenePlacement: ['params.sceneLatitude', 'params.sceneMasks','params.sceneCurves','placementNeedsFit'],
  postOther:['enabled','contrast','brightness','saturation','vibrance','highlights','shadows','blackPoint','whitePoint','colorBalance','vignette','hsl','texture','clarity','castRemoval','creativeLut'].map(k=>`adjustments.${k}`),
  postExposure:['adjustments.exposure'],postTemperature:['adjustments.temperature'],postTint:['adjustments.tint'],postCurve:['adjustments.curves'],
  watermarks:['adjustments.watermarks','params.sceneWatermarks'],
  optics:['params.extensions'],
  postDevelopment: ['enabled','temperature','tint','exposure','contrast','brightness','saturation','vibrance','highlights','shadows','blackPoint','whitePoint','curves','colorBalance','vignette','hsl','texture','clarity','castRemoval','creativeLut'].map(k=>`adjustments.${k}`),
};

export interface SettingsClip {
  groups: ClipboardGroup[];
  settings: Sidecar;
  sourceName: string;
}

type Obj = Record<string, unknown>;

function getPath(o: Obj, path: string): unknown {
  return path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Obj)[k] : undefined), o);
}
function setPath(o: Obj, path: string, value: unknown): Obj {
  const [head, ...rest] = path.split('.');
  if (!rest.length) { const next={...o};if(value===undefined)delete next[head!];else next[head!]=value;return next; }
  return { ...o, [head!]: setPath(((o[head!] as Obj) ?? {}) as Obj, rest.join('.'), value) };
}

/** The clip applied to a target sidecar. */
export function applyClip(clip: SettingsClip, target: Sidecar): Sidecar {
  let out = target as unknown as Obj;
  const src = clip.settings as unknown as Obj;
  for (const g of clip.groups) {
    for (const path of GROUP_PATHS[g]) {
      if (path === 'placementNeedsFit') continue;
      if(path.startsWith('decode.rawTone.') && !clip.settings.decode.rawTone && !target.decode.rawTone)continue;
      const value=path.startsWith('decode.rawTone.')?getPath({decode:{rawTone:decodeRawTone(clip.settings.decode.rawTone??RAW_TONE_DEFAULT)}},path):getPath(src,path);
      out = setPath(out, path, structuredClone(value));
    }
    if (g === 'scenePlacement') {
      // The pull-backs travel; the fitted curve is the source photograph's own
      // and is re-fitted on the target.
      const sl = placementIntent(clip.settings.params.sceneLatitude);
      out = setPath(out, 'params.sceneLatitude', sl);
      const active = sl.highlightPullBack > 0 || sl.shadowPullBack > 0;
      out = setPath(out, 'placementNeedsFit', active);
    }
  }
  if(clip.groups.includes('rawTemperature')||clip.groups.includes('rawTint')) {
    const a=clip.settings.decode,b=target.decode;
    const temp=clip.groups.includes('rawTemperature')?(a.temperatureAsShot??a.whiteBalance==='As Shot'):(b.temperatureAsShot??b.whiteBalance==='As Shot');
    const tint=clip.groups.includes('rawTint')?(a.tintAsShot??a.whiteBalance==='As Shot'):(b.tintAsShot??b.whiteBalance==='As Shot');
    if(temp!==(b.temperatureAsShot??b.whiteBalance==='As Shot') || tint!==(b.tintAsShot??b.whiteBalance==='As Shot') ||
      clip.groups.includes('rawTemperature')&&a.temperature!==b.temperature || clip.groups.includes('rawTint')&&a.tint!==b.tint ||
      a.temperatureAsShot!==undefined||a.tintAsShot!==undefined||b.temperatureAsShot!==undefined||b.tintAsShot!==undefined) {
      out=setPath(out,'decode.temperatureAsShot',temp);out=setPath(out,'decode.tintAsShot',tint);
      out=setPath(out,'decode.whiteBalance',temp&&tint?'As Shot':'Custom');
    }
  }
  const changedDecode=out.decode as unknown as Sidecar['decode'];
  if(changedDecode.rawTone)out=setPath(out,'decode.rawTone',decodeRawTone(changedDecode.rawTone));
  if (clip.groups.includes('exposure') && (target.cameraExposure || clip.settings.cameraExposure)) {
    const p = out.params as Sidecar['params'];
    // The EV can be deliberately copied; the source photograph's measured
    // identity must never label that numeric gain as a target measurement.
    out = { ...out, cameraExposure: { mode: p.autoExposure ? 'meter' : p.exposureBaselineEV === 0 ? 'linear' : 'custom' } };
  }
  return out as unknown as Sidecar;
}

export function clipChanges(clip: SettingsClip, target: Sidecar): boolean {
  const next = applyClip(clip, target);
  return !jsonEqual(
    { p: next.params, d: next.decode, a:next.adjustments, f: next.placementNeedsFit, strength: next.filmStrength, camera: next.cameraExposure },
    { p: target.params, d: target.decode, a:target.adjustments, f: target.placementNeedsFit, strength: target.filmStrength, camera: target.cameraExposure },
  );
}
