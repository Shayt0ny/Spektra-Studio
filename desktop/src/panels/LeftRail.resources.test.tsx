// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useStore } from 'zustand';
import type * as SettingsModule from '../state/settings';
import { newSidecar } from '@shared/sidecar';
import { ALL_FEATURES } from '@shared/params';
import { StockCatalog } from '@shared/stocks';
import stocks from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({}) }));
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), sidecarSave: async () => '', storeRead: async () => null, storeWrite: async () => {} }),
  baseName: (path: string) => path, dirName: () => '/owned' }));
vi.mock('../canvas/output', () => ({ useOutput: () => null }));
vi.mock('../state/settings', async importOriginal => {
  const actual = await importOriginal<typeof SettingsModule>();
  const settingsStore = actual.createSettingsStore(null);
  return { ...actual, settingsStore, useSettings: <T,>(selector: (s: SettingsModule.SettingsStore) => T) => useStore(settingsStore, selector) };
});
import { sessionStore } from '../state/session';
import { settingsStore } from '../state/settings';
import { setLanguage } from '../i18n';
import { LeftRail } from './LeftRail';

let root: Root, div: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('english');
  settingsStore.setState({ resourceTab: 'materials', collapsedSections: {} });
  sessionStore.setState({ sidecar: structuredClone(newSidecar()), catalog: new StockCatalog(stocks.stocks),
    selection: '/owned/generated.tif', engineSession: null, pair: null, pairInfo: null, pairLayer: 'film',
    tool: 'select', batchExporting: false, redecoding: false, developing: false, rawEditing: false,
    gate: ALL_FEATURES, undo: [], redo: [], editSnapshots: [] });
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
  await act(async () => root.render(<LeftRail />));
});
afterEach(async () => {
  await act(async () => root.unmount()); div.remove(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals();
});
const tab = (name: string) => div.querySelector<HTMLButtonElement>(`[data-testid=resource-tab-${name}]`)!;
const page = (name: string) => div.querySelector<HTMLDivElement>(`[data-resource-page=${name}]`)!;
const click = (name: string) => act(async () => tab(name).dispatchEvent(new MouseEvent('click', { bubbles: true })));

it('separates resources, keeps material searches and leaves the photo recipe and history untouched', async () => {
  const before = structuredClone(sessionStore.getState().sidecar);
  const search = div.querySelector<HTMLInputElement>('input[aria-label="Search film"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'portra');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(page('materials').hidden).toBe(false);
  await click('looks');
  expect(page('materials').hidden).toBe(true);
  expect(page('looks').hidden).toBe(false);
  await click('history');
  expect(page('history').hidden).toBe(false);
  await click('materials');
  expect(search.value).toBe('portra');
  expect(sessionStore.getState().sidecar).toEqual(before);
  expect(sessionStore.getState().undo).toHaveLength(0);
});

it('owns resource-navigation keys and reveals crop controls when the canvas tool changes', async () => {
  const bubble = vi.fn(); document.addEventListener('keydown', bubble);
  try {
    await act(async () => {
      tab('materials').focus();
      tab('materials').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    expect(document.activeElement).toBe(tab('looks'));
    expect(bubble).not.toHaveBeenCalled();
    await click('history');
    const geometry = structuredClone(sessionStore.getState().sidecar.geometry);
    await act(async () => sessionStore.setState({ tool: 'crop' }));
    expect(page('materials').hidden).toBe(false);
    expect(tab('materials').getAttribute('aria-selected')).toBe('true');
    expect(sessionStore.getState().sidecar.geometry).toEqual(geometry);
  } finally { document.removeEventListener('keydown', bubble); }
});
