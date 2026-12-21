import {expect,it} from 'vitest';
import {captureInformation} from './captureInfo';
it('formats cached EXIF and source dimensions without duplicated camera maker',()=>{
  const info=captureInformation({make:'SONY',model:'SONY ILCE-7RM5',lens:'24-70mm F2.8',iso:100,shutter_s:1/125,aperture:2.8,focal_mm:50,datetime_original:'2026:11:09 12:34:56'},{width:6656,height:9984})!;
  expect(info.summary).toBe('ISO 100 · 1/125 s · f/2.8 · 50 mm');
  expect(info.rows.find(row=>row.key==='camera')?.value).toBe('SONY ILCE-7RM5');
  expect(info.rows.find(row=>row.key==='dimensions')?.value).toBe('6656 × 9984');
});
it('omits unavailable or malformed values instead of guessing capture settings',()=>{
  expect(captureInformation({iso:0,shutter_s:NaN,aperture:-1,focal_mm:Infinity},null)).toBeNull();
  const sizeOnly=captureInformation(undefined,{width:1200,height:800})!;
  expect(sizeOnly.summary).toBe('1200 × 800');expect(sizeOnly.rows).toEqual([{key:'dimensions',value:'1200 × 800'}]);
  expect(captureInformation({model:'Z7 II',make:'Nikon',shutter_s:2.5},null)?.rows).toContainEqual({key:'shutter',value:'2.5 s'});
});
