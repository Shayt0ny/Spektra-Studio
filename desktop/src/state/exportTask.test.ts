import { describe, expect, it, vi } from 'vitest';
import { exportTask, beginExportTask, updateExportTask, cancelExportTask, finishExportTask, appendExportOutcome } from './exportTask';
describe('window export task', () => {
  it('survives hiding the page, cancels once and ignores late events from older tasks', () => {
    const cancel = vi.fn(), first = beginExportTask(2, cancel);
    updateExportTask(first, { done: 1, fraction: .6 }); updateExportTask(first, { fraction: .4 });
    expect(exportTask.getState().fraction).toBe(.6);
    expect(() => beginExportTask(1, vi.fn())).toThrow();
    cancelExportTask(); cancelExportTask(); expect(cancel).toHaveBeenCalledTimes(1);
    finishExportTask(first, true); expect(exportTask.getState()).toMatchObject({ running: false, cancelled: true, fraction: .6 });
    const next = beginExportTask(1, vi.fn());
    updateExportTask(first, { fraction: .9 }); appendExportOutcome(first, 'wrong', { kind: 'failed', message: 'old' }); finishExportTask(first, false);
    expect(exportTask.getState()).toMatchObject({ id: next, running: true, fraction: 0, outcomes: [] });
    updateExportTask(next, { done: 1, fraction: 1 }); expect(exportTask.getState().fraction).toBe(.99);
    finishExportTask(next, false); expect(exportTask.getState().fraction).toBe(1);
  });
});
