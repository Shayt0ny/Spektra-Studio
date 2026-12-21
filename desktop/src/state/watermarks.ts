import {createStore} from 'zustand/vanilla';
import {useStore} from 'zustand';
import {sessionStore,setParams,setAdjustments} from './session';
import {decodeWatermarks,type Watermark} from '@shared/watermarks';
import {maskUi} from './localMasks';
export type WatermarkStage='post'|'scene';
export const watermarkUi=createStore<{stage:WatermarkStage;selected:string|null}>(()=>({stage:'post',selected:null}));
export const useWatermarkUi=<T,>(fn:(s:ReturnType<typeof watermarkUi.getState>)=>T)=>useStore(watermarkUi,fn);
sessionStore.subscribe((next,previous)=>{if(next.selection!==previous.selection)watermarkUi.setState({selected:null});});
export function selectWatermark(id:string|null,stage:WatermarkStage){watermarkUi.setState({selected:id,stage});if(id)maskUi.setState({selected:null,editing:false});}
export function changeWatermarks(fn:(marks:Watermark[])=>Watermark[],stage:WatermarkStage){
  const s=sessionStore.getState();if(!s.selection||!s.gate.upstream||s.batchExporting||(s.pair&&(stage==='scene'||s.pairLayer!=='film')))return;
  if(stage==='scene')setParams(p=>({...p,sceneWatermarks:decodeWatermarks(fn(p.sceneWatermarks??[]))}));
  else setAdjustments(a=>({...a,watermarks:decodeWatermarks(fn(a.watermarks??[]))}));
}
