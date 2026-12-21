// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => ({ invoke: vi.fn(), flush: vi.fn(), set: vi.fn(), mode: 'on', batch: false, conflict: false }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: fake.invoke }));
vi.mock('../host/transport', () => ({ inTauri: () => true }));
vi.mock('../state/settings', () => ({ useSettings: (fn: (s: unknown) => unknown) => fn({ gpuAcceleration: fake.mode }), settingsStore: { getState: () => ({ set: fake.set }) } }));
vi.mock('../state/session', () => ({ flushEditsBeforeClose: fake.flush, sessionStore: { getState: () => ({ externalEditConflict: fake.conflict, batchExporting: fake.batch }) }, useSession: (fn: (s: unknown) => unknown) => fn({ batchExporting: fake.batch, hostState: { phase: 'ready' }, hello: { acceleration: { mode: fake.mode, processing_device: 'cpu', reason: 'No compatible device' }, capabilities: { backend: { gpu: 'CPU renderer' } } } }) }));
vi.mock('../i18n', () => ({ tz: (s: string) => s }));
vi.mock('../controls/controls', () => ({ PillMenu: (p: { disabled: boolean; onChange: (v: string) => void; options: { value: string; label: string }[] }) => <select disabled={p.disabled} onChange={e => p.onChange(e.target.value)}>{p.options.map(o => <option value={o.value} key={o.value}>{o.label}</option>)}</select> }));
import { GpuAccelerationSettings } from './GpuAccelerationSettings';
let root: Root, div: HTMLDivElement;
beforeEach(() => { vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.clearAllMocks(); fake.mode = 'on'; fake.batch = false; fake.conflict = false; fake.flush.mockResolvedValue(true); fake.invoke.mockResolvedValue(undefined); div = document.createElement('div'); document.body.append(div); root = createRoot(div); });
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.unstubAllGlobals(); });
const change = async () => act(async () => { const select = div.querySelector('select')!; select.value = 'off'; select.dispatchEvent(new Event('change', { bubbles: true })); });
it('offers two renderers and saves edits before switching the one native worker', async () => {
  await act(async () => root.render(<GpuAccelerationSettings />));
  expect([...div.querySelectorAll('option')].map(o => o.textContent)).toEqual(['GPU', 'CPU']);
  expect(div.textContent).toContain('Current renderer: CPU');
  const {openHelp}=await import('../../tests/help');
  expect((await openHelp(div,2)).textContent).toContain('No compatible device');
  await act(async()=>div.querySelectorAll('.help-trigger')[2]!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
  expect((await openHelp(div,1)).textContent).toContain('Previews and exports use the selected renderer');
  await change(); expect(fake.flush).toHaveBeenCalledOnce(); expect(fake.invoke).toHaveBeenCalledWith('gpu_acceleration_set', { mode: 'off' }); expect(fake.set).toHaveBeenCalledWith('gpuAcceleration', 'off');
  expect(fake.flush.mock.invocationCallOrder[0]).toBeLessThan(fake.invoke.mock.invocationCallOrder[0]!);
});
it('retains the preference when native storage rejects it and blocks unresolved edit conflicts', async () => {
  fake.invoke.mockRejectedValue(new Error('Cannot save preference'));
  await act(async () => root.render(<GpuAccelerationSettings />)); await change();
  expect(fake.set).not.toHaveBeenCalled(); expect(div.textContent).toContain('Cannot save preference');
  fake.conflict = true; fake.invoke.mockClear(); await change(); expect(fake.invoke).not.toHaveBeenCalled();
});
it('prevents a renderer switch during batch export', async () => {
  fake.batch = true; await act(async () => root.render(<GpuAccelerationSettings />));
  expect(div.querySelector('select')!.disabled).toBe(true); await change(); expect(fake.invoke).not.toHaveBeenCalled();
});
it('keeps the running renderer when pending edits could not be saved', async () => {
  fake.flush.mockResolvedValue(false);
  await act(async () => root.render(<GpuAccelerationSettings />)); await change();
  expect(fake.invoke).not.toHaveBeenCalled(); expect(fake.set).not.toHaveBeenCalled();
  expect(div.textContent).toContain('Could not save photo edits');
});
it('does not switch if an export begins while edits are being saved', async () => {
  fake.flush.mockImplementation(async () => { fake.batch = true; return true; });
  await act(async () => root.render(<GpuAccelerationSettings />)); await change();
  expect(fake.invoke).not.toHaveBeenCalled(); expect(fake.set).not.toHaveBeenCalled();
});
it('describes GPU colour differences and the precise CPU pipeline', async () => {
  await act(async () => root.render(<GpuAccelerationSettings />));
  const {openHelp}=await import('../../tests/help');
  const bubble=await openHelp(div);
  expect(bubble.textContent).toContain('slight colour differences'); expect(bubble.textContent).toContain('original film, print and scan pipeline at double precision');
  expect(div.textContent).not.toContain('CPU final'); expect(div.textContent).not.toContain('65³');
});
