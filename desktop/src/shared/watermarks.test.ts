import {expect,it} from 'vitest';
import {decodeWatermarks,watermarkActive} from './watermarks';
import {decodeFilmParams,wire,featureGate} from './params';
import {decodeAdjustments} from './adjustments';
import {applyClip} from './clipboard';
import {newSidecar} from './sidecar';
const mark={id:'logo',name:'Logo',asset:{width:1,height:1,rgba:'/wAAgA=='},enabled:true,x:.8,y:.9,size:.2,angle:30,opacity:.6,color:''};
it('retains the same embedded asset in saved, native and copied recipes',()=>{
  const a=newSidecar();a.params=decodeFilmParams({...a.params,sceneWatermarks:[mark]});a.adjustments=decodeAdjustments({watermarks:[mark]});
  const restored=JSON.parse(JSON.stringify(a));
  const target=applyClip({groups:['watermarks'],settings:restored,sourceName:'source'},newSidecar());
  expect(target.params.sceneWatermarks).toEqual([mark]);expect(target.adjustments.watermarks).toEqual([mark]);
  const field=wire(target.params,featureGate([],false,true,[],true,true)).find(f=>f.name==='scene_watermarks');
  expect(JSON.parse(field!.value as string)).toEqual([mark]);
});
it('refuses corrupt, oversized or ambiguous assets instead of dropping an export mark',()=>{
  for(const bad of [{...mark,asset:{...mark.asset,rgba:'!!!!AAAA'}},{...mark,x:NaN},{...mark,asset:{...mark.asset,width:1025}},{...mark,opacity:2}])expect(()=>decodeWatermarks([bad])).toThrow();
  expect(()=>decodeWatermarks([mark,mark])).toThrow();
  expect(watermarkActive([mark])).toBe(true);expect(watermarkActive([{...mark,opacity:0}])).toBe(false);
});
