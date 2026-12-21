import * as Dialog from '@radix-ui/react-dialog';
import { useMemo, useState } from 'react';
import { tz } from '../i18n';
import { platform } from '../platform';
import { useSession } from '../state/session';
import { closeTutorial, openTutorial, useTutorial } from '../state/tutorial';
import { GUIDE_SOURCES, materialChapters, SETTINGS_CHAPTERS, SHORTCUT_CHAPTERS, searchChapters, type Text } from './tutorialContent';

export function TutorialDialog() {
  const page = useTutorial(s => s.page), catalog = useSession(s => s.catalog);
  const [query, setQuery] = useState(''), [linkError, setLinkError] = useState('');
  const text = (value: Text) => tz(...value);
  const shortcuts = page === 'shortcuts';
  const source = useMemo(() => page === 'materials' ? materialChapters(catalog) :
    page === 'shortcuts' ? SHORTCUT_CHAPTERS : SETTINGS_CHAPTERS, [catalog, page]);
  const chapters = searchChapters(source, query);
  const count = chapters.reduce((n, c) => n + c.entries.length, 0);
  return <Dialog.Root open onOpenChange={open => { if (!open) closeTutorial(); }}>
    <Dialog.Portal><Dialog.Overlay className="dialog-overlay" />
      <Dialog.Content className="dialog tutorial-dialog" data-testid="tutorial" aria-describedby="tutorial-intro">
        <header className="tutorial-header">
          <div><p className="tutorial-eyebrow">Spektra Studio</p><Dialog.Title>{tz('Tutorial', '教程')}</Dialog.Title></div>
          <Dialog.Close asChild><button type="button" className="btn">{tz('Close', '关闭')}</button></Dialog.Close>
        </header>
        <div className="tutorial-layout">
          <nav className="tutorial-nav" aria-label={tz('Tutorial chapters', '教程栏目')}>
            <button type="button" aria-current={page === 'materials' ? 'page' : undefined} data-testid="tutorial-materials" onClick={() => { openTutorial('materials'); setQuery(''); }}><span>01</span>{tz('Film, paper & scanning', '胶卷、相纸与扫描')}</button>
            <button type="button" aria-current={page === 'settings' ? 'page' : undefined} data-testid="tutorial-settings" onClick={() => { openTutorial('settings'); setQuery(''); }}><span>02</span>{tz('What the settings do', '这些设置做什么')}</button>
            <button type="button" aria-current={shortcuts ? 'page' : undefined} data-testid="tutorial-shortcuts" onClick={() => { openTutorial('shortcuts'); setQuery(''); }}><span>03</span>{tz('Keyboard shortcuts', '快捷键速查')}</button>
            <p className="caption">{tz('Read offline. Source links open only when clicked.', '正文可离线阅读，点击资料链接才联网打开。')}</p>
          </nav>
          <div className="tutorial-reading" key={page}>
            <p id="tutorial-intro">{shortcuts ? tz('Find a key or an action. C crops in the editor and compares on the lighttable. Text fields keep their own shortcuts.', '可按键名或操作搜索。C 在精修中裁剪，在观片台中比较。输入框内优先使用文字编辑快捷键。') : page === 'materials' ? tz('Understand the materials, then compare with one variable at a time. These are bundled historical profiles, not a catalogue of currently sold products.', '先理解材料，再一次只改变一个变量。这里介绍软件收录的历史配置，不是现售产品目录。') : tz('Follow the image from RAW input to export. Similar control names can belong to different processing stages.', '按 RAW 输入到导出的顺序理解。名称相似的控制，可能位于完全不同的处理阶段。')}</p>
            <label className="tutorial-search"><span>{shortcuts ? tz('Find a shortcut', '查找快捷键') : tz('Find a material or setting', '查找材料或设置')} <small role="status">{count} {tz('entries', '项')}</small></span><input type="search" value={query} placeholder={shortcuts ? tz('e.g. Ctrl+Shift+F, loupe', '例如 Ctrl+Shift+F、放大镜') : tz('e.g. 5207, USM, highlights', '例如 5207、USM、高光')} data-testid="tutorial-search" onChange={e => setQuery(e.target.value)} /></label>
            <div className="tutorial-chapters" data-testid="tutorial-content">
              {chapters.map(chapter => <section key={chapter.id} data-guide-chapter={chapter.id}>
                <h3>{text(chapter.title)}</h3>
                {chapter.entries.map(e => e.keys
                  ? <div className="guide-key-row" key={e.name[0]}><span>{text(e.name)}</span>
                      <div>{e.keys.map(k => <kbd key={k}>{k.replace('ArrowLeft','←').replace('ArrowRight','→').replace('ArrowUp','↑').replace('ArrowDown','↓')}</kbd>)}</div>
                    </div>
                  : <details className="tutorial-entry" key={e.stockId ?? e.name[0]} open={query.trim() ? true : undefined}>
                      <summary>{text(e.name)}{e.meta && <small>{text(e.meta)}</small>}</summary><p>{text(e.text)}</p>
                    </details>)}
              </section>)}
              {!chapters.length && <p role="status">{tz('No matching entry. Try another name or clear the search.', '没有匹配条目，请换个名称或清空搜索。')}</p>}
            </div>
            {page === 'materials' && <section className="tutorial-sources"><h3>{tz('Material references', '材料资料来源')}</h3><p>{tz('Short original summaries based on the bundled catalogue, app behaviour and manufacturer documentation. Physical design descriptions do not guarantee an identical result for every input or lab.', '根据随附目录、应用实际行为及厂商资料编写的简要说明。实物设计特性不保证每种输入或暗房都得到相同结果。')}</p>
              {GUIDE_SOURCES.map(source => <a key={source.url} href={source.url} onClick={e => { e.preventDefault(); setLinkError(''); void platform().openUrl(source.url).catch(() => setLinkError(tz('Could not open the reference. Check your browser connection.', '无法打开资料，请检查浏览器连接。'))); }}>{source.title} ↗</a>)}
              {linkError && <p role="alert">{linkError}</p>}
            </section>}
          </div>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
