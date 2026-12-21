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
  const {createStore}=await import('zustand/vanilla');
  const {useStore}=await import('zustand');
  const sessionStore=createStore<SessionState>(()=>({}as SessionState));
  return {sessionStore,useSession:<T,>(selector:(s:SessionState)=>T)=>useStore(sessionStore,selector),beginGesture:calls.begin,
    setAdjustments:(fn:(a:Adjustments)=>Adjustments)=>{calls.adjust();const s=sessionStore.getState();sessionStore.setState({sidecar:{...s.sidecar,adjustments:fn(s.sidecar.adjustments)}});}};
});
vi.mock('../state/settings',()=>{
  const settings={collapsedSections:{},set:vi.fn()}as unknown as SettingsStore;
  return {settingsStore:{getState:()=>settings},useSettings:<T,>(selector:(s:SettingsStore)=>T)=>selector(settings)};
});
import { sessionStore } from '../state/session';
import { InstantPaperSection } from './InstantPaperSection';
let root:Root,div:HTMLDivElement;
const click=async(node:Element)=>{await act(async()=>{node.dispatchEvent(new MouseEvent('click',{bubbles:true}));});};
async function mount(){div=document.createElement('div');document.body.append(div);root=createRoot(div);await act(async()=>root.render(<InstantPaperSection/>));}
beforeEach(()=>{
  vi.clearAllMocks();vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);vi.stubGlobal('React',React);setLanguage('english');
  const sidecar=structuredClone(newSidecar());sidecar.params.filmStock='research_instax_mini';sidecar.adjustments.enabled=false;
  sidecar.adjustments.exposure=.4;sidecar.adjustments.instantNotes={mini:{allowImage:false,strokes:[{color:'black',tip:'fine',width:1,points:[[8,75,1]]}]}};
  sidecar.adjustments.instantFraming={mini:{x:.4,y:.6,zoom:2,turns:1,flipH:true}};
  sessionStore.setState({sidecar,selection:'/owned/photo.RW2',engineSession:'s',batchExporting:false,pair:null,rawEditing:false,
    hello:{view_options:['instant_paper','instant_framing','instant_output']}as HelloResult});
});
afterEach(async()=>{if(root)await act(async()=>root.unmount());div?.remove();vi.unstubAllGlobals();});
describe('instant output controls',()=>{
  it('keeps default output and makes each setting an explicit undo boundary without erasing photo edits',async()=>{
    await mount();const before=structuredClone(sessionStore.getState().sidecar.adjustments);
    expect(div.querySelector('[data-testid=instant-border]')?.getAttribute('aria-checked')).toBe('true');
    expect(div.querySelector('[data-testid=instant-resolution]')?.textContent).toContain('Source detail');
    expect(div.querySelector('[data-testid=instant-mtf]')).toBeNull();
    await click(div.querySelector('[data-testid=instant-border]')!);
    expect(calls.begin).toHaveBeenCalledTimes(1);expect(calls.adjust).toHaveBeenCalledTimes(1);
    expect(sessionStore.getState().sidecar.adjustments).toEqual({...before,instantOutput:{mini:{border:false,resolution:0,mtf:false}}});
    const trigger=div.querySelector('[data-testid=instant-resolution]')!;
    await act(async()=>trigger.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    const option=[...document.querySelectorAll('[role=menuitem]')].find(n=>n.textContent?.includes('800 px'))!;expect(option).toBeTruthy();
    await click(option);
    expect(calls.begin).toHaveBeenCalledTimes(2);expect(sessionStore.getState().sidecar.adjustments.instantOutput?.mini).toEqual({border:false,resolution:800,mtf:false});
    expect(sessionStore.getState().sidecar.adjustments.enabled).toBe(false);
  });
  it('offers the optional historical response only for T-600 and keeps formats independent',async()=>{
    const s=sessionStore.getState();s.sidecar.params.filmStock='research_polaroid_600_legacy';
    s.sidecar.adjustments.instantOutput={mini:{border:false,resolution:600,mtf:false}};
    await mount();await click(div.querySelector('[data-testid=instant-mtf]')!);
    expect(sessionStore.getState().sidecar.adjustments.instantOutput).toEqual({mini:{border:false,resolution:600,mtf:false},polaroid600:{border:true,resolution:0,mtf:true}});
    expect(calls.begin).toHaveBeenCalledOnce();
  });
  it('does not submit unsupported output fields to an older host',async()=>{
    sessionStore.setState({hello:{view_options:['instant_paper','instant_framing']}as HelloResult});await mount();
    const border=div.querySelector('[data-testid=instant-border]')!;expect(border.getAttribute('aria-disabled')).toBe('true');
    await click(border);expect(calls.adjust).not.toHaveBeenCalled();expect(calls.begin).not.toHaveBeenCalled();
    expect(sessionStore.getState().sidecar.adjustments.instantOutput).toBeUndefined();
  });
});
