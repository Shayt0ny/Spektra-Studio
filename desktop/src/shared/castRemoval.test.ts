import { describe,it,expect } from 'vitest';
import { castFromNeutral,castGains,correctCastLinear,decodeCastRemoval,CAST_REMOVAL_DEFAULT,neutralPatch } from './castRemoval';
import { ADJUSTMENTS_DEFAULT,applyLayer2,PROPHOTO_MID_GREY } from './adjustments';
describe('optional residual cast correction',()=>{
  it('is identity when off or at zero strength, including pure saturated green',()=>{
    for(const castRemoval of [undefined,CAST_REMOVAL_DEFAULT,{enabled:false,amount:100,red:.3,green:-.3,blue:0},{enabled:true,amount:0,red:.3,green:-.3,blue:0}]) {
      const pixels=new Float32Array([0,1,0,1,0,0,0,1,.4,.4,.4,1]),before=pixels.slice();
      applyLayer2(pixels,3,1,{...ADJUSTMENTS_DEFAULT,castRemoval},PROPHOTO_MID_GREY);expect(pixels).toEqual(before);
    }
  });
  it('neutralizes a known cast without changing linear luminance and does not guess from green',()=>{
    const sample=[.3,.25,.15],gains=castGains(castFromNeutral(sample)),corrected=correctCastLinear(sample,gains,false);
    expect(corrected[0]).toBeCloseTo(corrected[1]!,6);expect(corrected[1]).toBeCloseTo(corrected[2]!,6);
    const a=correctCastLinear([.3,.25,.15],gains,true),y=(c:number[])=>.28804*c[0]!+.711874*c[1]!+.000086*c[2]!;
    expect(y(a)).toBeCloseTo(y([.3,.25,.15]),12);expect(()=>castFromNeutral([0,1,0])).toThrow();
  });
  it('rejects clipped samples and malformed densities and supports 16-bit patches',()=>{
    const data=new Uint8Array(Uint16Array.from([32768,30000,26000,65535]).buffer);
    expect(neutralPatch({width:1,height:1,data,format:'rgba16',colorSpace:'sRGB'},.5,.5)[0]).toBeCloseTo(.21405,4);
    expect(()=>neutralPatch({width:1,height:1,data:new Uint8Array([255,40,90,255]),colorSpace:'sRGB'},0,0)).toThrow();
    expect(decodeCastRemoval({red:Infinity,blue:9,amount:-10})).toMatchObject({enabled:false,red:0,blue:.3,amount:0});
  });
});
