// keys.ts — the window's keyboard: Ctrl shortcuts (the menu's accelerators
// also land here in the browser build) and Capture One's single-key ones.
//
// AGENTS.md trap 32 / ARCHITECTURE §7.10: a single-key shortcut must never
// fire while a text field has focus. The single keys are therefore not menu
// accelerators at all (a GTK or Win32 accelerator would take the key before
// the field); they are handled here, behind `isTypingKey`, which hands
// characters, arrows and delete to a focused editable element. Ctrl/Alt
// combinations and Return/Enter/Esc/Tab are not typing keys.

import { makePair, setAdjustments, setGeometry, selectRelative, setOriginal, setTool, toggleCompare, undo, redo, zoomStep, zoomTo, zoomToFit, currentFitZoom, copySettings, pasteSettings, selectAllFrames, sessionStore, setPages } from '../state/session';
import { turned } from '@shared/geometry';
import { openDialog, openFolderDialog, openExport, restartHost } from './actions';
import { closeStudioLayer, toggleDrawer, toggleImmersive, useStudioLayout } from '../state/studioLayout';
import { settingsStore } from '../state/settings';
import { dropImportStore } from '../state/dropImport';
import { platform } from '../platform';
import { lighttableStore } from '../lighttable/review';
import { closeTutorial, tutorialStore } from '../state/tutorial';
import { setPhotoDecision } from '../lighttable/library';
import type { Decision } from '../lighttable/identity';
import { toggleClipping } from '../canvas/histogramTools';

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  target: EventTarget | null;
}

export function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName === 'INPUT') {
    const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
    return !['checkbox', 'radio', 'button', 'range', 'submit', 'reset', 'color', 'file'].includes(type);
  }
  return false;
}

/** The guard: true when the key belongs to a focused text field. */
export function isTypingKey(e: KeyLike): boolean {
  if (!isEditable(e.target)) return false;
  if (e.ctrlKey || e.metaKey) return false;
  if (['Enter', 'Escape', 'Tab'].includes(e.key)) return false;
  return true;
}

type Action = () => void;

/** The shortcut table. Keys are `[ctrl+][alt+][shift+]<key>` with `key` lower-cased. */
export function shortcutTable(): Record<string, Action> {
  const geo = (fn: Parameters<typeof setGeometry>[0]) => () => setGeometry(fn);
  const flag = (decision: Decision) => () => {
    const s = sessionStore.getState(), file = s.frames.find(f => f.path === s.selection);
    if (file && !s.batchExporting) void setPhotoDecision(file, decision);
  };
  return {
    // Ctrl (Cmd on a Mac keyboard) — also menu accelerators in the app.
    'ctrl+o': () => void openDialog(),
    'ctrl+shift+o': () => void openFolderDialog(),
    'ctrl+q': () => void import('@tauri-apps/api/window').then((w) => w.getCurrentWindow().close()),
    'ctrl+e': openExport,
    'ctrl+j': () => void makePair(),
    'ctrl+z': undo,
    'ctrl+shift+z': redo,
    'ctrl+y': redo,
    'ctrl+shift+c': copySettings,
    'ctrl+shift+v': () => void pasteSettings(),
    'ctrl+a': selectAllFrames,
    'ctrl+=': () => zoomStep(1, currentFitZoom),
    'ctrl++': () => zoomStep(1, currentFitZoom),
    'ctrl+-': () => zoomStep(-1, currentFitZoom),
    'ctrl+0': zoomToFit,
    'ctrl+b': () => {
      if (useStudioLayout.getState().immersive) return toggleDrawer('inspector');
      const s = settingsStore.getState();
      const c = !(s.leftCollapsed && s.rightCollapsed);
      s.set('leftCollapsed', c);
      s.set('rightCollapsed', c);
    },
    'ctrl+shift+f': () => {
      const layout = useStudioLayout.getState();
      if (layout.immersive) useStudioLayout.setState({ page: layout.page === 'photos' ? 'film' : 'photos' });
      else settingsStore.getState().set('filmstripCollapsed', !settingsStore.getState().filmstripCollapsed);
    },
    'ctrl+shift+b': () => setAdjustments((a) => ({ ...a, enabled: !a.enabled })),
    'ctrl+alt+[': geo((g) => turned(g, -1)),
    'ctrl+alt+]': geo((g) => turned(g, 1)),
    'ctrl+alt+r': () => void restartHost(),
    'ctrl+,': () => setPages({ settingsOpen: true }),
    f11: () => void platform().toggleFullscreen(),
    // Capture One's single keys.
    v: () => setTool('select'),
    h: () => setTool('hand'),
    c: () => setTool(sessionStore.getState().tool === 'crop' ? 'select' : 'crop'),
    y: toggleCompare,
    p: flag('keep'),
    x: flag('reject'),
    u: flag('unmarked'),
    j: () => toggleClipping(),
    ',': zoomToFit,
    '.': () => zoomTo(1),
    arrowleft: () => selectRelative(-1),
    arrowright: () => selectRelative(1),
    escape: () => {
      const s = sessionStore.getState();
      if (s.exportOpen && !s.batchExporting) setPages({ exportOpen: false });
      else if (s.settingsOpen) setPages({ settingsOpen: false });
      else if (s.aboutOpen) setPages({ aboutOpen: false });
      else if (s.tool === 'crop' || s.tool === 'neutral' || s.tool==='castNeutral' || s.pairPlacing) setTool('select');
      else if (!closeStudioLayer()) setOriginal(false);
    },
  };
}

export function chord(e: KeyLike): string {
  const k = e.key.toLowerCase();
  return (e.ctrlKey || e.metaKey ? 'ctrl+' : '') + (e.altKey ? 'alt+' : '') + (e.shiftKey && k.length > 1 ? 'shift+' : e.shiftKey && /[a-z]/.test(k) ? 'shift+' : '') + k;
}

/** Windows: WebView2 owns keyboard input; native menu entries remain clickable. */
export function webviewOwnsMenuKeys(userAgent = navigator.userAgent): boolean {
  return /Windows/i.test(userAgent);
}

export function installKeys(menuOwns: Set<string> = new Set()): () => void {
  const table = shortcutTable();
  let held = false;
  const releaseOriginal = () => {
    if (!held) return;
    held = false;
    setOriginal(false);
  };
  const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') releaseOriginal(); };
  const onKey = (e: KeyboardEvent) => {
    if(typeof document!=='undefined'&&document.querySelector('[data-photo-menu],[data-photo-dialog],[data-update-notice]'))return;
    if (tutorialStore.getState().open) { if (e.key === 'Escape') closeTutorial(); return; }
    if (lighttableStore.getState().open) return;
    if (dropImportStore.getState().open) return;
    if (isTypingKey(e)) return;
    // The native menu's accelerators: the menu runs them, not this handler.
    if (menuOwns.has(chord(e))) return;
    // Pages over the editor take only their own keys (and Escape).
    const s = sessionStore.getState();
    const c = chord(e);
    if (s.hostState.phase === 'choosing' && c !== 'ctrl+q' && c !== 'f11') return;
    if ((s.exportOpen || s.settingsOpen || s.aboutOpen) && c !== 'escape' && !c.startsWith('ctrl+')) return;
    if (s.batchExporting && c !== 'f11') return;
    if (e.code === 'Space') {
      const node = e.target as HTMLElement | null;
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.altKey || e.metaKey || !s.selection || s.rawEditing ||
          node?.closest?.('input, select, button, textarea, a, [role=dialog], [role=menu], [role=button], [role=switch], summary')) return;
      e.preventDefault();
      // Releasing Space must not turn off the persistent Original view.
      if (!s.showingOriginal) {
        setOriginal(true);
        held = sessionStore.getState().showingOriginal;
      }
      return;
    }
    // Tab belongs to focus navigation inside controls. Only the canvas or
    // unfocused workspace takes it as a viewing shortcut.
    if (c === 'tab') {
      if (e.defaultPrevented || e.repeat || !s.selection || s.pair || isEditable(e.target)) return;
      const node = e.target as HTMLElement | null;
      if (node?.closest?.('input, select, button, textarea, a, [tabindex], [role=dialog], [role=menu]') &&
          !node.closest('[data-testid="immersive-switch"]')) return;
      e.preventDefault();
      toggleImmersive();
      return;
    }
    // Text editing shortcuts belong to the focused field, not the photograph.
    if (isEditable(e.target) && ['ctrl+a', 'ctrl+c', 'ctrl+v', 'ctrl+x', 'ctrl+z', 'ctrl+shift+z', 'ctrl+y'].includes(c)) return;
    const a = table[c];
    if (a) {
      e.preventDefault();
      a();
    }
  };
  window.addEventListener('keydown', onKey);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseOriginal);
  return () => {
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', releaseOriginal);
    releaseOriginal();
  };
}
