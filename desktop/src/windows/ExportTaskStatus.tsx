import { cancelExportTask, exportTask, useExportTask } from '../state/exportTask';
import { setPages, useSession } from '../state/session';
import { platform } from '../platform';
import { tz } from '../i18n';
import { lighttableStore, useLighttable } from '../lighttable/review';
import './exportTaskStatus.css';
export function ExportTaskStatus({ inReview = false }: { inReview?: boolean }) {
  const task = useExportTask(s => s), open = useSession(s => s.exportOpen);
  const reviewing = useLighttable(s => s.open);
  if (!task.id || open || reviewing !== inReview) return null;
  const written = task.outcomes.filter(o => o.outcome.kind === 'written'), failed = task.outcomes.filter(o => o.outcome.kind === 'failed');
  return <aside className="export-task-status" data-testid="export-task-status" aria-live="polite">
    <strong>{task.running ? tz('Exporting', '正在导出') : task.cancelled ? tz('Export stopped', '导出已停止') : tz('Export finished', '导出任务已结束')}</strong>
    <span>{task.running ? `${task.done} / ${task.total} · ${Math.round(task.fraction * 100)}%` : tz(`${written.length} saved · ${failed.length} failed`, `已保存 ${written.length} · 失败 ${failed.length}`)}</span>
    {task.running && <progress value={task.fraction} max={1} aria-label={tz('Export progress', '导出进度')} />}
    <div className="row"><button className="btn" onClick={() => { void lighttableStore.getState().close().then(() => setPages({ exportOpen: true })); }}>{tz('Details', '查看详情')}</button>
      {task.running ? <button className="btn" disabled={task.cancelling} onClick={cancelExportTask}>{task.cancelling ? tz('Stopping…', '正在停止…') : tz('Stop', '停止')}</button> : <>
        {written.length > 0 && <button className="btn" onClick={() => { const o = written.at(-1)!.outcome; if (o.kind === 'written') void platform().reveal(o.path); }}>{tz('Show files', '查看文件')}</button>}
        <button className="btn" aria-label={tz('Dismiss export status', '关闭导出状态')} onClick={() => exportTask.setState({ id: 0 })}>×</button>
      </>}
    </div>
  </aside>;
}
