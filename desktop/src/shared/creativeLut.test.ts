import { describe, expect, it } from 'vitest';
import { applyCreativeLut, creativeLutActive, decodeCreativeLut, parseCube } from './creativeLut';
import { ADJUSTMENTS_DEFAULT, applyLayer2, decodeAdjustments, PROPHOTO_MID_GREY } from './adjustments';
import { filePixels } from '../export/pixels';
import { GEOMETRY_DEFAULT } from './geometry';

const identity = 'TITLE "Identity"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1';
describe('portable creative LUTs', () => {
  it('reads red-fastest 3D rows and interpolates independently of row storage', () => {
    const lut = parseCube(identity.replaceAll('1 0 0', '0 0 1').replaceAll('0 0 1\n1 0 1', '1 0 0\n1 0 1'));
    expect(lut.size).toBe(2);
    expect(applyCreativeLut([1,0,0],lut,'srgb')).toEqual([0,0,1]);
  });
  it('honors separate 1D channel/domain values and amount', () => {
    const lut=parseCube('LUT_1D_SIZE 2\nDOMAIN_MIN -1 0 0\nDOMAIN_MAX 1 2 1\n0 1 0\n1 0 0');
    expect(applyCreativeLut([0,1,.7],lut,'srgb')).toEqual([.5,.5,0]);
    expect(applyCreativeLut([0,1,.7],{...lut,amount:50},'srgb')).toEqual([.25,.75,.35]);
  });
  it('keeps neutral, wide-gamut and headroom pixels unchanged for identity and zero amount', () => {
    const lut=parseCube(identity);
    for(const pixel of [[.2,.3,.4],[1,0,0],[1.2,-.1,.3]] as [number,number,number][]) {
      expect(applyCreativeLut(pixel,lut,'prophoto')).toEqual(pixel);
      expect(applyCreativeLut(pixel,{...lut,amount:0},'prophoto')).toEqual(pixel);
    }
    expect(creativeLutActive(lut)).toBe(false);
  });
  it('transforms sRGB LUT output into the ProPhoto working encoding', () => {
    const lut=parseCube('LUT_1D_SIZE 2\n0 0 1\n0 0 1');
    const out=applyCreativeLut([.5,.5,.5],lut,'prophoto');
    expect(out[0]).toBeCloseTo(.1405813**(1/1.8),7);
    expect(out[1]).toBeCloseTo(.0281641**(1/1.8),7);
    expect(out[2]).toBeCloseTo(.8654443**(1/1.8),7);
  });
  it('survives adjustment serialization and applies once after detail, local masks and cast', () => {
    const lut=parseCube('LUT_1D_SIZE 2\n.25 .5 .75\n.25 .5 .75');
    const adjustments=decodeAdjustments(JSON.parse(JSON.stringify({...ADJUSTMENTS_DEFAULT,creativeLut:lut,contrast:35,texture:20,castRemoval:{enabled:true,amount:20,red:.1,green:0,blue:0}})));
    const data=new Float32Array([.2,.2,.2,1,.3,.3,.3,1]);
    applyLayer2(data,2,1,adjustments,PROPHOTO_MID_GREY);
    const expected=applyCreativeLut([.2,.2,.2],lut,'prophoto');
    for(let channel=0;channel<3;channel++){expect(data[channel]).toBeCloseTo(expected[channel]!,6);expect(data[4+channel]).toBeCloseTo(expected[channel]!,6);}
  });
  it('refuses malformed, unbounded, combined and nonfinite tables without partial import', () => {
    for(const text of ['LUT_3D_SIZE 65',identity+'\n0 0 0',identity.replace('1 1 1','NaN 1 1'),identity.replace('LUT_3D_SIZE 2','LUT_1D_SIZE 2\nLUT_3D_SIZE 2'),identity+'\nDOMAIN_MAX 0 1 1',identity+'\nUNKNOWN 7'])expect(()=>parseCube(text)).toThrow();
    expect(()=>decodeCreativeLut({...parseCube(identity),table:[0,0,0]})).toThrow();
    expect(()=>decodeCreativeLut({...parseCube(identity),inputSpace:'log'})).toThrow();
    expect(()=>parseCube('LUT_1D_SIZE 2\n0x1 0 0\n1 1 1')).toThrow();
    expect(parseCube(identity.replace('"Identity"','"Identity #1" # comment')).name).toBe('Identity #1');
  });
  it('the legacy worker grades the source before crop and turn', () => {
    const lut=parseCube('LUT_1D_SIZE 2\n0 0 1\n0 0 1'),a={...ADJUSTMENTS_DEFAULT,creativeLut:lut};
    const src=Uint16Array.from([1000,2000,3000,65535,4000,5000,6000,65535]);
    const actual=filePixels(src,{width:2,height:1},{...GEOMETRY_DEFAULT,quarterTurns:1},a,{width:1,height:2},PROPHOTO_MID_GREY);
    const expected=applyCreativeLut([0,0,0],lut,'prophoto').map(v=>Math.round(v*65535));
    for(let i=0;i<actual.length;i+=4)for(let c=0;c<3;c++)expect(Math.abs(actual[i+c]!-expected[c]!)).toBeLessThanOrEqual(1);
    expect(src[0]).toBe(1000);
  });
});
