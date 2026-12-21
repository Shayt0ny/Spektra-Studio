import { captureInformation } from '@shared/captureInfo';
import { tz } from '../i18n';
import { Adjust, Crop, FilmGate, Gear, Hand, History } from '../controls/icons';
import { libraryStore, useLibrary } from '../lighttable/library';
import type { FileEntry } from '../platform';
import { sessionStore, setPages, setTool, useSession } from '../state/session';
import { toggleDrawer, useStudioLayout } from '../state/studioLayout';

export function StudioTools() {
  const tool = useSession(s => s.tool);
  const { drawer, page } = useStudioLayout();
  const crop = tool === 'crop';
  const openDrawer = (next: 'inspector' | 'history') => {
    if (crop) {
      setTool('select');
      useStudioLayout.setState({ drawer: next });
    } else toggleDrawer(next);
  };
  const items = [
    { icon: Adjust, name: tz('Adjustments', '调整'), active: !crop && drawer === 'inspector', click: () => openDrawer('inspector') },
    { icon: Crop, name: tz('Crop (C)', '裁剪 (C)'), active: crop, click: () => setTool(crop ? 'select' : 'crop') },
    { icon: FilmGate, name: tz('Film', '胶片'), active: tool === 'select' && !drawer && page === 'film', click: () => {
      setTool('select');
      useStudioLayout.setState({ drawer: null, page: 'film' });
    } },
    { icon: Hand, name: tz('Pan (H)', '平移 (H)'), active: tool === 'hand', click: () => setTool(tool === 'hand' ? 'select' : 'hand') },
    { icon: History, name: tz('History', '历史'), active: !crop && drawer === 'history', click: () => openDrawer('history') },
    { icon: Gear, name: tz('Settings', '设置'), active: false, click: () => setPages({ settingsOpen: true }) },
  ];
  return <aside className="studio-tools" aria-label={tz('Photo tools', '照片工具')}>
    {items.map(({ icon: Icon, name, active, click }) =>
      <button key={name} type="button" title={name} aria-label={name} className="icon-btn"
        aria-pressed={active} onClick={click}><Icon size={18} /></button>)}
  </aside>;
}

export function CaptureBar({ file }: { file: FileEntry }) {
  const metadata = useSession(s => s.metadata);
  const native = useSession(s => s.nativeSize);
  const info = captureInformation(metadata, native);
  const camera = info?.rows.find(r => r.key === 'camera')?.value;
  const rating = useLibrary(s => s.photos[file.path]?.rating ?? 0);
  const error = useLibrary(s => s.error);
  const rate = async (stars: number) => {
    await libraryStore.getState().init([file]);
    const library = libraryStore.getState();
    if (!library.ready || sessionStore.getState().batchExporting) return;
    library.updatePhoto(file.path, { rating: stars === rating ? 0 : stars });
    await libraryStore.getState().flush();
  };
  return <div className="capture-bar" data-testid="capture-bar">
    <span className="capture-data" title={info?.rows.map(r => r.value).join(' · ')}>
      {camera && camera !== info?.summary && <strong>{camera}</strong>}{info?.summary}
    </span>
    {error && <span role="alert" title={error}>{tz('Library error', '图库异常')}</span>}
    <div role="group" aria-label={tz('Rating', '评级')}>
      {[1, 2, 3, 4, 5].map(n => <button type="button" key={n} aria-pressed={n === rating}
        aria-label={tz(n + ' stars', n + ' 星')} title={n === rating ? tz('Clear rating', '取消评级') : tz(n + ' stars', n + ' 星')}
        onClick={() => void rate(n)}>{n <= rating ? '★' : '☆'}</button>)}
    </div>
  </div>;
}
