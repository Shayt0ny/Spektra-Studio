import { describe, expect, it } from 'vitest';
import { applyClip, clipChanges, CLIPBOARD_GROUPS } from './clipboard';
import { newSidecar } from './sidecar';

describe('settings clipboard', () => {
  it('copies each finish exposure, temperature, tint or curve without the other finish edits',()=>{
    const a=newSidecar(),b=newSidecar();a.adjustments={...a.adjustments,exposure:2,temperature:40,tint:-20,contrast:50,curves:{...a.adjustments.curves,rgb:{points:[[0,0],[.5,.7],[1,1]]}}};
    for(const [group,key] of [['postExposure','exposure'],['postTemperature','temperature'],['postTint','tint'],['postCurve','curves']]as const){
      const result=applyClip({groups:[group],settings:a,sourceName:'source'},b);
      expect(result.adjustments).toEqual({...b.adjustments,[key]:a.adjustments[key]});
    }
  });
  it('copies only the requested RAW exposure or curve, retaining the target white balance and other RAW edits',()=>{
    expect(CLIPBOARD_GROUPS).toContain('rawExposure');
    expect(CLIPBOARD_GROUPS).toContain('rawCurve');
    const source=newSidecar(),target=newSidecar();
    source.decode={...source.decode,whiteBalance:'Custom',temperature:7200,tint:23,rawTone:{exposure:2,contrast:40,highlights:0,shadows:0,whites:0,blacks:0,curves:{...source.adjustments.curves,rgb:{points:[[0,0],[.5,.7],[1,1]]}}}};
    target.decode={...target.decode,whiteBalance:'As Shot',temperature:4300,tint:-7,rawTone:{exposure:-1,contrast:12,highlights:0,shadows:0,whites:0,blacks:0,curves:target.adjustments.curves}};
    const exposed=applyClip({groups:['rawExposure' as typeof CLIPBOARD_GROUPS[number]],settings:source,sourceName:'source'},target);
    expect(exposed.decode.rawTone?.exposure).toBe(2);
    expect(exposed.decode.rawTone?.contrast).toBe(12);
    expect(exposed.decode.temperature).toBe(4300);
    expect(exposed.decode.tint).toBe(-7);
    expect(exposed.decode.whiteBalance).toBe('As Shot');
    const curved=applyClip({groups:['rawCurve' as typeof CLIPBOARD_GROUPS[number]],settings:source,sourceName:'source'},target);
    expect(curved.decode.rawTone?.curves).toEqual(source.decode.rawTone!.curves);
    expect(curved.decode.rawTone?.exposure).toBe(-1);
    expect(curved.params).toEqual(target.params);
  });
  it('copies optional Post-Dev colour settings without photo-specific writing or masks',()=>{
    const a=newSidecar(),b=newSidecar();a.adjustments={...a.adjustments,shadows:30,vibrance:15,castRemoval:{enabled:true,amount:60,red:0,green:0,blue:.1}};
    const clip={groups:['postDevelopment'] as const,settings:a,sourceName:'a'};
    const groups=[...clip.groups];expect(clipChanges({...clip,groups},b)).toBe(true);
    const out=applyClip({...clip,groups},b);expect(out.adjustments).toEqual(a.adjustments);expect(out.params).toEqual(b.params);expect(out.decode).toEqual(b.decode);
  });
  it('keeps film bypass per photograph even when every settings group is copied', () => {
    const source = { ...newSidecar(), noFilm: true }, target = newSidecar();
    const clip = { groups: [...CLIPBOARD_GROUPS], settings: source, sourceName: 'bypass' };
    expect(applyClip(clip, target).noFilm).toBe(false);
    expect(clipChanges(clip, target)).toBe(false);
    expect(applyClip({ ...clip, settings: target }, source).noFilm).toBe(true);
  });
  const src = newSidecar();
  src.params = { ...src.params, filmStock: 'kodak_gold_200', printBrightnessStops: 1, grainActive: false };
  src.geometry = { ...src.geometry, quarterTurns: 1 };
  it('copies the complete scan experiment with Film and Paper', () => {
    const source = structuredClone(src);
    Object.assign(source.params,{filmStock:'kodak_vision3_500t',divereInversion:true,filmInputIlluminant:'D65',divereDensityGamma:2});
    const target = applyClip({groups:['filmAndPaper'],settings:source,sourceName:'synthetic'},newSidecar());
    expect(target.params).toMatchObject({divereInversion:true,filmInputIlluminant:'D65',divereDensityGamma:2});
  });
  it('keeps paper grade with Film and Paper, and optical diffusion with Film Effects', () => {
    const source=structuredClone(src);
    Object.assign(source.params,{paperGrade:4.5,diffusionActive:true,diffusionStrength:.6});
    const paper=applyClip({groups:['filmAndPaper'],settings:source,sourceName:'synthetic'},newSidecar());
    expect(paper.params.paperGrade).toBe(4.5);
    expect(paper.params.diffusionActive).toBe(false);
    const filter=applyClip({groups:['filmEffects'],settings:source,sourceName:'synthetic'},newSidecar());
    expect(filter.params).toMatchObject({diffusionActive:true,diffusionStrength:.6,paperGrade:2});
  });
  it('writes only the ticked groups, never geometry', () => {
    const out = applyClip({ groups: ['filmAndPaper'], settings: src, sourceName: 'a' }, newSidecar());
    expect(out.params.filmStock).toBe('kodak_gold_200');
    expect(out.params.printBrightnessStops).toBe(0);
    expect(out.params.grainActive).toBe(true);
    expect(out.geometry.quarterTurns).toBe(0);
  });
  it('reports a no-op', () => {
    expect(clipChanges({ groups: ['printEffects'], settings: src, sourceName: 'a' }, newSidecar())).toBe(false);
    expect(clipChanges({ groups: ['exposure'], settings: src, sourceName: 'a' }, newSidecar())).toBe(true);
  });
  it('copies Scene Placement intent and leaves a fresh identity until the target is fitted', () => {
    const source = structuredClone(src);
    source.params.sceneLatitude = { ...source.params.sceneLatitude, active: true, highlightPullBack: 4, shadowPullBack: 1,
      highlightKnee: -3, highlightRoom: 7, shadowKnee: -1, shadowRoom: 4 };
    const out = applyClip({ groups: ['scenePlacement'], settings: source, sourceName: 'a' }, newSidecar());
    expect(out.placementNeedsFit).toBe(true);
    expect(out.params.sceneLatitude).toMatchObject({ active: false, highlightPullBack: 4, shadowPullBack: 1,
      highlightRoom: 0, shadowRoom: 0, highlightKnee: 2, shadowKnee: -2 });
    expect(source.params.sceneLatitude.highlightRoom).toBe(7);
  });
});

