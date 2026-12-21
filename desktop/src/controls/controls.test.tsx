// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('../state/session', () => ({ beginGesture: vi.fn(),beginParameterInteraction:vi.fn(()=>vi.fn()) }));
import { NumberField, ScrubSlider, signed } from './controls';

let root: Root, div: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
});
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.unstubAllGlobals(); });

async function type(field: HTMLInputElement, value: string) {
  await act(async () => field.focus());
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function enter(field: HTMLInputElement) {
  await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
}

it('keeps a formatted negative slider value without committing unchanged focus', async () => {
  const change = vi.fn();
  await act(async () => root.render(<ScrubSlider label="Exposure" value={-2} range={[-5, 5]} format={signed(1)} onChange={change} />));
  const field = div.querySelector('input')!;
  await act(async () => field.focus());
  await enter(field);
  expect(change).not.toHaveBeenCalled();
  expect(field.value).toBe('−2.0');
});

it.each(['-2.5', '−2,5'])('commits signed slider input %s on Enter and ordinary blur', async (draft) => {
  const change = vi.fn();
  await act(async () => root.render(<ScrubSlider label="Angle" value={0} range={[-5, 5]} format={(v) => signed(1)(v) + '°'} onChange={change} />));
  const field = div.querySelector('input')!;
  await type(field, draft + '°'); await enter(field);
  expect(change).toHaveBeenLastCalledWith(-2.5);
  await type(field, draft + '°'); await act(async () => field.blur());
  expect(change).toHaveBeenCalledTimes(2);
  expect(change).toHaveBeenLastCalledWith(-2.5);
});

it('accepts Unicode minus and decimal comma in unit fields', async () => {
  const commit = vi.fn();
  await act(async () => root.render(<NumberField value={0} decimals={1} onCommit={commit} />));
  const field = div.querySelector('input')!;
  await type(field, '−2,5'); await enter(field);
  expect(commit).toHaveBeenLastCalledWith(-2.5);
});

it('does not submit a unit draft after its control becomes disabled', async () => {
  const commit = vi.fn();
  await act(async () => root.render(<NumberField value={24} decimals={1} onCommit={commit} />));
  const field = div.querySelector('input')!;
  await type(field, '50');
  await act(async () => root.render(<NumberField value={24} decimals={1} onCommit={commit} disabled />));
  await enter(field);
  await act(async () => field.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
  expect(commit).not.toHaveBeenCalled();
});

it('coalesces pointer bursts per animation frame and commits the final value before React rerenders', async () => {
  const change = vi.fn(), commit = vi.fn(), frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++id, fn); return id; });
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key));
  await act(async () => root.render(<ScrubSlider label="Exposure" value={0} range={[0, 100]} onChange={change} onCommit={commit} />));
  const slider = div.querySelector('[role=slider]')! as HTMLDivElement;
  slider.setPointerCapture = vi.fn();
  slider.releasePointerCapture = vi.fn();
  slider.getBoundingClientRect = () => ({ left: 0, width: 100 } as DOMRect);
  const pointer = (type: string, x: number, pointerId = 1) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, button: 0 });
    Object.defineProperty(e, 'pointerId', { value: pointerId }); slider.dispatchEvent(e);
  };
  await act(async () => pointer('pointerdown', 10));
  change.mockClear();
  await act(async () => { for (let x = 11; x <= 80; x++) pointer('pointermove', x); });
  expect(change).not.toHaveBeenCalled();
  expect(frames.size).toBe(1);
  await act(async () => { for (const [key, fn] of [...frames]) { frames.delete(key); fn(16); } });
  expect(change).toHaveBeenCalledExactlyOnceWith(80);
  await act(async () => { pointer('pointermove', 90); pointer('pointerup', 95); });
  expect(change).toHaveBeenLastCalledWith(95);
  expect(commit).toHaveBeenCalledExactlyOnceWith(95);
  expect(frames.size).toBe(0);
  await act(async () => pointer('lostpointercapture', 95));
  expect(commit).toHaveBeenCalledOnce();
});
