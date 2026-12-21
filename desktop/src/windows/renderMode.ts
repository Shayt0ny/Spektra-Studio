import { invoke } from '@tauri-apps/api/core';
import { inTauri } from '../host/transport';
import { settingsStore } from '../state/settings';
import { flushEditsBeforeClose, sessionStore } from '../state/session';
import { tz } from '../i18n';

export type RenderMode = 'on' | 'off';

/** Persist edits first; the native transition stops and reaps the old worker. */
export async function selectRenderer(mode: RenderMode): Promise<void> {
  if (sessionStore.getState().batchExporting) throw new Error(tz('Wait for the export to finish.', '请等待导出完成。'));
  const saved = await flushEditsBeforeClose();
  if (sessionStore.getState().externalEditConflict) throw new Error(tz('Resolve the external edit conflict first.', '请先处理外部修改冲突。'));
  if (!saved) throw new Error(sessionStore.getState().lastError || tz('Could not save photo edits. Retry saving before switching renderers.', '照片编辑未能保存，请保存成功后再切换渲染方式。'));
  if (sessionStore.getState().batchExporting) throw new Error(tz('Wait for the export to finish.', '请等待导出完成。'));
  if (inTauri()) await invoke('gpu_acceleration_set', { mode });
  settingsStore.getState().set('gpuAcceleration', mode);
}
