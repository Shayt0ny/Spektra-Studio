import * as ContextMenu from '@radix-ui/react-context-menu';
import * as Dialog from '@radix-ui/react-dialog';
import { useState, type ReactNode } from 'react';
import { libraryStore, useLibrary } from '../lighttable/library';
import { platform, type FileEntry } from '../platform';
import { tz } from '../i18n';
import { photoDecision, type Decision } from '../lighttable/identity';
import './selectionFlags.css';
import {removePhotosFromView, sessionStore, useSession } from '../state/session';

export function PhotoRating({path}:{path:string}) {
  const photo=useLibrary(s=>s.photos[path]);
  const decision = photoDecision(photo?.decision);
  return photo?.rating || decision !== 'unmarked' ? <span className="photo-rating" title={`${photo?.rating ?? 0} ★ · ${photo?.tags.join(', ') ?? ''}`}>
    {decision !== 'unmarked' && <span className={`photo-selection-flag is-${decision}`} data-testid="photo-selection-flag" aria-label={decision === 'keep' ? tz('Keep','保留') : tz('Reject','排除')}>{decision === 'keep' ? '⚑' : '×'}</span>}
    {!!photo?.rating && <span aria-label={tz(`${photo.rating} stars`,`${photo.rating} 星`)}>{'★'.repeat(photo.rating)}</span>}
  </span> : null;
}
export function PhotoContextMenu({file,children,onOpen,actions=[],readOnly=false}:{file:FileEntry|null;children:ReactNode;onOpen?:()=>void;actions?:{label:string;disabled?:boolean;run:()=>void}[];readOnly?:boolean}) {
  const batch = useSession(s => s.batchExporting), blocked = readOnly || batch;
  const photo=useLibrary(s=>file?s.photos[file.path]:undefined);
  const [editing,setEditing]=useState(false),[text,setText]=useState(''),[error,setError]=useState('');
  const [pending,setPending]=useState<{rating?:number;tags?:string[];decision?:Decision}|null>(null);
  const update=async(value:{rating?:number;tags?:string[];decision?:Decision})=>{
    if(!file || blocked || sessionStore.getState().batchExporting)return false;
    await libraryStore.getState().init([file]);
    if (sessionStore.getState().batchExporting) return false;
    if(!libraryStore.getState().ready){setPending(value);setError(libraryStore.getState().error);return false;}
    libraryStore.getState().updatePhoto(file.path,value);
    if(!await libraryStore.getState().flush()){setPending(value);setError(libraryStore.getState().error);return false;}
    setPending(null);setError('');return true;
  };
  const closeEditor=async()=>{if(await update({tags:text.split(/[,，、;；\n]/)}))setEditing(false);};
  return <>
    <ContextMenu.Root onOpenChange={open=>{if(open&&file&&!blocked)void libraryStore.getState().init([file]);}}>
      <ContextMenu.Trigger asChild disabled={!file}>{children}</ContextMenu.Trigger>
      <ContextMenu.Portal><ContextMenu.Content className="menu photo-context" data-photo-menu collisionPadding={8}>
        <ContextMenu.Label className="menu-label">{file?.name}</ContextMenu.Label>
        {onOpen&&<ContextMenu.Item className="menu-item" onSelect={onOpen}>{tz('Open photo','打开照片')}</ContextMenu.Item>}
        <ContextMenu.Sub><ContextMenu.SubTrigger className="menu-item" disabled={blocked}>{tz('Selection flag','选片标记')} ›</ContextMenu.SubTrigger>
          <ContextMenu.Portal><ContextMenu.SubContent className="menu photo-context" data-photo-menu>
            {(['keep','reject','unmarked'] as Decision[]).map(decision => <ContextMenu.Item key={decision} className="menu-item" data-testid={`flag-${decision}`} onSelect={() => void update({ decision })}><span className="check">{photoDecision(photo?.decision) === decision ? '✓' : ''}</span>{decision === 'keep' ? tz('Keep · P','保留 · P') : decision === 'reject' ? tz('Reject · X','排除 · X') : tz('Unmarked · U','未标记 · U')}</ContextMenu.Item>)}
          </ContextMenu.SubContent></ContextMenu.Portal>
        </ContextMenu.Sub>
        <ContextMenu.Sub><ContextMenu.SubTrigger className="menu-item" disabled={blocked}>{tz('Rating','评级')}{' '}{photo?.rating?'★'.repeat(photo.rating):tz('None','无')}{' '}›</ContextMenu.SubTrigger>
          <ContextMenu.Portal><ContextMenu.SubContent className="menu photo-context" data-photo-menu>
            {[0,1,2,3,4,5].map(value=><ContextMenu.Item key={value} className="menu-item" onSelect={()=>void update({rating:value})}><span className="check">{(photo?.rating??0)===value?'✓':''}</span>{value?'★'.repeat(value):tz('No rating','清除评级')}</ContextMenu.Item>)}
          </ContextMenu.SubContent></ContextMenu.Portal></ContextMenu.Sub>
        <ContextMenu.Item className="menu-item" disabled={blocked} onSelect={()=>{setText(photo?.tags.join(', ')??'');setEditing(true);}}>{tz('Edit custom tags…','编辑自定义标签…')}</ContextMenu.Item>
        <ContextMenu.Separator className="menu-sep" />
        {actions.map(action=><ContextMenu.Item key={action.label} className="menu-item" disabled={action.disabled} onSelect={action.run}>{action.label}</ContextMenu.Item>)}
        <ContextMenu.Item className="menu-item" onSelect={()=>{if(file)void platform().reveal(file.path).catch(e=>setError(String(e)));}}>{tz('Show in folder','在文件夹中显示')}</ContextMenu.Item>
        <ContextMenu.Separator className="menu-sep" />
        <ContextMenu.Item className="menu-item" disabled={!file||blocked} data-testid="remove-photos-from-view" title={tz('Original files and saved edits are retained. Import the file again to restore it.','保留原文件和已存编辑，重新导入该文件即可恢复。')} onSelect={()=>{
          if(!file||blocked)return;const current=sessionStore.getState();if(current.batchExporting)return;
          const paths=current.picked.includes(file.path)?[...current.picked]:[file.path];
          void Promise.resolve(removePhotosFromView(paths)).catch(e=>setError(String(e)));
        }}>{tz('Remove from application · keep original','从软件中移除 · 保留原文件')}</ContextMenu.Item>
      </ContextMenu.Content></ContextMenu.Portal>
    </ContextMenu.Root>
    <Dialog.Root open={editing||!!error} onOpenChange={open=>{if(!open){setEditing(false);setError('');}}}><Dialog.Portal>
      <Dialog.Overlay className="dialog-overlay photo-tags-overlay" /><Dialog.Content className="dialog photo-tags" data-photo-dialog aria-describedby={undefined}>
        <Dialog.Title>{error?tz('Could not save photo metadata','无法保存照片信息'):tz('Custom tags','自定义标签')}</Dialog.Title>
        {error?<><p role="alert">{error}</p>{pending&&<button className="btn" onClick={()=>void update(pending)}>{tz('Retry','重试')}</button>}<button className="btn" onClick={()=>{setEditing(false);setError('');}}>{tz('Close','关闭')}</button></>:<>
          <p className="caption">{file?.name} · {tz('Separate tags with commas. Stored locally without changing the original.','用逗号分隔标签，保存在本机，不改动原片。')}</p>
          <input autoFocus aria-label={tz('Custom tags','自定义标签')} value={text} maxLength={5200} onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')void closeEditor();}} />
          <div className="dialog-actions"><button className="btn" onClick={()=>setEditing(false)}>{tz('Cancel','取消')}</button><button className="btn primary" onClick={()=>void closeEditor()}>{tz('Save tags','保存标签')}</button></div>
        </>}
      </Dialog.Content></Dialog.Portal></Dialog.Root>
  </>;
}
