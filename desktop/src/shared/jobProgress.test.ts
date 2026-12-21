import{it,expect}from'vitest';
import{advanceProgress}from'./jobProgress';
it('ignores stale jobs, non-finite values and backwards estimates; completion must be explicit',()=>{
  const p={fraction:.4,stage:'develop'};
  for(const e of [{event:'progress',progress_id:'old',fraction:1},{event:'progress',progress_id:'current',fraction:NaN},{event:'progress',progress_id:'current',fraction:.2}])expect(advanceProgress(p,e,'current')).toBe(p);
  expect(advanceProgress(p,{event:'progress',progress_id:'current',fraction:.8,stage:'encode'},'current')).toEqual({fraction:.8,stage:'encode'});
  expect(advanceProgress(p,{event:'progress',progress_id:'current',fraction:1,stage:'done'},'current')).toEqual({fraction:1,stage:'done'});
});
