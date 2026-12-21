// SPDX-License-Identifier: GPL-3.0-or-later
// Bounded per-photo history; saved atomically in the same sidecar as its head.
import { type Sidecar, type DecodeSettings, newSidecar, decodeSidecar } from './sidecar';
import type { FilmParams } from './params';
import type { Adjustments } from './adjustments';
import { type Geometry, encodeGeometry } from './geometry';
import { type HalfFramePair, decodePair, encodePair } from './pair';
export interface UndoEntry {
  noFilm?: boolean; filmStrength?: number; params: FilmParams; adjustments: Adjustments; geometry: Geometry;
  heldCrop?: Geometry | null; pair?: HalfFramePair | null; decode: DecodeSettings; placementNeedsFit?: boolean;
  cameraExposure?: Sidecar['cameraExposure'];
  /** Optional name of the action that produced this state, never a render input. */
  label?: string;
}
export interface EditSnapshot { id: string; name: string; entry: UndoEntry }
export const MAX_EDIT_SNAPSHOTS = 12;
const HISTORY_BYTES = 2 * 1024 * 1024;
const SNAPSHOT_BYTES = 2 * 1024 * 1024;
export function snapshotName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim();
  return name.length > 0 && name.length <= 80 && ![...name].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127) ? name : null;
}
export function historyEntry(sidecar: Sidecar, pair: HalfFramePair | null, label?: string): UndoEntry {
  return { noFilm: sidecar.noFilm, filmStrength: sidecar.filmStrength, params: sidecar.params, adjustments: sidecar.adjustments, geometry: sidecar.geometry,
    heldCrop: sidecar.heldCrop ?? null, pair, decode: sidecar.decode, placementNeedsFit: sidecar.placementNeedsFit,
    ...(sidecar.cameraExposure ? { cameraExposure: sidecar.cameraExposure } : {}),
    ...(snapshotName(label) ? { label: snapshotName(label)! } : {}) };
}
function encode(entry: UndoEntry) {
  return { noFilm: entry.noFilm ?? false, ...(entry.filmStrength === undefined ? {} : { filmStrength: entry.filmStrength }), params: entry.params, adjustments: entry.adjustments,
    geometry: encodeGeometry(entry.geometry), heldCrop: entry.heldCrop ? encodeGeometry(entry.heldCrop) : null,
    pair: entry.pair ? encodePair(entry.pair) : null, decode: entry.decode, placementNeedsFit: entry.placementNeedsFit ?? false,
    ...(entry.cameraExposure ? { cameraExposure: entry.cameraExposure } : {}) };
}
function stamp(entry: UndoEntry) {
  const sorted=(v:unknown):unknown=>Array.isArray(v)?v.map(sorted):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,sorted(x)])):v;
  const text = JSON.stringify(sorted(encode(entry))); let a = 2166136261, b = 2654435769;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b ^ text.charCodeAt(i), 2246822519); }
  return `${text.length}:${a >>> 0}:${b >>> 0}`;
}
function encodeNamed(entry: UndoEntry) {
  return { ...encode(entry), ...(snapshotName(entry.label) ? { label: snapshotName(entry.label)! } : {}) };
}
export function encodeEditHistory(head: UndoEntry, undo: UndoEntry[], redo: UndoEntry[], options: { label?: string; snapshots?: EditSnapshot[] } = {}) {
  let budget = HISTORY_BYTES;
  const pack = (entries: UndoEntry[]) => {
    const out: ReturnType<typeof encodeNamed>[] = [];
    for (const entry of entries.slice(-60).toReversed()) {
      const value = encodeNamed(entry), size = JSON.stringify(value).length;
      if (size > budget) break; budget -= size; out.unshift(value);
    }
    return out;
  };
  let snapshotBudget = SNAPSHOT_BYTES;
  const ids = new Set<string>(), snapshots = [];
  for (const snapshot of options.snapshots ?? []) {
    const name = snapshotName(snapshot.name);
    if (!name || !snapshot.id || snapshot.id.length > 100 || ids.has(snapshot.id) || snapshots.length >= MAX_EDIT_SNAPSHOTS) continue;
    const value = { id: snapshot.id, name, entry: encodeNamed(snapshot.entry) }, size = JSON.stringify(value).length;
    if (size > snapshotBudget) continue;
    snapshotBudget -= size; ids.add(snapshot.id); snapshots.push(value);
  }
  return { version: 2, head: stamp(head), undo: pack(undo), redo: pack(redo),
    ...(snapshotName(options.label) ? { label: snapshotName(options.label)! } : {}), snapshots };
}
function decodeEntry(raw: unknown): UndoEntry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const entry = raw as Record<string, unknown>;
  if (!entry.params || !entry.adjustments || !entry.geometry || !entry.decode) return null;
  const sidecar = decodeSidecar({ ...newSidecar(), ...entry });
  return historyEntry(sidecar, entry.pair ? decodePair(entry.pair) : null, snapshotName(entry.label) ?? undefined);
}
export function decodeEditHistory(raw: unknown, head: UndoEntry): { undo: UndoEntry[]; redo: UndoEntry[] } {
  const empty = { undo: [] as UndoEntry[], redo: [] as UndoEntry[] };
  if (!raw || typeof raw !== 'object') return empty;
  const data = raw as Record<string, unknown>;
  if ((data.version !== 1 && data.version !== 2) || data.head !== stamp(head)) return empty;
  const decode = (entries: unknown) => {
    if (!Array.isArray(entries) || entries.length > 60 || JSON.stringify(entries).length > HISTORY_BYTES) return [];
    const out: UndoEntry[] = [];
    for (const entry of entries) {
      const decoded = decodeEntry(entry); if (!decoded) return [];
      out.push(decoded);
    }
    return out;
  };
  return { undo: decode(data.undo), redo: decode(data.redo) };
}

/** Snapshots belong to the photograph, not to the current undo branch. A
 * changed disk head invalidates undo but does not erase named alternatives. */
export function decodeHistoryDocument(raw: unknown, head: UndoEntry): { undo: UndoEntry[]; redo: UndoEntry[]; historyLabel: string | undefined; editSnapshots: EditSnapshot[] } {
  const history = decodeEditHistory(raw, head), empty = { ...history, historyLabel: undefined, editSnapshots: [] as EditSnapshot[] };
  if (!raw || typeof raw !== 'object') return empty;
  const data = raw as Record<string, unknown>;
  if (data.version !== 2) return empty;
  const snapshots: EditSnapshot[] = [], ids = new Set<string>(); let budget = SNAPSHOT_BYTES;
  if (Array.isArray(data.snapshots)) for (const item of data.snapshots.slice(0, MAX_EDIT_SNAPSHOTS)) {
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !item.id || item.id.length > 100 || ids.has(item.id)) continue;
    const size = JSON.stringify(item).length; if (size > budget) continue;
    const name = snapshotName(item.name), entry = decodeEntry(item.entry);
    if (!name || !entry) continue;
    budget -= size; ids.add(item.id); snapshots.push({ id: item.id, name, entry });
  }
  return { ...history, historyLabel: data.head === stamp(head) ? snapshotName(data.label) ?? undefined : undefined, editSnapshots: snapshots };
}

export type HistoryKind = 'earlier' | 'materials' | 'raw' | 'geometry' | 'pair' | 'film' | 'postExposure' | 'curves' | 'colour' | 'post' | 'multiple';
function changeKind(before: UndoEntry | undefined, after: UndoEntry): HistoryKind {
  if (!before) return 'earlier';
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), kinds: HistoryKind[] = [];
  if (!equal(before.decode, after.decode)) kinds.push('raw');
  if (!equal(before.geometry, after.geometry) || !equal(before.heldCrop, after.heldCrop)) kinds.push('geometry');
  if (!equal(before.pair, after.pair)) kinds.push('pair');
  if (!equal(before.params, after.params) || before.noFilm !== after.noFilm || before.filmStrength !== after.filmStrength || !equal(before.cameraExposure, after.cameraExposure)) {
    const keys = new Set([...Object.keys(before.params), ...Object.keys(after.params)]);
    const changed = [...keys].filter(k => !equal(before.params[k as keyof FilmParams], after.params[k as keyof FilmParams]));
    kinds.push(equal(before.cameraExposure, after.cameraExposure) && changed.every(k => ['filmStock', 'printStock', 'scanFilm', 'digitalIntermediate'].includes(k)) ? 'materials' : 'film');
  }
  if (!equal(before.adjustments, after.adjustments)) {
    const keys = new Set([...Object.keys(before.adjustments), ...Object.keys(after.adjustments)]);
    const changed = [...keys].filter(k => !equal(before.adjustments[k as keyof Adjustments], after.adjustments[k as keyof Adjustments]));
    kinds.push(changed.length === 1 && changed[0] === 'exposure' ? 'postExposure'
      : changed.every(k => k === 'curves') ? 'curves'
        : changed.every(k => ['hsl', 'colorBalance', 'saturation', 'vibrance', 'temperature', 'tint', 'castRemoval', 'creativeLut'].includes(k)) ? 'colour' : 'post');
  }
  return kinds.length === 1 ? kinds[0]! : 'multiple';
}
export function historyTimeline(head: UndoEntry, undo: UndoEntry[], redo: UndoEntry[]) {
  const entries = [...undo, head, ...redo.toReversed()];
  return entries.map((entry, index) => ({ entry, index, current: index === undo.length, kind: changeKind(entries[index - 1], entry) }));
}
export function moveHistory(head: UndoEntry, undo: UndoEntry[], redo: UndoEntry[], index: number): { head: UndoEntry; undo: UndoEntry[]; redo: UndoEntry[] } | null {
  const entries = [...undo, head, ...redo.toReversed()];
  if (!Number.isInteger(index) || index < 0 || index >= entries.length || index === undo.length) return null;
  return { head: entries[index]!, undo: entries.slice(0, index).slice(-60), redo: entries.slice(index + 1).reverse().slice(-60) };
}
