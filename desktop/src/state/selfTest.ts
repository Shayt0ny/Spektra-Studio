import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { host } from '../host/client';
import { sessionStore } from './session';
export interface SelfTestReport {
  version: 1; passed: boolean; backend: unknown; width: number; height: number; uses_user_images: false; temporary_files_removed: boolean;
  entries: { name: string; status: 'passed' | 'skipped' | 'failed'; detail: string; ms: number }[];
}
export const selfTestStore = createStore<{ busy: boolean; report: SelfTestReport | null; error: string }>(() => ({ busy: false, report: null, error: '' }));
export const useSelfTest = <T,>(selector: (s: ReturnType<typeof selfTestStore.getState>) => T) => useStore(selfTestStore, selector);
export async function runSelfTest() {
  const s = sessionStore.getState();
  if (selfTestStore.getState().busy || s.batchExporting || s.developing || s.redecoding) return;
  selfTestStore.setState({ busy: true, error: '', report: null });
  try {
    const reply = await host().transport.request('self_test', {}, { timeoutMs: 180_000 });
    const report = reply.result as unknown as SelfTestReport;
    if (report.version !== 1 || !Array.isArray(report.entries) || report.uses_user_images !== false || report.width !== 160 || report.height !== 120) throw new Error('Invalid self-test report');
    selfTestStore.setState({ report });
  } catch (error) { selfTestStore.setState({ error: String(error) }); }
  finally { selfTestStore.setState({ busy: false }); }
}
