// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { StockCatalog } from '@shared/stocks';
import stocks from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import studies from '../../../engine/resources_research/catalog.json';
import { sessionStore } from '../state/session';
import { useStudioLayout } from '../state/studioLayout';
import { installKeys } from './keys';
import { FilmShelf } from './FilmShelf';

it('finds film codes and instant materials, moves focus and opens paper tools without editing', async () => {
  const initial = sessionStore.getState(), layout = useStudioLayout.getState();
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const div = document.body.appendChild(document.createElement('div'));
  const root = createRoot(div), uninstall = installKeys();
  const click = async (testId: string) => act(async () => div.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)!.click());
  const search = async (query: string) => act(async () => {
    const field = div.querySelector<HTMLInputElement>('[type=search]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, query);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  try {
    const sidecar = structuredClone(initial.sidecar);
    sidecar.params.filmStock = 'research_instax_mini';
    const catalog = new StockCatalog([...stocks.stocks, ...studies.stocks]);
    sessionStore.setState({catalog, selection: '/test.dng', sidecar});
    useStudioLayout.setState({immersive: true, drawer: null, page: 'film'});
    await act(async () => root.render(<FilmShelf />));
    await search('5207');
    expect(div.querySelectorAll('.shelf-tile')).toHaveLength(1);
    expect(div.querySelector<HTMLElement>('.shelf-tile')?.dataset.stock).toBe('kodak_vision3_250d');
    await search('拍立得');
    const choices = div.querySelectorAll<HTMLButtonElement>('.shelf-tile');
    expect(choices).toHaveLength(2);
    choices[0]!.focus();
    choices[0]!.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight', bubbles: true}));
    expect(document.activeElement).toBe(choices[1]);
    await click('shelf-paper');
    expect(div.textContent).toContain('46 × 62 mm');
    await click('shelf-instant');
    expect(useStudioLayout.getState().drawer).toBe('instant');
    expect(sessionStore.getState().sidecar).toBe(sidecar);
    expect(sessionStore.getState().selection).toBe('/test.dng');
  } finally {
    await act(async () => root.unmount());
    div.remove();
    uninstall();
    sessionStore.setState(initial, true);
    useStudioLayout.setState(layout, true);
    vi.unstubAllGlobals();
  }
});
