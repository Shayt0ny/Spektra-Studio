// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 shayt0ny
// Review decisions deliberately never enter a photo recipe or editor history.
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { platform, type FileEntry } from '../platform';
import { reviewKey, photoDecision, type Decision } from './identity';
import { libraryStore } from './library';
export { reviewKey } from './identity';
export type { Decision } from './identity';
export type ReviewMode = 'desk' | 'grid' | 'single' | 'compare' | 'roll' | 'library';
type Marks = Record<string, Exclude<Decision, 'unmarked'>>;
interface Change { key: string; path: string; before: Decision; after: Decision }
interface ReviewStorage { load(): Promise<unknown>; save(value: { version: number; marks: Marks }): Promise<void> }
interface DecisionRepository {
  prepare(entries: FileEntry[], legacy: Marks): Promise<Marks>;
  cached?(entries: FileEntry[]): Marks;
  apply(key: string, decision: Decision): void;
  flush(): Promise<boolean>;
}
export interface ReviewState {
  open: boolean; ready: boolean; closing: boolean; readOnly: boolean; entries: FileEntry[]; sourceEntries:FileEntry[]; current: string | null; reference: string | null;
  mode: ReviewMode; filter: Decision | 'all'; marks: Marks; dirty: boolean; saving: boolean; error: string; undo: Change[]; redo: Change[];
  start(entries: readonly FileEntry[], current: string | null, readOnly?: boolean): Promise<void>;
  choose(path: string): void; navigate(delta: number): void; pin(): void; setMode(mode: ReviewMode): void;
  setFilter(filter: Decision | 'all'): void;
  reviewRange(entries: readonly FileEntry[]): void;
  mark(decision: Decision): void; undoMark(): void; redoMark(): void; flush(): Promise<boolean>; close(): Promise<boolean>;
}
export function reviewEntries(state: Pick<ReviewState, 'entries' | 'marks' | 'filter'>) {
  return state.filter === 'all' ? state.entries : state.entries.filter(file => (state.marks[reviewKey(file)] ?? 'unmarked') === state.filter);
}
/** Buttons, shortcuts and prefetch must skip the same pinned photo. */
export function reviewNeighbor(entries: readonly FileEntry[], index: number, delta: number, pin: string | null) {
  if (index < 0 || !delta) return undefined;
  let target = index + delta;
  if (entries[target]?.path === pin) target += Math.sign(delta);
  return entries[target];
}

/** All navigation, including pins and history, uses the same filtered range. */
function reviewSelection(s: Pick<ReviewState, 'entries' | 'marks' | 'filter' | 'mode' | 'current' | 'reference'>) {
  const files = reviewEntries(s);
  const index = Math.max(0, files.findIndex(f => f.path === s.current));
  const current = files[index]?.path ?? null;
  const reference = s.reference && files.some(f => f.path === s.reference) ? s.reference : null;
  if (s.mode !== 'compare') return { mode: s.mode, current, reference };
  if (files.length < 2) return { mode: 'single' as const, current, reference: null };
  const adjacent = files[index > 0 ? index - 1 : 1]!.path;
  return { mode: s.mode, current, reference: !reference || reference === current ? adjacent : reference };
}
export function createReviewStore(storage: ReviewStorage, decisions?: DecisionRepository) {
  let loaded = false, load: Promise<void> | null = null, saving: Promise<boolean> | null = null, revision = 0;
  const store = createStore<ReviewState>((set, get) => {
    const apply = (key: string, decision: Decision) => {
      const marks = { ...get().marks };
      if (decision === 'unmarked') delete marks[key]; else marks[key] = decision;
      revision++; set({ marks, dirty: true });
      decisions?.apply(key, decision);
    };
    const schedule = () => { queueMicrotask(() => { if (!saving) void get().flush(); }); };
    return {
      open: false, ready: false, closing: false, readOnly: false, entries: [], sourceEntries:[], current: null, reference: null, mode: 'desk', filter: 'all',
      marks: {}, dirty: false, saving: false, error: '', undo: [], redo: [],
      async start(entries, current, readOnly = false) {
        if (get().open || !entries.length) return;
        const photos = entries.map((f) => ({ ...f }));
        set({ open: true, closing: false, readOnly, entries: photos,sourceEntries:photos, current: photos.some((f) => f.path === current) ? current : photos[0]!.path,
          reference: null, mode: 'desk', filter: 'all', undo: [], redo: [], error: '' });
        if (readOnly) {
          const marks = decisions?.cached?.(photos) ?? get().marks;
          set({ ready: true, marks }); return;
        }
        if (loaded) {
          try { set({ marks: decisions ? await decisions.prepare(photos, get().marks) : get().marks, ready: true }); }
          catch (e) { set({ ready: false, error: String(e) }); }
          return;
        }
        load ??= (async () => {
          try {
            const value = await storage.load(), marks: Marks = {};
            if (value && typeof value === 'object' && 'marks' in value && value.marks && typeof value.marks === 'object') {
              for (const [key, mark] of Object.entries(value.marks)) if (mark === 'keep' || mark === 'reject') marks[key] = mark;
            }
            loaded = true; set({ marks: decisions ? await decisions.prepare(photos, marks) : marks, ready: true });
          } catch (e) { set({ ready: false, error: String(e) }); }
          finally { load = null; }
        })();
        await load;
      },
      choose(path) {
        const s = get();
        if (s.closing || path === s.current || !reviewEntries(s).some(f => f.path === path)) return;
        set({ current: path, ...(s.mode === 'compare' && path === s.reference ? { reference: s.current } : {}) });
      },
      reviewRange(entries) {
        if (get().closing || !entries.length) return;
        const files = [...new Map(entries.map((f) => [f.path, { ...f }])).values()];
        set({ entries: files,sourceEntries:files, current: files.some((f) => f.path === get().current) ? get().current : files[0]!.path, reference: null, mode: 'desk', filter: 'all' });
      },
      navigate(delta) {
        const s = get(), entries = reviewEntries(s), index = entries.findIndex((f) => f.path === s.current);
        const next = reviewNeighbor(entries, index, delta, s.mode === 'compare' ? s.reference : null);
        if (next && !s.closing && next.path !== s.current) set({ current: next.path });
      },
      setFilter(filter) {
        if (!get().closing) set({ filter, ...reviewSelection({ ...get(), filter }) });
      },
      pin() {
        const s = get(), files = reviewEntries(s);
        if (s.closing || !s.current || files.length < 2) return;
        const index = files.findIndex(f => f.path === s.current);
        const next = files[index + 1] ?? files[index - 1];
        set({ reference: s.current, current: s.mode === 'compare' && next ? next.path : s.current });
      },
      setMode(mode) {
        if (!get().closing) set(reviewSelection({ ...get(), mode }));
      },
      mark(decision) {
        const s = get(), file = s.entries.find((f) => f.path === s.current);
        if (!s.open || !s.ready || s.closing || s.readOnly || !file) return;
        const key = reviewKey(file), before = s.marks[key] ?? 'unmarked';
        if (decision !== before) {
          apply(key, decision); set({ undo: [...s.undo.slice(-199), { key, path: file.path, before, after: decision }], redo: [], error: '' }); schedule();
        }
        if (s.filter !== 'all' && decision !== s.filter) set(reviewSelection(get()));
        else if (s.mode !== 'grid' && s.mode !== 'desk' && s.mode !== 'library') get().navigate(1);
      },
      undoMark() {
        const s = get(), change = s.undo.at(-1); if (!change || s.closing || s.readOnly) return;
        apply(change.key, change.before); set({ undo: s.undo.slice(0, -1), redo: [...s.redo, change], ...reviewSelection({ ...get(), current: change.path }) }); schedule();
      },
      redoMark() {
        const s = get(), change = s.redo.at(-1); if (!change || s.closing || s.readOnly) return;
        apply(change.key, change.after); set({ undo: [...s.undo, change], redo: s.redo.slice(0, -1), ...reviewSelection({ ...get(), current: change.path }) }); schedule();
      },
      async flush() {
        if (get().readOnly) return true;
        if (saving) { const result = await saving; if (!result) return false; return get().dirty ? get().flush() : true; }
        if (!get().dirty) return decisions ? decisions.flush() : true;
        const savedRevision = revision, marks = { ...get().marks };
        set({ saving: true });
        saving = (async () => {
          try { await storage.save({ version: 1, marks }); if (decisions && !await decisions.flush()) throw new Error('Selection flags could not be saved'); set({ dirty: revision !== savedRevision, error: '' }); return true; }
          catch (e) { set({ error: String(e), dirty: true }); return false; }
        })();
        const ok = await saving; saving = null; set({ saving: false });
        return ok && get().dirty ? get().flush() : ok;
      },
      async close() {
        if (get().closing) return false;
        set({ closing: true });
        if (!await get().flush()) { set({ closing: false }); return false; }
        set({ open: false, closing: false, readOnly: false, entries: [],sourceEntries:[], current: null, reference: null }); return true;
      },
    };
  });
  return store;
}
export const lighttableStore = createReviewStore({ load: () => platform().storeRead('Lighttable', 'review.json'), save: (value) => platform().storeWrite('Lighttable', 'review.json', value) }, {
  cached(entries) {
    const marks: Marks = {};
    for (const file of entries) {
      const decision = photoDecision(libraryStore.getState().photos[file.path]?.decision);
      if (decision !== 'unmarked') marks[reviewKey(file)] = decision;
    }
    return marks;
  },
  async prepare(entries, legacy) {
    await libraryStore.getState().init(entries);
    if (!libraryStore.getState().ready) throw new Error(libraryStore.getState().error || 'Photo catalogue is unavailable');
    const marks = { ...legacy };
    for (const file of entries) {
      const key = reviewKey(file), photo = libraryStore.getState().photos[file.path];
      // Existing review decisions migrate once. An explicit unmark in the
      // catalogue always wins over a leftover legacy keep/reject record.
      if (photo?.decision === undefined && legacy[key]) libraryStore.getState().updatePhoto(file.path, { decision: legacy[key] });
      const decision = photoDecision(libraryStore.getState().photos[file.path]?.decision);
      if (decision === 'unmarked') delete marks[key]; else marks[key] = decision;
    }
    return marks;
  },
  apply(key, decision) {
    const path: unknown = JSON.parse(key)[0];
    if (typeof path === 'string') libraryStore.getState().updatePhoto(path, { decision });
  },
  flush: () => libraryStore.getState().flush(),
});
libraryStore.subscribe((state, previous) => {
  if (!state.ready || state.photos === previous.photos&&!(previous.dirty&&!state.dirty)) return;
  const s = lighttableStore.getState(); if (!s.open) return;
  const range=s.sourceEntries.length?s.sourceEntries:s.entries;
  // Wait for a catalogue write before shrinking the independent review range.
  // A rejected write can then roll back without losing the current/reference.
  const entries=state.dirty?s.entries:range.filter(file=>state.photos[file.path]?.excludedFromView!==true);
  let marks = s.marks;
  for (const file of range) {
    const key = reviewKey(file), decision = photoDecision(state.photos[file.path]?.decision);
    if (decision === (marks[key] ?? 'unmarked')) continue;
    if (marks === s.marks) marks = { ...s.marks };
    if (decision === 'unmarked') delete marks[key]; else marks[key] = decision;
  }
  const unchanged = entries.length === s.entries.length && entries.every((file, i) => file === s.entries[i]);
  if (!unchanged || marks !== s.marks) {
    const next = { entries: unchanged ? s.entries : entries, marks };
    lighttableStore.setState({ ...next, ...reviewSelection({ ...s, ...next }) });
  }
});
export const useLighttable = <T>(selector: (s: ReviewState) => T) => useStore(lighttableStore, selector);
