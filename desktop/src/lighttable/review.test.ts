import { describe, expect, it, vi } from 'vitest';
import { createReviewStore,lighttableStore, reviewKey, reviewEntries } from './review';
import {libraryStore} from './library';
const files = Array.from({ length: 3 }, (_, i) => ({ path: `/owned/${i}.NEF`, name: `${i}.NEF`, size: i + 1, mtime_ms: 1 }));

describe('independent review decisions', () => {
  it('removes excluded catalogue records after persistence and restores the fixed range without source I/O',async()=>{
    const priorLibrary=libraryStore.getState(),priorReview=lighttableStore.getState();
    try{
      libraryStore.setState({ready:true,dirty:false,photos:Object.fromEntries(files.map(file=>[file.path,{file,tags:[]}]))});
      lighttableStore.setState({open:true,ready:true,entries:files,sourceEntries:files,current:files[0]!.path,reference:files[0]!.path,filter:'all'});
      libraryStore.getState().excludeFromView([files[0]!.path]);
      expect(lighttableStore.getState().current).toBe(files[0]!.path);
      // A rejected save is rolled back before the durable state transition.
      libraryStore.getState().restoreToView([files[0]!.path]);libraryStore.setState({dirty:false});
      expect(lighttableStore.getState().entries).toEqual(files);expect(lighttableStore.getState().current).toBe(files[0]!.path);
      libraryStore.getState().excludeFromView([files[0]!.path]);libraryStore.setState({dirty:false});
      expect(lighttableStore.getState().entries).toEqual(files.slice(1));expect(lighttableStore.getState().current).toBe(files[1]!.path);
      expect(lighttableStore.getState().reference).toBeNull();expect(lighttableStore.getState().sourceEntries).toEqual(files);
      libraryStore.getState().restoreToView([files[0]!.path]);libraryStore.setState({dirty:false});
      expect(lighttableStore.getState().entries).toEqual(files);
    }finally{
      libraryStore.setState({dirty:false});await libraryStore.getState().flush();
      libraryStore.setState(priorLibrary);lighttableStore.setState(priorReview);
    }
  });
  it('opens and closes export browsing without storage, migration or mark writes', async () => {
    const load = vi.fn(async () => null), save = vi.fn(async () => {}), prepare = vi.fn(async () => ({})), apply = vi.fn(), flush = vi.fn(async () => true);
    const store = createReviewStore({ load, save }, { prepare, apply, flush });
    await store.getState().start(files, files[0]!.path, true);
    store.getState().mark('reject'); store.getState().undoMark();
    expect(store.getState().marks).toEqual({});
    expect(await store.getState().close()).toBe(true);
    for (const action of [load, save, prepare, apply, flush]) expect(action).not.toHaveBeenCalled();
  });
  it('filters review views without losing the fixed source range or mixing selection with marks', async () => {
    const store = createReviewStore({ load: async () => ({ marks: { [reviewKey(files[0]!)]: 'keep', [reviewKey(files[1]!)]: 'reject' } }), save: async () => {} });
    await store.getState().start(files, files[2]!.path);
    store.getState().setFilter('keep');
    expect(reviewEntries(store.getState())).toEqual([files[0]]);
    expect(store.getState().current).toBe(files[0]!.path);
    store.getState().mark('unmarked');
    expect(store.getState().current).toBeNull();
    expect(store.getState().entries).toEqual(files);
    store.getState().setFilter('all');
    expect(reviewEntries(store.getState())).toEqual(files);
    await store.getState().flush();
  });
  it('persists decisions separately, keeps the review range fixed and undoes only review marks', async () => {
    const save = vi.fn(async () => {}), store = createReviewStore({ load: async () => null, save });
    await store.getState().start(files, files[0]!.path);
    store.getState().setMode('single'); store.getState().mark('keep'); store.getState().mark('reject');
    expect(store.getState().entries).toEqual(files);
    expect(store.getState().current).toBe(files[2]!.path);
    store.getState().undoMark();
    expect(store.getState().marks[reviewKey(files[1]!)]).toBeUndefined();
    expect(store.getState().current).toBe(files[1]!.path);
    store.getState().redoMark(); await store.getState().flush();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ marks: expect.objectContaining({ [reviewKey(files[0]!)]: 'keep', [reviewKey(files[1]!)]: 'reject' }) }));
  });
  it('keeps unsaved decisions recoverable and refuses to close until a failed save succeeds', async () => {
    let fail = true;
    const store = createReviewStore({ load: async () => null, save: async () => { if (fail) throw new Error('disk full'); } });
    await store.getState().start(files, files[0]!.path); store.getState().mark('keep');
    expect(await store.getState().close()).toBe(false);
    expect(store.getState().open).toBe(true); expect(store.getState().error).toContain('disk full');
    fail = false; expect(await store.getState().close()).toBe(true);
    expect(store.getState().open).toBe(false);
  });
  it('defaults to the desk and does not advance a desk or grid selection when marking', async () => {
    const store = createReviewStore({ load: async () => null, save: async () => {} });
    await store.getState().start(files, files[0]!.path); store.getState().mark('keep');
    expect(store.getState().mode).toBe('desk');
    expect(store.getState().current).toBe(files[0]!.path);
    store.getState().setMode('grid'); store.getState().mark('reject');
    expect(store.getState().current).toBe(files[0]!.path);
    expect(reviewKey({ ...files[0]!, size: 999 })).not.toBe(reviewKey(files[0]!));
    await store.getState().flush();
  });
});

it('keeps comparison, pins and undo inside the visible subset', async () => {
  const keep = files.slice(0, 2);
  const store = createReviewStore({ load: async () => ({ marks: Object.fromEntries(keep.map(f => [reviewKey(f), 'keep'])) }), save: async () => {} });
  await store.getState().start(files, files[1]!.path);
  const state = store.getState;
  state().setFilter('keep');
  state().setMode('compare');
  state().pin();
  expect(state().reference).toBe(files[1]!.path);
  expect(state().current).toBe(files[0]!.path);
  state().mark('reject');
  expect(state().current).toBe(files[1]!.path);
  expect(state().mode).toBe('single');
  state().undoMark();
  expect(state().current).toBe(files[0]!.path);
  state().redoMark();
  expect(state().current).toBe(files[1]!.path);
  state().setMode('compare');
  expect(state().mode).toBe('single');
  await state().flush();
});
