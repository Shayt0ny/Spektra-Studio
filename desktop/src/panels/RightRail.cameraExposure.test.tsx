// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSidecar } from '@shared/sidecar';
import { ALL_FEATURES } from '@shared/params';
import type { HelloResult } from '@shared/protocol';
const fake = vi.hoisted(() => ({ reference: vi.fn() }));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({ cameraExposureReference: fake.reference,
  setParams: async () => ({}), render: async () => ({ width: 6, height: 4, data: new Uint8Array(96), colorSpace: 'sRGB', ms: 1 }),
}) }));
vi.mock('../platform', () => ({ platform: () => ({ log: vi.fn(), sidecarSave: async () => '' }), baseName: (path: string) => path, dirName: () => '/owned' }));
import { sessionStore } from '../state/session';
import { settingsStore } from '../state/settings';
import { setLanguage } from '../i18n';
import { RightRail } from './RightRail';
let root: Root, div: HTMLDivElement;
beforeEach(async () => {
  vi.useFakeTimers(); vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); fake.reference.mockReset();
  setLanguage('english'); settingsStore.setState({ parametersTab: 'preDev', collapsedSections: {} });
  const sidecar = structuredClone(newSidecar()); sidecar.params.exposureCompensationEV = .4;
  sessionStore.setState({ sidecar, selection: '/owned/generated.NEF', engineSession: 'camera-ui', frameKind: 'raw',
    nativeSize: { width: 6, height: 4 }, hello: { methods: ['camera_exposure_reference'] } as HelloResult,
    gate: ALL_FEATURES, batchExporting: false, developing: false, redecoding: false, pair: null, undo: [], redo: [],
    cameraExposureReference: { busy: false, key: null, message: '', result: null } });
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
  await act(async () => root.render(<RightRail />));
});
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });
const button = () => div.querySelector<HTMLButtonElement>('[data-testid=match-camera-brightness]')!;
it('exposes a separate reference action, shows pending state and keeps Film Exposure as compensation', async () => {
  let resolve!: (value: unknown) => void;
  fake.reference.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  expect(button().disabled).toBe(false);
  await act(async () => button().dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(button().disabled).toBe(true); expect(button().textContent).toContain('Measuring');
  await act(async () => { resolve({ available: true, ev: 1.25, source: 'embedded-jpeg', source_key: 'ui-owned-source' }); });
  expect(sessionStore.getState().sidecar.params).toMatchObject({ autoExposure: false, exposureBaselineEV: 1.25, exposureCompensationEV: .4 });
  expect(div.querySelector<HTMLInputElement>('[data-testid=film-exposure] input')!.value).toBe('+0.4');
  expect(div.querySelector('[data-testid=camera-brightness-status]')!.textContent).toContain('+1.25 EV');
});
it('shows the actual missing-preview reason and makes no photo edit', async () => {
  fake.reference.mockResolvedValue({ available: false, source: 'none', source_key: 'ui-no-preview', reason: 'No embedded JPEG' });
  const before = structuredClone(sessionStore.getState().sidecar);
  await act(async () => button().dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(div.querySelector('[data-testid=camera-brightness-status]')!.textContent).toBe('No embedded JPEG');
  expect(sessionStore.getState().sidecar).toEqual(before); expect(sessionStore.getState().undo).toHaveLength(0);
});
