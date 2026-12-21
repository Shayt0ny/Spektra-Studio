export interface JobProgress {fraction:number;stage:string}
/** Late events from another job or worker never advance the current bar. */
export function advanceProgress(previous:JobProgress,event:Record<string,unknown>,id:string):JobProgress{
  if(event.event!=='progress'||event.progress_id!==id||typeof event.fraction!=='number'||!Number.isFinite(event.fraction)||event.fraction<0||event.fraction>1||event.fraction<previous.fraction)return previous;
  return {fraction:event.fraction,stage:typeof event.stage==='string'?event.stage:'work'};
}
