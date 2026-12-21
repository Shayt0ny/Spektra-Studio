// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionState } from '../state/session';
import type { SettingsStore } from '../state/settings';
import type { Adjustments } from '@shared/adjustments';
import type { HelloResult } from '@shared/protocol';
import { newSidecar } from '@shared/sidecar';
import { setLanguage } from '../i18n';
const calls=vi.hoisted(()=>({begin:vi.fn(),adjust:vi.fn()}));
vi.mock('../state/session',async()=>{
  const {createStore}=await import('zustand/vanilla'),{useStore}=await import('zustand');
  const sessionStore=createStore<SessionState>(()=>({}as SessionState));
  return {sessionStore,useSession:<T,>(select:(s:SessionState)=>T)=>useStore(sessionStore,select),beginGesture:calls.begin,
    setAdjustments:(fn:(a:Adjustments)=>Adjustments)=>{calls.adjust();const s=sessionStore.getState();sessionStore.setState({sidecar:{...s.sidecar,adjustments:fn(s.sidecar.adjustments)}});}};
});
vi.mock('../state/settings',async()=>{
  const {createStore}=await import('zustand/vanilla'),{useStore}=await import('zustand');
  const settingsStore=createStore<SettingsStore>(()=>({}as SettingsStore));
  settingsStore.setState({collapsedSections:{},set:((key:string,value:unknown)=>settingsStore.setState({[key]:value}as Partial<SettingsStore>))as SettingsStore['set']});
  return {settingsStore,useSettings:<T,>(select:(s:SettingsStore)=>T)=>useStore(settingsStore,select)};
});
import { sessionStore } from '../state/session';
import { settingsStore } from '../state/settings';
import { MaterialDetailSection } from './MaterialDetailSection';
let root:Root,div:HTMLDivElement;
const click=async(node:Element)=>{await act(async()=>{node.dispatchEvent(new MouseEvent('click',{bubbles:true}));});};
async function mount(){div=document.createElement('div');document.body.append(div);root=createRoot(div);await act(async()=>root.render(<MaterialDetailSection/>));}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('React',React);setLanguage('english');settingsStore.setState({collapsedSections:{}});
  const sidecar=structuredClone(newSidecar());sidecar.params.filmStock='research_double_x_5222';sidecar.adjustments.enabled=false;sidecar.adjustments.exposure=.3;
  sidecar.adjustments.instantNotes={mini:{allowImage:false,strokes:[]}};
  sessionStore.setState({sidecar,selection:'/owned/photo.RW2',engineSession:'s',batchExporting:false,pair:null,rawEditing:false,
    hello:{view_options:['material_detail']}as HelloResult});
});
afterEach(async()=>{if(root)await act(async()=>root.unmount());div?.remove();vi.unstubAllGlobals();});
describe('research-film detail controls',()=>{
  it('starts collapsed and off, and each optional choice preserves edits with one undo boundary',async()=>{
    await mount();expect(div.querySelector('[data-testid=material-detail-mtf]')).toBeNull();
    expect(div.querySelector('.disclosure')?.getAttribute('aria-expanded')).toBe('false');await click(div.querySelector('.disclosure')!);
    const before=structuredClone(sessionStore.getState().sidecar.adjustments);
    const mtf=div.querySelector('[data-testid=material-detail-mtf]')!;expect(mtf.getAttribute('aria-checked')).toBe('false');
    await click(mtf);expect(calls.begin).toHaveBeenCalledOnce();
    expect(sessionStore.getState().sidecar.adjustments).toEqual({...before,materialDetail:{research_double_x_5222:{mtf:true,resolution:0}}});
    await act(async()=>div.querySelector('[data-testid=material-detail-resolution]')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    await click([...document.querySelectorAll('[role=menuitem]')].find(n=>n.textContent?.includes('1600 px'))!);
    expect(calls.begin).toHaveBeenCalledTimes(2);
    expect(sessionStore.getState().sidecar.adjustments.materialDetail?.research_double_x_5222).toEqual({mtf:true,resolution:1600});
    expect(sessionStore.getState().sidecar.adjustments.enabled).toBe(false);
  });
  it.each(['research_phoenix_200_gen1','research_ilford_ortho_plus_80','research_ilford_delta_3200'])('offers manual detail without inventing an MTF for %s',async(stock)=>{
    sessionStore.getState().sidecar.params.filmStock=stock;await mount();await click(div.querySelector('.disclosure')!);
    expect(div.querySelector('[data-testid=material-detail-mtf]')).toBeNull();
    const {openHelp}=await import('../../tests/help');
    expect((await openHelp(div)).textContent).toContain('No usable manufacturer MTF curve');
    expect(div.querySelector('[data-testid=material-detail-resolution]')).not.toBeNull();
  });
  it.each(['kodak_portra_400','research_instax_mini','research_polaroid_600_legacy','unknown'])('does not add an extra panel for %s',async(stock)=>{
    sessionStore.getState().sidecar.params.filmStock=stock;await mount();expect(div.textContent).toBe('');
  });
  it('keeps another film setting and disables output changes for an older host',async()=>{
    const s=sessionStore.getState();s.sidecar.params.filmStock='research_fujifilm_velvia_50';
    s.sidecar.adjustments.materialDetail={research_double_x_5222:{mtf:true,resolution:3000}};
    sessionStore.setState({hello:{view_options:[]}as unknown as HelloResult});await mount();await click(div.querySelector('.disclosure')!);
    const mtf=div.querySelector('[data-testid=material-detail-mtf]')!;expect(mtf.getAttribute('aria-disabled')).toBe('true');await click(mtf);
    expect(calls.begin).not.toHaveBeenCalled();expect(calls.adjust).not.toHaveBeenCalled();
    expect(sessionStore.getState().sidecar.adjustments.materialDetail).toEqual({research_double_x_5222:{mtf:true,resolution:3000}});
    await act(async()=>sessionStore.setState({hello:{view_options:['material_detail']}as HelloResult}));await click(mtf);
    expect(sessionStore.getState().sidecar.adjustments.materialDetail).toEqual({research_double_x_5222:{mtf:true,resolution:3000},research_fujifilm_velvia_50:{mtf:true,resolution:0}});
  });
});
