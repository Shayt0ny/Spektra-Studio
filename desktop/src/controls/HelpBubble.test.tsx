// @vitest-environment jsdom
import React,{act} from 'react';
import {createRoot,type Root} from 'react-dom/client';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {HelpNote} from './HelpBubble';
import {Section} from './controls';
import {helpEnvironment} from '../../tests/help';
let root:Root,div:HTMLDivElement;
const click=async(node:Element)=>act(async()=>{node.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
beforeEach(()=>{vi.stubGlobal('React',React);vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);helpEnvironment();div=document.createElement('div');document.body.append(div);root=createRoot(div);});
afterEach(async()=>{await act(async()=>root.unmount());div.remove();vi.unstubAllGlobals();});
function Nested({verbose}:{verbose:boolean}){return <><input aria-label="Exposure"/><HelpNote>{verbose?'Long conditional explanation about exposure, without moving the input.':'Short explanation'}</HelpNote></>;}
it('collects nested conditional help in the header and portals it without hiding controls or errors',async()=>{
  const render=async(verbose:boolean)=>act(async()=>root.render(<Section id="regression-help" title="Exposure"><Nested verbose={verbose}/><p role="alert">Read failed</p></Section>));
  await render(false);
  expect(div.querySelector('.section-body .help-trigger')).toBeNull();
  expect(div.querySelector('.section-body')?.textContent).toBe('Read failed');
  expect(div.querySelector('input')).not.toBeNull();
  const input=div.querySelector('input');await click(div.querySelector('.section-help-slot button')!);
  expect(document.querySelector('.help-bubble')?.closest('section')).toBeNull();
  expect(document.querySelector('.help-bubble')?.textContent).toContain('Short explanation');
  await render(true);
  expect(div.querySelector('input')).toBe(input);
  expect(document.querySelector('.help-bubble')?.textContent).toContain('Long conditional explanation');
  await act(async()=>{document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
  expect(div.querySelector('.help-trigger')?.getAttribute('aria-expanded')).toBe('false');
  expect(div.querySelector('[role=alert]')?.textContent).toBe('Read failed');
});
it('keeps unsupported reasons accessible without inserting a paragraph into the panel',async()=>{
  await act(async()=>root.render(<Section id="unsupported-help" title="Scan" unsupported="Requires a newer engine"><input disabled/></Section>));
  expect(div.querySelector('.unsupported-note')).toBeNull();
  await click(div.querySelector('.section-help-slot button')!);
  expect(document.querySelector('.help-bubble')?.textContent).toContain('Requires a newer engine');
  expect(div.querySelector('input')?.disabled).toBe(true);
});
