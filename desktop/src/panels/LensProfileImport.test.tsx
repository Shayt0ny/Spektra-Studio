// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newSidecar } from '@shared/sidecar';
import { parseLcp } from '@shared/lensProfile';
import type { HelloResult } from '@shared/protocol';
const fake = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn(async () => {}) }));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({}) }));
vi.mock('../platform', () => ({ platform: () => ({ storeRead: fake.read, storeWrite: fake.write, log: vi.fn() }),
  baseName: (p: string) => p, dirName: (p: string) => p }));
import { sessionStore } from '../state/session';
import { setLanguage } from '../i18n';
import { LensCorrectionControls } from './LensProfileImport';
const xml = '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:c="http://ns.adobe.com/photoshop/1.0/camera-profile"><rdf:Description><c:CameraProfiles><rdf:Seq><rdf:li c:Lens="Fixture 40mm" c:FocalLength="40"><c:PerspectiveModel c:RadialDistortParam1="0.01" /></rdf:li></rdf:Seq></c:CameraProfiles></rdf:Description></rdf:RDF>';
let root: Root, div: HTMLDivElement;
const stored = () => parseLcp('fixture.lcp', xml);
beforeEach(async () => {
  vi.useFakeTimers(); vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.stubGlobal('React', React);
  setLanguage('english'); fake.read.mockResolvedValue(stored());
  const sidecar = structuredClone(newSidecar());
  sidecar.decode = { ...sidecar.decode, lensCorrection: true, lensProfile: stored().calibration };
  sessionStore.setState({ selection: '/owned/a.NEF', engineSession: null, frameKind: 'raw', sidecar,
    hello: { methods: ['redecode'] } as HelloResult, pair: null, batchExporting: false, redecoding: false,
    decodeError: null, metadata: undefined });
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
  await act(async () => root.render(<LensCorrectionControls />));
});
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('switches between automatic matching and the saved LCP without changing film or grade', async () => {
  const before = sessionStore.getState().sidecar;
  const select = div.querySelector('select')!;
  expect(select.value).toBe('custom');
  await act(async () => { select.value = 'automatic'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(sessionStore.getState().sidecar.decode).toMatchObject({ lensCorrection: true });
  expect(sessionStore.getState().sidecar.decode).not.toHaveProperty('lensProfile');
  await act(async () => { select.value = 'custom'; select.dispatchEvent(new Event('change', { bubbles: true })); });
  expect(sessionStore.getState().sidecar.decode.lensProfile).toEqual(stored().calibration);
  expect(sessionStore.getState().sidecar.params).toBe(before.params);
  expect(sessionStore.getState().sidecar.adjustments).toBe(before.adjustments);
});

it('removes only the library copy and retains the photograph calibration', async () => {
  const decode = sessionStore.getState().sidecar.decode;
  await act(async () => div.querySelector('[data-testid=remove-lens-profile]')!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(fake.write).toHaveBeenCalledWith('LensProfiles', 'imported', null);
  expect(sessionStore.getState().sidecar.decode).toBe(decode);
  expect(div.querySelector('select')!.textContent).toContain('fixture.lcp');
});

it('allows an unmatched active request to be switched off after a failure', async () => {
  await act(async () => sessionStore.setState({ decodeError: 'no profile', metadata: { lens_correction: {
    available: false, applied: false, reason: 'not matched', distortion: false, tca: false, vignetting: false, scale: 1 } } }));
  const toggle = div.querySelector('[data-testid=lens-correction]')!;
  expect(toggle.getAttribute('aria-disabled')).not.toBe('true');
  await act(async () => toggle.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  expect(sessionStore.getState().sidecar.decode.lensCorrection).toBe(false);
});
