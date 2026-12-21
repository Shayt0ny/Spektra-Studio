import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useStore } from 'zustand';
import { tz } from '../i18n';
import { browseDropFolders, closeDropImport, dropImportStore, selectDropPaths, showDroppedOnly } from '../state/dropImport';
import { openPaths, useSession } from '../state/session';
import { isRawPath } from '@shared/whiteBalance';
import { settingsStore, useSettings } from '../state/settings';

export function DropImportDialog() {
  const open = useStore(dropImportStore, (s) => s.open);
  const requestId = useStore(dropImportStore, (s) => s.requestId);
  return <Dialog.Root open={open} onOpenChange={(o) => !o && closeDropImport()}>{open && <Contents key={requestId} />}</Dialog.Root>;
}

function Contents() {
  const s = useStore(dropImportStore);
  const batch = useSession((st) => st.batchExporting);
  const rawOnly = useSettings((st) => st.importRawOnly);
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(100);
  const [importing, setImporting] = useState(false);
  const selected = new Set(s.selected);
  const formatEntries = s.entries.filter((e) => !rawOnly || isRawPath(e.path));
  const selectedPaths = formatEntries.filter((e) => selected.has(e.path)).map((e) => e.path);
  const excludedCount = s.entries.filter((e) => selected.has(e.path)).length - selectedPaths.length;
  const filtered = formatEntries.filter((e) => `${e.name} ${e.path}`.toLowerCase().includes(search.trim().toLowerCase()));
  const disabled = s.busy || importing || batch;
  const cannotImport = disabled || !!s.error;
  async function confirm() {
    if (cannotImport) return;
    // Format is an import boundary, while search only narrows the visible list.
    // Re-read the preference so a just-changed scope cannot admit hidden JPEGs.
    const onlyRaw = settingsStore.getState().importRawOnly;
    const paths = s.entries.filter((e) => selected.has(e.path) && (!onlyRaw || isRawPath(e.path))).map((e) => e.path);
    if (!paths.length) return;
    setImporting(true);
    try {
      await openPaths(paths);
      // A new drop arriving while the old import finishes owns its own dialog.
      if (dropImportStore.getState().dropped === s.dropped) closeDropImport();
    } finally { setImporting(false); }
  }
  return <Dialog.Portal>
    <Dialog.Overlay className="dialog-overlay" />
    <Dialog.Content className="dialog drop-import-dialog" data-testid="drop-import" aria-describedby="drop-import-description"
      onEscapeKeyDown={(e) => { if (importing) e.preventDefault(); }}
      onPointerDownOutside={(e) => e.preventDefault()}>
      <Dialog.Title asChild><h2>{tz('Choose photographs to import', '选择要导入的照片')}</h2></Dialog.Title>
      <div className="dialog-body">
        <Dialog.Description id="drop-import-description" className="caption">
          {tz('Choose from this selection or its folders. Filter by file type and confirm before images load.', '可从当前范围或所在文件夹中选择照片，按文件类型筛选；确认后才读取照片和缩略图。')}
        </Dialog.Description>
        <div className="drop-import-tools">
          <button className="btn" disabled={disabled} onClick={() => { showDroppedOnly(); setSearch(''); setLimit(100); }}>{tz('Original selection', '初始选择范围')}</button>
          <button className="btn" data-testid="drop-import-folder" disabled={disabled || !s.dropped.length} onClick={() => { setSearch(''); setLimit(100); void browseDropFolders(); }}>{tz('Choose from their folders…', '从所在文件夹选择…')}</button>
          <label className="drop-import-format"><span>{tz('Format', '格式')}</span>
            <select value={rawOnly ? 'raw' : 'all'} disabled={disabled} aria-label={tz('Import file formats', '导入文件格式')} data-testid="drop-import-format"
              onChange={(event) => { settingsStore.getState().set('importRawOnly', event.currentTarget.value === 'raw'); setLimit(100); }}>
              <option value="all">{tz('All formats', '全部格式')}</option>
              <option value="raw">{tz('RAW only', '仅 RAW')}</option>
            </select>
          </label>
        </div>
        <input className="drop-import-search" data-testid="drop-import-search" type="search" value={search} disabled={disabled}
          aria-label={tz('Search file names', '搜索文件名')} placeholder={tz('Search file names', '搜索文件名')}
          onChange={(e) => { setSearch(e.currentTarget.value); setLimit(100); }} />
        <div className="drop-import-tools">
          <button className="btn" data-testid="drop-import-all" disabled={disabled || !filtered.length} onClick={() => selectDropPaths(filtered.map((e) => e.path), true)}>{tz('Select search results', '全选当前列表')}</button>
          <button className="btn" data-testid="drop-import-none" disabled={disabled || !selectedPaths.length} onClick={() => selectDropPaths(selectedPaths, false)}>{rawOnly ? tz('Clear RAW selection', '取消 RAW 选择') : tz('Clear selection', '全部取消选择')}</button>
          <span className="caption" aria-live="polite">{tz(`${selectedPaths.length} selected / ${formatEntries.length} files`, `已选 ${selectedPaths.length} 张 / 共 ${formatEntries.length} 张`)}</span>
        </div>
        {rawOnly && excludedCount > 0 && <p className="caption" data-testid="drop-import-excluded">{tz(`${excludedCount} selected non-RAW files are excluded. Switch to All formats to restore their selections.`, `已排除 ${excludedCount} 张选中的非 RAW 文件；切回「全部格式」可恢复这些选择。`)}</p>}
        {search.trim() && <p className="caption">{tz('Search filters this list. Selected files in the current format remain included even when they do not match the search.', '搜索只筛选列表；当前格式范围内已选中的其他照片仍会导入。')}</p>}
        {s.busy && <p role="status">{tz('Reading file names…', '正在读取文件列表…')}</p>}
        {s.error && <p role="alert">{tz('Could not read the file list: ', '无法读取文件列表：') + s.error}</p>}
        {!s.busy && !s.error && !filtered.length && <p data-testid="drop-import-empty">{rawOnly && !formatEntries.length
          ? tz('No RAW photographs in this selection. Choose All formats to see other photographs.', '当前范围没有 RAW 照片，可选择「全部格式」查看其他照片。')
          : formatEntries.length ? tz('No file names match this search.', '没有与搜索匹配的文件名。') : tz('No supported photographs found.', '未找到支持的照片。')}</p>}
        <div className="drop-import-list" data-testid="drop-import-list" aria-busy={s.busy}>
          {filtered.slice(0, limit).map((e) => <label key={e.path} className="drop-import-file" title={e.path}>
            <input type="checkbox" checked={selected.has(e.path)} disabled={disabled} onChange={(event) => selectDropPaths([e.path], event.currentTarget.checked)} />
            <span>{e.name}<small>{e.path}</small></span>
          </label>)}
          {filtered.length > limit && <button className="btn" disabled={disabled} onClick={() => setLimit((n) => n + 100)}>{tz('Show 100 more', '再显示 100 张')}</button>}
        </div>
      </div>
      <div className="dialog-actions">
        <button className="btn" data-testid="drop-import-cancel" disabled={importing} onClick={closeDropImport}>{tz('Cancel', '取消')}</button>
        <button className="btn primary" data-testid="drop-import-confirm" disabled={cannotImport || !selectedPaths.length} onClick={() => void confirm()}>
          {importing ? tz('Importing…', '正在导入…') : tz(`Import ${selectedPaths.length} photographs`, `导入 ${selectedPaths.length} 张照片`)}
        </button>
      </div>
    </Dialog.Content>
  </Dialog.Portal>;
}
