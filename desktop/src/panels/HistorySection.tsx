import {HelpNote} from '../controls/HelpBubble';
import { useState } from 'react';
import { Section } from '../controls/controls';
import { tz } from '../i18n';
import { historyEntry, historyTimeline, MAX_EDIT_SNAPSHOTS, snapshotName, type HistoryKind } from '@shared/editHistory';
import { deleteEditSnapshot, jumpHistory, renameEditSnapshot, restoreEditSnapshot, saveEditSnapshot, useSession } from '../state/session';
import './historySection.css';

const title = (kind: HistoryKind) => ({
  earlier: tz('Earlier state', '较早状态'), materials: tz('Film and print materials', '胶卷与印相材料'),
  raw: tz('RAW development', 'RAW 显影'), geometry: tz('Crop and orientation', '裁剪与方向'), pair: tz('Half-frame pair', '半格拼接'),
  film: tz('Film / print settings', '胶片／印相设置'), postExposure: tz('Post-Dev exposure', '显影后曝光'),
  curves: tz('Tone curves', '曲线调整'), colour: tz('Post-Dev colour', '显影后颜色'), post: tz('Post-Dev adjustments', '显影后调整'),
  multiple: tz('Multiple adjustments', '多项调整'),
})[kind];

export function HistorySection() {
  return <Section id="editHistory" title={tz('History & snapshots', '历史与快照')}>
    <HistoryBody />
  </Section>;
}

function HistoryBody() {
  const sidecar = useSession(s => s.sidecar), pair = useSession(s => s.pair);
  const undo = useSession(s => s.undo), redo = useSession(s => s.redo), label = useSession(s => s.historyLabel);
  const snapshots = useSession(s => s.editSnapshots);
  const selection = useSession(s => s.selection), batch = useSession(s => s.batchExporting);
  const busy = useSession(s => s.developing || s.redecoding);
  const [name, setName] = useState(''), [renaming, setRenaming] = useState<string | null>(null), [renamed, setRenamed] = useState('');
  const [message, setMessage] = useState('');
  const disabled = !selection || batch, applyDisabled = disabled || busy;
  const timeline = historyTimeline(historyEntry(sidecar, pair, label), undo, redo);
  const save = () => {
    if (saveEditSnapshot(name)) { setName(''); setMessage(''); }
    else setMessage(tz('Could not save this snapshot. Check the name and available snapshot capacity.', '无法保存快照，请检查名称与快照容量。'));
  };
  return <div className="edit-history" data-testid="edit-history">
    {!selection ? <p className="caption">{tz('Open a photo to see its edits.', '打开照片后可查看调整历史。')}</p>
      : <ol className="edit-history-list" aria-label={tz('Edit history', '调整历史')}>
        {timeline.toReversed().map(step => <li key={step.index}>
          <button type="button" className={step.current ? 'current' : ''} aria-current={step.current ? 'step' : undefined}
            disabled={applyDisabled || step.current} onClick={() => { jumpHistory(step.index); setMessage(''); }}
            data-testid={`history-step-${step.index}`}>
            <span className="edit-history-number">{step.index + 1}</span>
            <span>{step.entry.label ?? title(step.kind)}</span>
            {step.current && <small>{tz('Current', '当前')}</small>}
          </button>
        </li>)}
      </ol>}
    <h4>{tz('Named snapshots', '命名快照')}</h4>
    <HelpNote>{tz('Save an alternative for this photo. Restoring it is one undoable edit.', '保存这张照片的不同版本，恢复快照可一步撤销。')}</HelpNote>
    <div className="edit-snapshot-save">
      <input aria-label={tz('Snapshot name', '快照名称')} placeholder={tz('Name this version', '为当前版本命名')} maxLength={80}
        disabled={disabled || snapshots.length >= MAX_EDIT_SNAPSHOTS} value={name} onChange={event => setName(event.target.value)}
        onKeyDown={event => { if (event.key === 'Enter' && !disabled && snapshotName(name)) { event.preventDefault(); save(); } }} data-testid="snapshot-name" />
      <button type="button" className="btn" disabled={disabled || snapshots.length >= MAX_EDIT_SNAPSHOTS || !snapshotName(name)} onClick={save} data-testid="save-snapshot">{tz('Save', '保存')}</button>
    </div>
    <ul className="edit-snapshot-list" aria-label={tz('Saved snapshots', '已存快照')}>
      {snapshots.map(snapshot => <li key={snapshot.id}>
        {renaming === snapshot.id ? <div className="edit-snapshot-rename">
          <input aria-label={tz('New snapshot name', '新快照名称')} maxLength={80} value={renamed} disabled={disabled} onChange={event => setRenamed(event.target.value)} />
          <button type="button" className="btn" disabled={disabled || !snapshotName(renamed)} onClick={() => { if (renameEditSnapshot(snapshot.id, renamed)) setRenaming(null); }}>{tz('Save name', '保存名称')}</button>
          <button type="button" className="btn" onClick={() => setRenaming(null)}>{tz('Cancel', '取消')}</button>
        </div> : <>
          <button type="button" className="edit-snapshot-restore" disabled={applyDisabled} onClick={() => { restoreEditSnapshot(snapshot.id); setMessage(''); }} data-testid="restore-snapshot">{snapshot.name}</button>
          <button type="button" className="icon-btn" disabled={disabled} title={tz('Rename snapshot', '重命名快照')} aria-label={`${tz('Rename', '重命名')} ${snapshot.name}`}
            onClick={() => { setRenaming(snapshot.id); setRenamed(snapshot.name); }}>✎</button>
          <button type="button" className="icon-btn" disabled={disabled} title={tz('Remove snapshot', '移除快照')} aria-label={`${tz('Remove', '移除')} ${snapshot.name}`}
            onClick={() => deleteEditSnapshot(snapshot.id)}>×</button>
        </>}
      </li>)}
    </ul>
    {snapshots.length >= MAX_EDIT_SNAPSHOTS && <HelpNote>{tz('12 snapshots saved. Remove one to save another.', '已保存 12 个快照，移除一个后可继续保存。')}</HelpNote>}
    {message && <p className="caption" role="status">{message}</p>}
  </div>;
}
