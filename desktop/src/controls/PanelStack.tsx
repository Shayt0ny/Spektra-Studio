// Panel order is workspace state. It never changes the render recipe or the
// order of processing stages; RAW, Pre-Dev and Post-Dev keep separate lists.
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { createContext, useContext, useState, type DragEvent, type ReactNode } from 'react';
import { settingsStore, useSettings } from '../state/settings';
import { tz } from '../i18n';

interface Layout {
  id: string;
  toggle: (collapsed: boolean) => void;
  move: (direction: number) => void;
  first: boolean;
  last: boolean;
  forceCollapsed: boolean;
  startDrag: (event: DragEvent) => void;
  endDrag: () => void;
}
const SectionLayout = createContext<Layout | null>(null);
export function useSectionLayout(id: string) {
  const layout = useContext(SectionLayout);
  return layout?.id === id ? layout : null;
}
const PANEL_TYPE = 'application/x-spektra-panel';
export function PanelStack({ group, panels }: { group: string; panels: { id: string; content: ReactNode }[] }) {
  const saved = useSettings(s => s.panelOrder[group]), solo = useSettings(s => s.soloPanels);
  const [over, setOver] = useState<string | null>(null);
  const ids = panels.map(p => p.id);
  const order = [...new Set((saved ?? []).filter(id => ids.includes(id)))];
  order.push(...ids.filter(id => !order.includes(id)));
  const collapsedSections = useSettings(s => s.collapsedSections);
  const openPanel = order.find(id => !collapsedSections[id]) ?? null;
  const reorder = (from: string, to: string) => {
    if (from === to || !order.includes(from) || !order.includes(to)) return;
    const next = order.filter(id => id !== from);
    next.splice(order.indexOf(to), 0, from);
    const s = settingsStore.getState();
    if (solo) collapse(openPanel);
    s.set('panelOrder', { ...s.panelOrder, [group]: next });
  };
  const collapse = (open: string | null | 'all') => {
    const s = settingsStore.getState(), next = { ...s.collapsedSections };
    for (const id of ids) next[id] = open !== 'all' && id !== open;
    s.set('collapsedSections', next);
  };
  const setSolo = () => {
    const s = settingsStore.getState();
    s.set('soloPanels', !solo);
    if (!solo) collapse(order.find(id => !s.collapsedSections[id]) ?? order[0] ?? null);
  };
  const items = [
    { label: tz('Solo panels', '仅展开一个面板'), checked: solo, action: setSolo },
    { label: tz('Expand all panels', '展开全部面板'), action: () => { settingsStore.getState().set('soloPanels', false); collapse('all'); } },
    { label: tz('Collapse all panels', '折叠全部面板'), action: () => collapse(null) },
    { label: tz('Restore default order', '恢复默认顺序'), action: () => {
      const s = settingsStore.getState(); s.set('panelOrder', { ...s.panelOrder, [group]: ids });
    } },
  ];
  return <div className="panel-stack" data-panel-group={group}>
    <div className="panel-stack-toolbar">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild><button className="btn panel-layout-trigger" data-testid="panel-layout" aria-label={tz('Panel layout', '面板布局')} title={tz('Drag tool titles to reorder, or use the layout menu.', '拖动工具标题排序，也可使用布局菜单。')}>{tz('Tool layout', '工具布局')} ▾</button></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="menu" align="end" sideOffset={4}>
          <DropdownMenu.Label className="menu-label caption">{tz('Drag tool titles to reorder', '拖动工具标题可排序')}</DropdownMenu.Label>
          {items.map(item => <DropdownMenu.Item className="menu-item" key={item.label} onSelect={item.action}>
            {item.checked !== undefined && <span className="check">{item.checked ? '✓' : ''}</span>}{item.label}
          </DropdownMenu.Item>)}
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
    {order.map((id, index) => <SectionLayout.Provider key={id} value={{ id, first: index === 0, last: index === order.length - 1,
      forceCollapsed: solo && id !== openPanel,
      toggle: collapsed => {
        if (collapsed && settingsStore.getState().soloPanels) collapse(id);
        else { const s = settingsStore.getState(); s.set('collapsedSections', { ...s.collapsedSections, [id]: !collapsed }); }
      },
      move: direction => { const to = order[index + direction]; if (to) reorder(id, to); },
      startDrag: event => { event.dataTransfer.setData(PANEL_TYPE, JSON.stringify({ group, id })); event.dataTransfer.effectAllowed = 'move'; },
      endDrag: () => setOver(null),
    }}><div className={'panel-stack-item' + (over === id ? ' drop-target' : '')}
      onDragOver={event => { if (event.dataTransfer.types.includes(PANEL_TYPE)) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(id); } }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null); }}
      onDrop={event => {
        setOver(null);
        const data = event.dataTransfer.getData(PANEL_TYPE); if (!data) return;
        event.preventDefault(); event.stopPropagation();
        try { const from: unknown = JSON.parse(data);
          if (from && typeof from === 'object' && 'group' in from && from.group === group && 'id' in from && typeof from.id === 'string') reorder(from.id, id);
        } catch { /* An unrelated drag cannot change this workspace. */ }
      }}>
      {panels.find(p => p.id === id)?.content}
    </div></SectionLayout.Provider>)}
  </div>;
}
