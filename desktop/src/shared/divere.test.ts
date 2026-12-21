import { describe, expect, it } from 'vitest';
import { ALL_FEATURES, FILM_PARAMS_DEFAULT, decodeFilmParams, divereActive, effectiveEDR, featureGate, fullDelta } from './params';

const settings = () => ({ ...structuredClone(FILM_PARAMS_DEFAULT), filmStock: 'kodak_vision3_500t', divereInversion: true, filmInputIlluminant: 'D65' as const });
describe('5219 scan experiment', () => {
  it('persists opt-in, illuminant and gamma with old sidecars defaulting off', () => {
    const p = { ...settings(), divereDensityGamma: 2.1 };
    expect(decodeFilmParams(JSON.parse(JSON.stringify(p)))).toMatchObject(p);
    expect(decodeFilmParams({ filmStock: p.filmStock }).divereInversion).toBe(false);
    expect(decodeFilmParams({ filmInputIlluminant: 'unknown', divereDensityGamma: NaN })).toMatchObject({ filmInputIlluminant: 'balanced', divereDensityGamma: 1/.6 });
  });
  it('requires explicit host capability and does not send unknown fields to old hosts', () => {
    expect(featureGate([]).divere5219).toBe(false);
    expect(fullDelta(settings(), featureGate([]))).not.toHaveProperty('divere_inversion');
    expect(fullDelta(settings(), featureGate([], false, false, ['divere_5219']))).toMatchObject({divere_inversion:true,film_input_illuminant:'D65'});
  });
  it('does not leak source-light reconstruction to other films, DI, direct scan or film edges', () => {
    for (const change of [{filmStock:'kodak_portra_400'},{scanFilm:true},{digitalIntermediate:true},{filmEdge:{...settings().filmEdge,active:true}},{dateBack:{...settings().dateBack,active:true}}]) {
      const p = { ...settings(), ...change };
      expect(divereActive(p)).toBe(false);
      expect(fullDelta(p, ALL_FEATURES)).toMatchObject({divere_inversion:false,film_input_illuminant:'balanced'});
    }
  });
  it('keeps print EDR out of a neutral scan and restores it when the experiment is off', () => {
    expect(effectiveEDR({...settings(),extendedDynamicRange:true})).toBe(false);
    expect(effectiveEDR({...settings(),divereInversion:false,extendedDynamicRange:true})).toBe(true);
  });
});
