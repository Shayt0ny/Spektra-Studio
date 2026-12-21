/** Optional output detail for added research films; no material arrays change. */
export const MATERIAL_DETAIL_STOCKS = [
  'research_double_x_5222',
  'research_phoenix_200_gen1',
  'research_ilford_ortho_plus_80',
  'research_fujifilm_velvia_50',
  'research_ilford_delta_3200',
] as const;
export type MaterialDetailStock = typeof MATERIAL_DETAIL_STOCKS[number];
export interface MaterialDetailOptions { resolution: number; mtf: boolean }
export type MaterialDetail = Partial<Record<MaterialDetailStock,MaterialDetailOptions>>;
export const MATERIAL_DETAIL_DEFAULT: MaterialDetailOptions = {resolution:0,mtf:false};
export function supportsMaterialDetail(stock: string): stock is MaterialDetailStock {
  return MATERIAL_DETAIL_STOCKS.some(id=>id===stock);
}
export function hasMaterialMtf(stock: string): boolean {
  return stock==='research_double_x_5222'||stock==='research_fujifilm_velvia_50';
}
export function decodeMaterialDetail(raw: unknown): MaterialDetail {
  const result:MaterialDetail={};if(!raw||typeof raw!=='object'||Array.isArray(raw))return result;
  for(const stock of MATERIAL_DETAIL_STOCKS){
    const row=(raw as Record<string,unknown>)[stock];if(!row||typeof row!=='object'||Array.isArray(row))continue;
    const value={...MATERIAL_DETAIL_DEFAULT,...row}as MaterialDetailOptions;
    if(typeof value.mtf!=='boolean'||!Number.isInteger(value.resolution)||value.resolution!==0&&(value.resolution<256||value.resolution>8192))continue;
    result[stock]={resolution:value.resolution,mtf:hasMaterialMtf(stock)&&value.mtf};
  }return result;
}
