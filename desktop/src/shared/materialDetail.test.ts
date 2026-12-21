import { describe, expect, it } from 'vitest';
import { decodeSidecar, encodeSidecar, newSidecar } from './sidecar';
import { decodeMaterialDetail, hasMaterialMtf, MATERIAL_DETAIL_STOCKS, supportsMaterialDetail } from './materialDetail';

describe('per-stock material detail presentation',()=>{
  it('preserves old photographs with no automatic detail limit',()=>{
    const before=structuredClone(newSidecar());
    expect(decodeSidecar(encodeSidecar(before)).adjustments.materialDetail).toBeUndefined();
  });
  it('roundtrips independent research-film settings without enabling the Post-Dev grade',()=>{
    const sc=structuredClone(newSidecar());sc.adjustments.enabled=false;
    sc.adjustments.materialDetail={research_double_x_5222:{mtf:true,resolution:3000},research_phoenix_200_gen1:{mtf:false,resolution:1200}};
    const result=decodeSidecar(encodeSidecar(sc));
    expect(result.adjustments.materialDetail).toEqual(sc.adjustments.materialDetail);
    expect(result.adjustments.enabled).toBe(false);
  });
  it('only exposes manufacturer response for the two studies with their own curves',()=>{
    expect(MATERIAL_DETAIL_STOCKS.filter(hasMaterialMtf)).toEqual(['research_double_x_5222','research_fujifilm_velvia_50']);
    expect(supportsMaterialDetail('kodak_portra_400')).toBe(false);
    expect(supportsMaterialDetail('research_instax_mini')).toBe(false);
    for(const id of MATERIAL_DETAIL_STOCKS){
      expect(decodeMaterialDetail({[id]:{resolution:1600,mtf:true}})).toEqual({[id]:{resolution:1600,mtf:hasMaterialMtf(id)}});
    }
  });
  it('rejects invalid limits, strips unknown stocks/fields and does not mutate imported input',()=>{
    const id='research_double_x_5222';
    for(const invalid of [1,255,8193,1200.5,NaN,Infinity,'800'])expect(decodeMaterialDetail({[id]:{resolution:invalid}})).toEqual({});
    expect(decodeMaterialDetail({[id]:{mtf:1}})).toEqual({});
    const raw={[id]:{resolution:8192,mtf:true,extra:1},kodak_portra_400:{resolution:800,mtf:true}};
    const before=structuredClone(raw);
    expect(decodeMaterialDetail(raw)).toEqual({[id]:{resolution:8192,mtf:true}});expect(raw).toEqual(before);
  });
});
