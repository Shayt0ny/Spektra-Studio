import { describe, expect, it } from 'vitest';
import { createLibraryStore } from './library';
import { facetCounts, filterPhotos } from './filters';

const file = { path: 'D:/generated/chart.png', name: 'chart.png', size: 64, mtime_ms: 1 };
describe('persistent selection flags', () => {
  it('keeps flags independent of ratings, file refresh and photo edit memory', async () => {
    let saved: unknown = null;
    const storage = { load: async () => saved, save: async (value: unknown) => { saved = value; } };
    const store = createLibraryStore(storage); await store.getState().init([file]);
    store.getState().updatePhoto(file.path, { decision: 'reject', rating: 4, tags: ['test'] });
    store.getState().register([{ ...file, size: 128 }]); await store.getState().flush();
    const next = createLibraryStore(storage); await next.getState().init();
    expect(next.getState().photos[file.path]).toMatchObject({ decision: 'reject', rating: 4, tags: ['test'] });
    expect(filterPhotos(Object.values(next.getState().photos), { decision: 'reject' }, '')).toHaveLength(1);
    next.getState().updatePhoto(file.path, { decision: 'unmarked' }); await next.getState().flush();
    expect(facetCounts(Object.values(next.getState().photos), {}, '').decision).toEqual({ unmarked: 1 });
  });
  it('loads old records as unmarked and rejects invalid persisted flags', async () => {
    const store = createLibraryStore({ load: async () => ({ photos: { [file.path]: { file, tags: [], decision: 'delete' } } }), save: async () => {} });
    await store.getState().init();
    expect(filterPhotos(Object.values(store.getState().photos), { decision: 'unmarked' }, '')).toHaveLength(1);
    expect(store.getState().photos[file.path]?.decision).not.toBe('delete');
  });
});
