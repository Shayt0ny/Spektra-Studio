import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { ExportOutcome } from '../export/exporter';
interface TaskState {
  id: number; running: boolean; cancelling: boolean; cancelled: boolean;
  total: number; done: number; fraction: number; stage: string;
  outcomes: { name: string; outcome: ExportOutcome }[];
}
export const exportTask = createStore<TaskState>(() => ({ id: 0, running: false, cancelling: false, cancelled: false, total: 0, done: 0, fraction: 0, stage: '', outcomes: [] }));
let cancelAction: (() => void) | null = null;
let serial = 0;
export function beginExportTask(total: number, cancel: () => void): number {
  if (exportTask.getState().running) throw new Error('An export task is already running');
  const id = ++serial; cancelAction = cancel;
  exportTask.setState({ id, running: true, cancelling: false, cancelled: false, total, done: 0, fraction: 0, stage: 'prepare', outcomes: [] }); return id;
}
export function updateExportTask(id: number, patch: Partial<Pick<TaskState, 'done' | 'fraction' | 'stage'>>) {
  const s = exportTask.getState(); if (s.id !== id || !s.running) return;
  exportTask.setState({ ...patch, fraction: Math.max(s.fraction, Math.min(.99, patch.fraction ?? s.fraction)) });
}
export function appendExportOutcome(id: number, name: string, outcome: ExportOutcome) {
  if (exportTask.getState().id !== id || !exportTask.getState().running) return;
  exportTask.setState(s => ({ outcomes: [...s.outcomes, { name, outcome }] }));
}
export function finishExportTask(id: number, cancelled: boolean) {
  const s = exportTask.getState(); if (s.id !== id) return;
  cancelAction = null;
  exportTask.setState({ running: false, cancelling: false, cancelled, stage: cancelled ? 'cancelled' : 'complete', fraction: !cancelled && s.done === s.total ? 1 : s.fraction });
}
export function cancelExportTask() {
  const s = exportTask.getState(); if (!s.running || s.cancelling) return;
  exportTask.setState({ cancelling: true }); cancelAction?.();
}
export const useExportTask = <T,>(selector: (s: TaskState) => T) => useStore(exportTask, selector);
