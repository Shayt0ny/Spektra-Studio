// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {newSidecar,encodeSidecar,decodeSidecar} from '@shared/sidecar';
import {ALL_FEATURES} from '@shared/params';
import {ADJUSTMENTS_DEFAULT} from '@shared/adjustments';
vi.mock('../host/client',()=>({HostCallError:class extends Error{},host:()=>({})}));
vi.mock('../platform',()=>({platform:()=>({log:vi.fn(),sidecarSave:async()=>''}),baseName:(path:string)=>path,dirName:()=>'/owned'}));
import {sessionStore,undo} from '../state/session';
import {settingsStore} from '../state/settings';
import {setLanguage} from '../i18n';
import {RightRail} from './RightRail';
let root:Root,div:HTMLDivElement;
beforeEach(async()=>{
  vi.useFakeTimers();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);setLanguage('english');
  settingsStore.setState({parametersTab:'postDev',collapsedSections:{}});
  sessionStore.setState({sidecar:structuredClone(newSidecar()),selection:'/owned/a.tif',engineSession:null,pair:null,pairInfo:null,
    rawEditing:false,batchExporting:false,redecoding:false,developing:false,gate:ALL_FEATURES,undo:[],redo:[]});
  div=document.createElement('div');document.body.append(div);root=createRoot(div);
  await act(async()=>root.render(<RightRail/>));
});
afterEach(async()=>{await act(async()=>root.unmount());div.remove();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});
async function enter(id:string,value:string){
  const field=div.querySelector(`[data-testid=${id}] input`) as HTMLInputElement;expect(field).not.toBeNull();
  await act(async()=>field.focus());
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,value);field.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
}
it('places vignette strength and range in Post-Dev, preserves them on save, and resets in one undo step',async()=>{
  expect(div.querySelector('[data-testid=vignette-amount]')).not.toBeNull();
  expect(div.querySelector('[data-testid=vignette-midpoint]')).not.toBeNull();
  expect(sessionStore.getState().sidecar.adjustments.vignette).toEqual({amount:0,midpoint:50});
  await enter('vignette-amount','-60');await enter('vignette-midpoint','35');
  expect(decodeSidecar(encodeSidecar(sessionStore.getState().sidecar)).adjustments.vignette).toEqual({amount:-60,midpoint:35});
  const button=div.querySelector('[data-section=vignette] .section-header button.icon-btn')!;
  await act(async()=>button.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  expect(sessionStore.getState().sidecar.adjustments.vignette).toEqual(ADJUSTMENTS_DEFAULT.vignette);
  await act(async()=>undo());
  expect(sessionStore.getState().sidecar.adjustments.vignette).toEqual({amount:-60,midpoint:35});
  await act(async()=>settingsStore.setState({parametersTab:'preDev'}));
  expect(div.querySelector('[data-testid=vignette-midpoint]')).toBeNull();
});
it.each([['average','Average luminance'],['median','Median luminance']] as const)('names the saved %s metering choice',async(method,label)=>{
  await act(async()=>{settingsStore.setState({parametersTab:'preDev'});sessionStore.setState(s=>({sidecar:{...s.sidecar,params:{...s.sidecar.params,autoExposure:true,autoExposureMethod:method}}}));});
  expect(div.querySelector('[data-testid=metering]')?.textContent).toContain(label);
});
