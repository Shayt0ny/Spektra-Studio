/// <reference types="node" />
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { decodeSidecar, encodeSidecar, newSidecar } from '@shared/sidecar';
import { newPair } from '@shared/pair';
import { captureStyle } from '@shared/styles';
import type * as Session from './session';
import type { FileEntry } from '../platform';

const fake = vi.hoisted(() => ({
  files: [] as FileEntry[], documents: new Map<string, unknown>(), recipes: new Map<string, unknown>(),
  load: vi.fn(), save: vi.fn(), writeStore: vi.fn(), pairDelete: vi.fn(), close: vi.fn(async () => {}), thumbnail: vi.fn(),
}));
vi.mock('../platform', () => ({
  baseName: (path: string) => path.split(/[\\/]/).pop()!, dirName: (path: string) => path.replace(/[\\/][^\\/]*$/, ''),
  platform: () => ({ kind: 'browser', log: vi.fn(), setTitle: async () => {},
    storeRead: async (folder: string, key: string) => fake.documents.get(`${folder}/${key}`) ?? null,
    storeWrite: fake.writeStore,
    sidecarLoad: fake.load,
    sidecarSave: fake.save, pairDelete: fake.pairDelete,
    listImages: async () => fake.files, pairList: async () => [],
    expandPaths: async (paths: string[]) => fake.files.filter(file => paths.includes(file.path)),
  }),
}));
vi.mock('../host/client', () => ({ HostCallError: class extends Error {}, host: () => ({ close: fake.close, thumbnail: fake.thumbnail }) }));

let session: typeof Session, directory: string;
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');
beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks(); vi.useFakeTimers();
  fake.documents.clear(); fake.recipes.clear();
  directory = mkdtempSync(join(tmpdir(), 'spektra-removal-'));
  fake.files = ['one.ARW', 'two.ARW', 'pair.spektrapair'].map(name => {
    const path = join(directory, name); writeFileSync(path, `owned fixture: ${name}`);
    const info = statSync(path); return { path, name, size: info.size, mtime_ms: info.mtimeMs };
  });
  const recipe = structuredClone(newSidecar()); recipe.params.filmEdge.seeded = true;
  for (const file of fake.files) fake.recipes.set(file.path, encodeSidecar(recipe));
  fake.load.mockImplementation(async (path: string) => fake.recipes.get(path) ?? null);
  fake.writeStore.mockImplementation(async (folder: string, key: string, value: unknown) => { fake.documents.set(`${folder}/${key}`, structuredClone(value)); });
  fake.save.mockImplementation(async (path: string, value: unknown) => { fake.recipes.set(path, structuredClone(value)); return ''; });
  session = await import('./session');
  session.sessionStore.setState({ frames: fake.files, selection: null, picked: [], hostState: { phase: 'starting' }, batchExporting: false });
});

describe('new-photo defaults at the session boundary', () => {
  it('persists the first default and keeps that recipe after the global default changes', async () => {
    const { styleLibrary } = await import('./styleLibrary');
    const style = structuredClone(newSidecar()); style.params.filmStock = 'kodak_gold_200'; style.adjustments.contrast = 17;
    styleLibrary.setState({ ready: true, newPhotoDefault: captureStyle(style, 'Gold') });
    const file = fake.files[0]!; fake.recipes.delete(file.path);
    await session.select(file.path); await session.flushSave();
    expect(session.sessionStore.getState().sidecar.params.filmStock).toBe('kodak_gold_200');
    styleLibrary.setState({ newPhotoDefault: captureStyle(newSidecar(), 'Portra') });
    await session.select(file.path);
    expect(session.sessionStore.getState().sidecar.params.filmStock).toBe('kodak_gold_200');
    expect(session.sessionStore.getState().sidecar.adjustments.contrast).toBe(17);
  });

  it('keeps edits and refuses to apply a default when an existing recipe cannot be read', async () => {
    const { styleLibrary } = await import('./styleLibrary');
    const style = structuredClone(newSidecar()); style.params.filmStock = 'kodak_gold_200';
    styleLibrary.setState({ ready: true, newPhotoDefault: captureStyle(style, 'Gold') });
    const original = session.sessionStore.getState().sidecar;
    fake.load.mockRejectedValueOnce(new Error('recipe read failed'));
    await session.select(fake.files[0]!.path);
    expect(session.sessionStore.getState().sidecar).toBe(original);
    expect(session.sessionStore.getState().lastError).toContain('recipe read failed');
    expect(fake.save).not.toHaveBeenCalled();
  });

  it('does not issue thumbnail or rendering requests before the launch choice', async () => {
    session.sessionStore.setState({ hostState: { phase: 'choosing', preferred: 'on' } });
    await session.select(fake.files[0]!.path);
    expect(fake.thumbnail).not.toHaveBeenCalled();
    expect(session.sessionStore.getState().engineSession).toBeNull();
  });
});
afterEach(() => { session.importPreviews.dispose(); vi.clearAllTimers(); vi.useRealTimers(); rmSync(directory, { recursive: true }); });

describe('app-only photo removal', () => {
  it('removes a multi-selection from the view, preserving source bytes, pair document and recipes', async () => {
    const before = fake.files.map(file => hash(file.path)), recipes = structuredClone(fake.recipes);
    session.sessionStore.setState({ selection: fake.files[0]!.path, picked: fake.files.map(file => file.path), engineSession: 'old-session' });
    await session.removePhotosFromView(fake.files.map(file => file.path));
    expect(session.sessionStore.getState()).toMatchObject({ frames: [], picked: [], selection: null, engineSession: null });
    expect(fake.files.map(file => hash(file.path))).toEqual(before);
    expect(fake.recipes).toEqual(recipes);
    expect(fake.pairDelete).not.toHaveBeenCalled();
    const { libraryStore } = await import('../lighttable/library');
    expect(fake.files.every(file => libraryStore.getState().photos[file.path]?.excludedFromView)).toBe(true);
    expect(fake.close).toHaveBeenCalledWith('old-session');
  });

  it('keeps exclusions on folder reopen, while explicit photo import restores visibility and edits', async () => {
    const file = fake.files[0]!, before = hash(file.path);
    await session.removePhotosFromView([file.path]);
    await session.openFolder(directory);
    expect(session.sessionStore.getState().frames.map(frame => frame.path)).not.toContain(file.path);
    await session.openPaths([file.path]);
    expect(session.sessionStore.getState().frames.map(frame => frame.path)).toEqual([file.path]);
    expect(session.sessionStore.getState().sidecar.params.filmEdge.seeded).toBe(true);
    expect(hash(file.path)).toBe(before);
    expect(fake.pairDelete).not.toHaveBeenCalled();
  });

  it('selects the nearest remaining photo and leaves unrelated picks alone', async () => {
    const [one, two] = fake.files;
    session.sessionStore.setState({ selection: one!.path, picked: [one!.path, two!.path] });
    await session.removePhotosFromView([one!.path]);
    expect(session.sessionStore.getState().selection).toBe(two!.path);
    expect(session.sessionStore.getState().picked).toEqual([two!.path]);
  });

  it('cannot remove a photo during export', async () => {
    session.sessionStore.setState({ batchExporting: true });
    await session.removePhotosFromView([fake.files[0]!.path]);
    expect(session.sessionStore.getState().frames).toEqual(fake.files);
    expect(fake.documents.size).toBe(0);
  });

  it('does not let a late recipe read reopen a photo removed while opening', async () => {
    const [one, two] = fake.files;
    let complete!: (recipe: unknown) => void;
    fake.load.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
    session.sessionStore.setState({ selection: two!.path });
    const opening = session.select(one!.path);
    for (let i = 0; i < 10 && !complete; i++) await Promise.resolve();
    expect(complete).toBeTypeOf('function');
    await session.removePhotosFromView([one!.path]);
    complete(fake.recipes.get(one!.path)); await opening;
    expect(session.sessionStore.getState().selection).toBe(two!.path);
    expect(session.sessionStore.getState().frames).not.toContain(one);
  });

  it('keeps the current photo and unsaved edits when a recipe write fails', async () => {
    const file = fake.files[0]!;
    session.sessionStore.setState({ selection: file.path });
    session.setParams(params => ({ ...params, exposureCompensationEV: 1.25 }));
    fake.save.mockRejectedValueOnce(new Error('disk full'));
    await session.removePhotosFromView([file.path]);
    expect(session.sessionStore.getState().frames).toContain(file);
    expect(session.sessionStore.getState().selection).toBe(file.path);
    expect(session.sessionStore.getState().sidecar.params.exposureCompensationEV).toBe(1.25);
    expect(session.sessionStore.getState().lastError).toContain('disk full');
  });

  it('saves an edit made while the catalogue removal is being written', async () => {
    const file = fake.files[0]!;
    session.sessionStore.setState({ selection: file.path, sidecar: decodeSidecar(fake.recipes.get(file.path)) });
    let complete!: () => void;
    fake.writeStore.mockImplementationOnce(() => new Promise<void>(resolve => { complete = resolve; }));
    const removing = session.removePhotosFromView([file.path]);
    for (let i = 0; i < 40 && !complete; i++) await Promise.resolve();
    expect(complete).toBeTypeOf('function');
    session.setParams(params => ({ ...params, exposureCompensationEV: 1.25 }));
    complete(); await removing;
    expect(decodeSidecar(fake.recipes.get(file.path)).params.exposureCompensationEV).toBe(1.25);
    expect(session.sessionStore.getState().frames).not.toContain(file);
  });

  it('keeps the pair document when removing it through the pair panel', async () => {
    const file = fake.files[2]!, before = hash(file.path);
    session.sessionStore.setState({ selection: file.path, pair: newPair(directory) });
    await session.removePair();
    expect(session.sessionStore.getState().frames).not.toContain(file);
    expect(hash(file.path)).toBe(before);
    expect(fake.pairDelete).not.toHaveBeenCalled();
  });
});
