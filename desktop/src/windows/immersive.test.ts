// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { sessionStore } from '../state/session';
import { useStudioLayout, toggleDrawer } from '../state/studioLayout';
import { settingsStore } from '../state/settings';
import { installKeys } from './keys';

it('switches with plain Tab without editing, stealing focus traversal, or changing rail preferences', () => {
  const before = sessionStore.getState(), prefs = settingsStore.getState();
  const release = installKeys();
  const key = (key: string, target: HTMLElement = document.body, options: KeyboardEventInit = {}) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }));
  const focus = document.body.appendChild(document.createElement('div'));
  const layout = useStudioLayout.getState;
  try {
    sessionStore.setState({ selection: null });
    expect(key('Tab')).toBe(true);
    sessionStore.setState({ selection: '/a.raw' });
    for (const tag of ['input', 'button', 'textarea', 'select', 'a']) {
      expect(key('Tab', focus.appendChild(document.createElement(tag)))).toBe(true);
    }
    expect(key('Tab', focus, { shiftKey: true })).toBe(true);
    expect(key('Tab', focus, { repeat: true })).toBe(true);
    expect(layout().immersive).toBe(false);
    expect(key('Tab')).toBe(false);
    expect(layout().immersive).toBe(true);
    toggleDrawer('history');
    key('Escape');
    expect(layout()).toMatchObject({ immersive: true, drawer: null });
    key('Escape');
    expect(layout().immersive).toBe(false);
    key('Tab');
    key('Tab');
    expect(layout().immersive).toBe(false);
    sessionStore.setState({ exportOpen: true });
    expect(key('Tab')).toBe(true);
    expect(sessionStore.getState().sidecar).toBe(before.sidecar);
    expect(settingsStore.getState()).toBe(prefs);
  } finally {
    focus.remove();
    release();
    sessionStore.setState(before);
    useStudioLayout.setState({ immersive: false, drawer: null });
  }
});

it('keeps the original button latched and leaves Space to modal controls', () => {
  const initial = sessionStore.getState();
  const remove = installKeys();
  const press = (node: HTMLElement, type: 'keydown' | 'keyup') =>
    node.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', cancelable: true, bubbles: true }));
  const dialog = document.body.appendChild(document.createElement('div'));
  dialog.setAttribute('role', 'dialog');
  try {
    sessionStore.setState({selection: 'test.jpg', showingOriginal: false});
    expect(press(dialog, 'keydown')).toBe(true);
    expect(sessionStore.getState().showingOriginal).toBe(false);
    expect(press(document.body, 'keydown')).toBe(false);
    expect(sessionStore.getState().showingOriginal).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(sessionStore.getState().showingOriginal).toBe(false);
    sessionStore.setState({showingOriginal: true});
    press(document.body, 'keydown');
    press(document.body, 'keyup');
    expect(sessionStore.getState().showingOriginal).toBe(true);
  } finally {
    dialog.remove();
    remove();
    sessionStore.setState(initial, true);
  }
});
