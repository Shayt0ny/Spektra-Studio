// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import stockData from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import {StockCatalog} from '@shared/stocks';
import {newSidecar} from '@shared/sidecar';
import {newPair,newHole} from '@shared/pair';
import {ALL_FEATURES} from '@shared/params';
vi.mock('../host/client',()=>({HostCallError:class extends Error{},host:()=>({})}));
vi.mock('../platform',()=>({platform:()=>({log:vi.fn(),sidecarSave:async()=>'',storeRead:async()=>null,storeWrite:async()=>{}}),baseName:(path:string)=>path,dirName:()=>'/owned'}));
vi.mock('../canvas/output',()=>({useOutput:()=>null}));
import {sessionStore,undo} from '../state/session';
import {settingsStore} from '../state/settings';
import {setLanguage} from '../i18n';
import {LeftRail} from './LeftRail';
let root:Root,div:HTMLDivElement;
beforeEach(async()=>{
  vi.useFakeTimers();vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);setLanguage('english');
  settingsStore.setState({collapsedSections:{}});
  sessionStore.setState({sidecar:structuredClone(newSidecar()),catalog:new StockCatalog(stockData.stocks),selection:'/owned/a.tif',engineSession:null,pair:null,pairInfo:null,pairLayer:'film',
    rawEditing:false,batchExporting:false,redecoding:false,developing:false,gate:ALL_FEATURES,undo:[],redo:[]});
  div=document.createElement('div');document.body.append(div);root=createRoot(div);
  await act(async()=>root.render(<LeftRail/>));
});
afterEach(async()=>{await act(async()=>root.unmount());div.remove();vi.clearAllTimers();vi.useRealTimers();vi.unstubAllGlobals();});
const field=(id:string)=>div.querySelector(`[data-testid=${id}] input`) as HTMLInputElement;
async function enter(id:string,value:string){
  const el=field(id);expect(el).not.toBeNull();await act(async()=>el.focus());
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value);el.dispatchEvent(new Event('input',{bubbles:true}));});
  await act(async()=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
}
it('edits paper development in Enlarger, preserves unrelated settings and resets in one undo step',async()=>{
  expect(field('paper-contrast')).not.toBeNull();expect(field('developer-exhaustion')).not.toBeNull();
  const before=structuredClone(sessionStore.getState().sidecar);
  await enter('paper-contrast','1.30');await enter('developer-exhaustion','0.40');
  expect(sessionStore.getState().sidecar.params).toMatchObject({printContrast:1.3,developerExhaustion:.4,paperGrade:2});
  expect(sessionStore.getState().sidecar.decode).toEqual(before.decode);
  expect(sessionStore.getState().sidecar.adjustments).toEqual(before.adjustments);
  const reset=div.querySelector('[data-section=enlarger] .section-header button.icon-btn')!;
  await act(async()=>reset.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  expect(sessionStore.getState().sidecar.params).toMatchObject({printContrast:1,developerExhaustion:0});
  await act(async()=>undo());
  expect(sessionStore.getState().sidecar.params).toMatchObject({printContrast:1.3,developerExhaustion:.4});
});
it('disables incompatible stages and per-hole edits while retaining shared saved settings and per-hole trims',async()=>{
  await enter('paper-contrast','1.30');
  await act(async()=>sessionStore.setState({gate:{...ALL_FEATURES,paperDevelopment:false}}));
  expect(field('paper-contrast').disabled).toBe(true);
  const {openHelp}=await import('../../tests/help');
  await openHelp(div.querySelector('[data-section=enlarger]')!);
  expect(document.querySelector('[data-testid=paper-development-help]')?.textContent).toContain('not supported by this engine version');
  await act(async()=>sessionStore.setState({gate:ALL_FEATURES}));
  for(const patch of [{printEffects:false},{scanFilm:true},{digitalIntermediate:true},{divereInversion:true},{printStock:'future_unknown_paper'}]){
    await act(async()=>sessionStore.setState(s=>({sidecar:{...s.sidecar,params:{...beforeParams(),...patch,printContrast:1.3}}})));
    expect(field('paper-contrast').disabled,JSON.stringify(patch)).toBe(true);
  }
  await act(async()=>sessionStore.setState(s=>({sidecar:{...s.sidecar,params:{...beforeParams(),printContrast:1.3},noFilm:true}})));
  expect(field('paper-contrast').disabled).toBe(true);
  const pair={...newPair('/owned'),left:newHole('/owned/a.tif'),right:newHole('/owned/b.tif')};
  pair.left.print={brightnessStops:1,yFilterShift:.2,mFilterShift:-.1,preflashExposure:.01};
  await act(async()=>sessionStore.setState(s=>({sidecar:{...s.sidecar,noFilm:false},pair,pairLayer:'left'})));
  expect(field('paper-contrast').disabled).toBe(true);
  expect(document.querySelector('.help-bubble')?.textContent).toContain('shared by both frames');
  await act(async()=>sessionStore.setState({pairLayer:'film'}));
  expect(field('paper-contrast').disabled).toBe(false);
  await enter('developer-exhaustion','.25');
  expect(sessionStore.getState().sidecar.params).toMatchObject({printContrast:1.3,developerExhaustion:.25});
  expect(sessionStore.getState().pair).toEqual(pair);
});
function beforeParams(){return structuredClone(newSidecar().params);}
