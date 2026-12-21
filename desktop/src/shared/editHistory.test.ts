import { describe, expect, it } from 'vitest';
import { decodeEditHistory, decodeHistoryDocument, encodeEditHistory, historyEntry, historyTimeline, moveHistory, snapshotName, MAX_EDIT_SNAPSHOTS } from './editHistory';
import { decodeSidecar, encodeSidecar, newSidecar } from './sidecar';
describe('persistent non-destructive edit history', () => {
  it('restores undo and redo only for the exact saved head', () => {
    const head = historyEntry(newSidecar(), null), before = structuredClone(head); before.adjustments.exposure = -.4;
    const data = JSON.parse(JSON.stringify(encodeEditHistory(head, [before], [head])));
    expect(decodeEditHistory(data, head)).toEqual({ undo: [before], redo: [head] });
    expect(decodeEditHistory(data, historyEntry(decodeSidecar(encodeSidecar(newSidecar())), null))).toEqual({ undo: [before], redo: [head] });
    const edited = structuredClone(head); edited.geometry.angle = 2;
    expect(decodeEditHistory(data, edited)).toEqual({ undo: [], redo: [] });
  });
  it('keeps a bounded recent tail instead of growing every photo indefinitely', () => {
    const head = historyEntry(newSidecar(), null), entries = Array.from({ length: 90 }, (_, i) => ({ ...head, adjustments: { ...head.adjustments, exposure: i / 100 } }));
    const data = encodeEditHistory(head, entries, []); expect(data.undo).toHaveLength(60);
    expect(data.undo.at(-1)?.adjustments.exposure).toBe(.89); expect(JSON.stringify(data).length).toBeLessThan(2 * 1024 * 1024);
  });
  it('navigates directly through past and future without losing the redo branch', () => {
    const at = (exposure: number) => { const e = structuredClone(historyEntry(newSidecar(), null)); e.adjustments.exposure = exposure; return e; };
    const first = at(0), second = at(.5), current = at(1), future = at(1.5);
    const jumped = moveHistory(current, [first, second], [future], 0)!;
    expect(jumped.head).toEqual(first); expect(jumped.undo).toEqual([]); expect(jumped.redo).toEqual([future, current, second]);
    const forward = moveHistory(jumped.head, jumped.undo, jumped.redo, 3)!;
    expect(forward.head).toEqual(future); expect(forward.undo).toEqual([first, second, current]); expect(forward.redo).toEqual([]);
    expect(moveHistory(current, [first], [], 1)).toBeNull(); expect(moveHistory(current, [first], [], -1)).toBeNull();
  });
  it('names changes from their actual owning stage and preserves explicit names', () => {
    const first = structuredClone(historyEntry(newSidecar(), null)), second = structuredClone(first), third = structuredClone(first);
    second.adjustments.exposure = .5; third.decode.temperature = 4300;
    expect(historyTimeline(third, [first, second], []).map(e => e.kind)).toEqual(['earlier', 'postExposure', 'multiple']);
    const named = { ...second, label: 'Soft portrait' };
    expect(historyTimeline(named, [first], [])[1]?.entry.label).toBe('Soft portrait');
  });
  it('round-trips named snapshots independently of the undo-head guard and reads legacy histories', () => {
    const head = structuredClone(historyEntry(newSidecar(), null)), saved = structuredClone(head); saved.adjustments.exposure = .8;
    const data = encodeEditHistory(head, [saved], [], { label: 'My look', snapshots: [{ id: 'snapshot:one', name: 'Version A', entry: saved }] });
    expect(data.version).toBe(2);
    expect(decodeHistoryDocument(data, head)).toMatchObject({ historyLabel: 'My look', editSnapshots: [{ id: 'snapshot:one', name: 'Version A', entry: saved }] });
    const changed = structuredClone(head); changed.adjustments.exposure = 1;
    expect(decodeHistoryDocument(data, changed)).toMatchObject({ undo: [], redo: [], historyLabel: undefined, editSnapshots: [{ name: 'Version A' }] });
    const legacy = { ...encodeEditHistory(head, [saved], []), version: 1 };
    expect(decodeHistoryDocument(legacy, head)).toEqual({ undo: [saved], redo: [], historyLabel: undefined, editSnapshots: [] });
  });
  it('bounds snapshots and rejects duplicate identities, malformed entries and empty names', () => {
    const head = historyEntry(newSidecar(), null);
    const snapshots = Array.from({ length: 30 }, (_, i) => ({ id: `snapshot:${i}`, name: `Version ${i}`, entry: head }));
    const data = encodeEditHistory(head, [], [], { snapshots });
    expect(decodeHistoryDocument(data, head).editSnapshots).toHaveLength(MAX_EDIT_SNAPSHOTS);
    const invalid = { ...data, snapshots: [{ id: 'same', name: 'A', entry: head }, { id: 'same', name: 'B', entry: head }, { id: 'bad', name: 'Broken', entry: {} }] };
    expect(decodeHistoryDocument(invalid, head).editSnapshots.map(e => e.name)).toEqual(['A']);
    expect(snapshotName('  My version  ')).toBe('My version'); expect(snapshotName('  ')).toBeNull(); expect(snapshotName('x'.repeat(81))).toBeNull();
  });
});
