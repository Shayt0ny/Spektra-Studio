// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSidecar } from '@shared/sidecar';
import { ALL_FEATURES } from '@shared/params';
import { RAW_TONE_DEFAULT } from '@shared/rawTone';
import type { HelloResult } from '@shared/protocol';
const fake=vi.hoisted(()=>({redecode:vi.fn()}));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({
  renderSource: async () => ({ width: 1, height: 1, data: new Uint8Array(4), colorSpace: 'sRGB' }),
  redecode:fake.redecode,
}) }));
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), sidecarSave: async () => '' }),
  baseName: (path: string) => path, dirName: () => '/owned' }));
import { beginGesture, sessionStore, setDecode, undo } from '../state/session';
import { settingsStore } from '../state/settings';
import { setLanguage } from '../i18n';
import { CurveEditor } from './CurveEditor';
import { RightRail } from './RightRail';

let root: Root, div: HTMLDivElement, now: number;
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  now = 100; vi.spyOn(performance, 'now').mockImplementation(() => now);
  fake.redecode.mockReset().mockResolvedValue({width:1,height:1,metadata:{},temporary_preview:false});
  setLanguage('english'); settingsStore.setState({ parametersTab: 'raw', collapsedSections: {} });
  sessionStore.setState({ sidecar: structuredClone(newSidecar()), selection: '/owned/a.ARW', engineSession: 's1',
    hello: { methods: ['render_source'], view_options: ['raw_tone', 'raw_color'] } as HelloResult,
    gate: ALL_FEATURES, frameKind: 'raw', rawEditing: true, rawAuto: { busy: false, mode: null, message: '' },
    batchExporting: false, developing: false, redecoding: false, pair: null, undo: [], redo: [] });
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
});
afterEach(async () => {
  await act(async () => root.unmount()); div.remove(); vi.clearAllTimers(); vi.useRealTimers();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});
function plot(selector: string) {
  const element = div.querySelector(selector)! as SVGSVGElement;
  expect(element).not.toBeNull(); element.setPointerCapture = vi.fn();
  element.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 200 } as DOMRect);
  return element;
}
async function pointer(element: SVGSVGElement, type: string, x: number, y: number) {
  await act(async () => {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    Object.defineProperty(event, 'pointerId', { value: 1 }); element.dispatchEvent(event);
  });
}
it('undoes one long RAW curve drag, including a late off-plot point removal, in one step', async () => {
  await act(async () => root.render(<CurveEditor channel="rgb" stage="raw" />));
  const element = plot('[data-testid=raw-curve-editor]');
  await pointer(element, 'pointerdown', 80, 120);
  now = 800; await pointer(element, 'pointermove', 100, 80);
  now = 1500; await pointer(element, 'pointermove', 120, 60);
  now = 2200; await pointer(element, 'pointerup', 120, -40);
  expect(sessionStore.getState().sidecar.decode.rawTone?.curves.rgb.points).toEqual([[0, 0], [1, 1]]);
  expect(sessionStore.getState().undo).toHaveLength(1);
  await act(async () => undo());
  expect(sessionStore.getState().sidecar.decode.rawTone?.curves.rgb ?? RAW_TONE_DEFAULT.curves.rgb).toEqual(RAW_TONE_DEFAULT.curves.rgb);
});
it('gives a RAW wheel its own undo boundary and keeps it across long held moves', async () => {
  await act(async () => root.render(<RightRail />));
  await act(async () => { beginGesture(); setDecode(decode => ({ ...decode, rawTone: { ...(decode.rawTone ?? RAW_TONE_DEFAULT), exposure: 1 } })); });
  const element = plot('[data-section=rawColorBalance] .section-body svg');
  await pointer(element, 'pointerdown', 120, 100);
  now = 800; await pointer(element, 'pointermove', 100, 75);
  now = 1500; await pointer(element, 'pointermove', 70, 100);
  await pointer(element, 'pointerup', 70, 100);
  expect(sessionStore.getState().sidecar.decode.rawTone?.colorBalance?.master.saturation).toBeGreaterThan(0);
  expect(sessionStore.getState().undo).toHaveLength(2);
  await act(async () => undo());
  expect(sessionStore.getState().sidecar.decode.rawTone?.exposure).toBe(1);
  expect(sessionStore.getState().sidecar.decode.rawTone?.colorBalance).toEqual(RAW_TONE_DEFAULT.colorBalance);
});
it.each(['curve', 'wheel'] as const)('discards late %s pointer updates after another photograph owns the session', async kind => {
  await act(async () => root.render(kind === 'curve' ? <CurveEditor channel="rgb" stage="raw" /> : <RightRail />));
  const element = plot(kind === 'curve' ? '[data-testid=raw-curve-editor]' : '[data-section=rawColorBalance] .section-body svg');
  await pointer(element, 'pointerdown', 80, 100);
  const next = structuredClone(newSidecar());
  await act(async () => sessionStore.setState({ selection: '/owned/b.ARW', engineSession: 's2', sidecar: next, undo: [] }));
  now = 1500; await pointer(element, 'pointermove', 120, 50);
  await pointer(element, 'pointerup', 120, -40);
  expect(sessionStore.getState().sidecar.decode).toEqual(next.decode);
  expect(sessionStore.getState().undo).toHaveLength(0);
});
it('keeps RAW colour controls editable while an older decode response drains', async () => {
  await act(async () => root.render(<RightRail />));
  await act(async () => sessionStore.setState({ redecoding: true }));
  expect((div.querySelector('[data-testid=raw-hsl-hue] input') as HTMLInputElement).disabled).toBe(false);
  expect((div.querySelector('[data-testid=raw-balance-hue] input') as HTMLInputElement).disabled).toBe(false);
});
it.each(['keyup','blur','unmount'] as const)('holds RAW keyboard repeats as one draft and commits once on %s', async finish => {
  await act(async () => sessionStore.setState({hello:{methods:['render_source','redecode'],raw_tone_preview:true,view_options:['raw_tone','raw_color']} as HelloResult}));
  await act(async () => root.render(<RightRail />));
  const field=div.querySelector('[data-testid=raw-exposure] input') as HTMLInputElement;
  const key=finish==='blur'?'ArrowDown':'ArrowUp',repeats=finish==='unmount'?4:3;
  const expected=(key==='ArrowDown'?-.25:.25)*repeats;
  await act(async () => field.focus());
  for(let repeat=0;repeat<repeats;++repeat){
    await act(async()=>{field.dispatchEvent(new KeyboardEvent('keydown',{key,repeat:repeat>0,bubbles:true}));await vi.advanceTimersByTimeAsync(600);});
    expect(fake.redecode).not.toHaveBeenCalled();
    expect(field.disabled).toBe(false);
  }
  expect(sessionStore.getState().sidecar.decode.rawTone?.exposure).toBe(expected);
  expect(sessionStore.getState().undo).toHaveLength(1);
  await act(async()=>{if(finish==='keyup')field.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true}));else if(finish==='blur')field.blur();else root.render(<div/>);});
  await act(async()=>{await vi.advanceTimersByTimeAsync(0);});
  expect(fake.redecode).toHaveBeenCalledExactlyOnceWith('s1',expect.objectContaining({raw_tone:expect.objectContaining({exposure:expected})}),{preview_long_edge:0});
  await act(async()=>{field.dispatchEvent(new KeyboardEvent('keyup',{key,bubbles:true}));await vi.advanceTimersByTimeAsync(900);});
  expect(fake.redecode).toHaveBeenCalledTimes(1);
});
