// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseExternalPreset } from './externalPresets';

describe('external preset interchange', () => {
  it('maps namespaces, tone curves and HSL with an explicit approximation report', () => {
    const result = parseExternalPreset('sample.xmp', `<x:xmpmeta xmlns:x="adobe:ns:meta/" xmlns:c="http://ns.adobe.com/camera-raw-settings/1.0/" xmlns:r="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><r:RDF><r:Description c:Exposure2012="+1.2" c:Contrast2012="20" c:HueAdjustmentRed="50" c:Temperature="3200" c:Dehaze="20"><c:ToneCurvePV2012><r:Seq><r:li>0, 0</r:li><r:li>128, 140</r:li><r:li>255, 255</r:li></r:Seq></c:ToneCurvePV2012></r:Description></r:RDF></x:xmpmeta>`);
    expect(result.style.settings.adjustments?.exposure).toBe(1.2);
    expect(result.style.settings.adjustments?.hsl?.red?.hue).toBe(15);
    expect(result.style.settings.adjustments?.curves?.rgb.points[1]).toEqual([128 / 255, 140 / 255]);
    expect(result.unsupported).toContain('Temperature'); expect(result.unsupported).toContain('Dehaze');
    expect(result.approximate).toContain('Exposure2012');
    expect(result.style.settings.params).toBeUndefined();
  });
  it('parses legacy data without evaluating Lua and rejects entities or malformed curves', () => {
    const result = parseExternalPreset('old.lrtemplate', 's = { title = "Legacy", value = { settings = { Contrast2012 = 17, ToneCurvePV2012 = {0, 0, 255, 255}, GrainAmount = 20 } } }');
    expect(result.style.name).toBe('Legacy'); expect(result.style.settings.adjustments?.contrast).toBe(17);
    expect(result.unsupported).toContain('GrainAmount');
    expect(() => parseExternalPreset('bad.xmp', '<!DOCTYPE x [<!ENTITY y SYSTEM "file:///secret">]><x/>')).toThrow();
    expect(() => parseExternalPreset('bad.xmp', '<x>')).toThrow();
    const toned = parseExternalPreset('tone.lrtemplate', 's = { settings = { SplitToningShadowHue = 180, SplitToningShadowSaturation = 35 } }');
    expect(toned.style.settings.adjustments?.colorBalance?.shadows.saturation).toBe(.35);
  });
});
