import {watermarkUi} from './watermarks';
import {createStore} from 'zustand/vanilla';
import {useStore} from 'zustand';
import {sessionStore,setParams,setAdjustments,beginGesture,setTool} from './session';
import {newLocalMask,decodeLocalMasks,MAX_MASKS,type LocalMask,type MaskKind} from '@shared/localMasks';
export type MaskStage='post'|'scene';
export interface MaskUi{stage:MaskStage;selected:string|null;editing:boolean;overlay:boolean;erase:boolean;brushRadius:number|null}
export const maskUi=createStore<MaskUi>(()=>({stage:'post',selected:null,editing:false,overlay:true,erase:false,brushRadius:null}));
sessionStore.subscribe((next,previous)=>{if(next.selection!==previous.selection){maskUi.setState({selected:null,editing:false,erase:false,brushRadius:null});if(next.maskPreviewId)sessionStore.setState({maskPreviewId:null});}});
export const useMaskUi=<T,>(fn:(s:MaskUi)=>T)=>useStore(maskUi,fn);
export function canEditMasks(stage:MaskStage=maskUi.getState().stage){const s=sessionStore.getState();return !!s.selection&&!!s.engineSession&&!!s.badge&&(stage==='scene'?s.gate.upstream===true:s.hello?.view_options?.includes('local_masks')===true)&&!s.batchExporting&&!s.redecoding&&(stage==='scene'||!s.developing)&&!s.pair;}
export function changeMasks(fn:(m:LocalMask[])=>LocalMask[],stage:MaskStage=maskUi.getState().stage){if(!canEditMasks(stage))return;try{if(stage==='scene'){setParams(p=>({...p,sceneMasks:decodeLocalMasks(fn(p.sceneMasks??[]))}));return;}setAdjustments(a=>({...a,localMasks:decodeLocalMasks(fn(a.localMasks??[]))}));}catch(error){sessionStore.setState({status:String(error)});}}
export function changeMask(id:string,fn:(m:LocalMask)=>LocalMask,stage:MaskStage=maskUi.getState().stage){changeMasks(masks=>masks.map(m=>m.id===id?fn(m):m),stage);}
export function addMask(kind:MaskKind,stage:MaskStage=maskUi.getState().stage){if(!canEditMasks(stage))return;maskUi.setState({stage});watermarkUi.setState({selected:null});const sidecar=sessionStore.getState().sidecar;const current=(stage==='scene'?sidecar.params.sceneMasks:sidecar.adjustments.localMasks)??[];if(current.length>=MAX_MASKS)return;
  const id=crypto.randomUUID(),m=newLocalMask(kind,id);beginGesture();changeMasks(masks=>[...masks,m]);
  setTool('select');sessionStore.setState({showingOriginal:false,comparing:false,maskPreviewId:null});maskUi.setState({selected:id,editing:true,overlay:true,erase:false,brushRadius:null});
}
