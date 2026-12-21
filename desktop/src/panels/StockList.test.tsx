// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StockList, type StockRow } from './StockList';

import { sessionStore } from '../state/session';
import { host } from '../host/client';
import { StockCatalog } from '@shared/stocks';
import stocks from '../../../modern_UI/Spektrafilm/Spektrafilm/Resources/StockCatalog.json';
import { clearDisplayMemoryCache } from '../state/displayCache';
import * as previews from '../state/stylePreviews';
import type { HelloResult } from '@shared/protocol';

let root: Root, div: HTMLDivElement, visible: boolean;
const observers = new Set<ResizeObserverCallback>();
const rows: StockRow[] = Array.from({ length: 20 }, (_, i) => ({ id: `film-${i}`, name: `Film ${i}` }));
const rectangle = (top: number, height: number, width = 200) => ({
  x: 0, y: top, top, bottom: top + height, left: 0, right: width, width, height,
  toJSON: () => ({}),
});
const box = () => div.querySelector<HTMLDivElement>('[role=listbox]')!;
const resize = () => { for (const callback of observers) callback([], {} as ResizeObserver); };
async function render(values = rows) {
  await act(async () => root.render(<StockList rows={values} selected="film-19" onSelect={() => {}} testId="film-list" />));
}
beforeEach(() => {
  const storage=new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k),clear:()=>storage.clear()});
  visible = true; observers.clear();
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class {
    callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) { this.callback = callback; observers.add(callback); }
    observe() {}
    disconnect() { observers.delete(this.callback); }
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.classList.contains('stock-list')) return rectangle(100, visible ? 176 : 0, visible ? 200 : 0);
    if (this.hasAttribute('data-stock')) {
      const parent = this.parentElement!;
      const index = [...parent.children].indexOf(this);
      return rectangle(100 + index * 28 - parent.scrollTop, visible ? 28 : 0);
    }
    return rectangle(0, 0);
  });
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
});

it('pins a persisted favourite without selecting the material and removes it from the ordinary list',async()=>{
  const select=vi.fn();
  await act(async()=>root.render(<StockList rows={rows} selected="film-19" onSelect={select}/>));
  await act(async()=>div.querySelector<HTMLButtonElement>('[data-stock="film-10"] .material-favorite')!.click());
  expect(select).not.toHaveBeenCalled();
  expect(div.querySelectorAll('[data-stock="film-10"]')).toHaveLength(1);
  expect(div.querySelector('[data-stock]')?.getAttribute('data-stock')).toBe('film-10');
  expect(JSON.parse(localStorage.getItem('studio.materialFavorites.v1')!)).toEqual(['film-10']);
  await act(async()=>root.unmount());root=createRoot(div);
  await render();
  expect(div.querySelector('[data-stock]')?.getAttribute('data-stock')).toBe('film-10');
  await act(async()=>div.querySelector<HTMLButtonElement>('[data-stock="film-10"] .material-favorite')!.click());
  expect(div.querySelector('[data-stock]')?.getAttribute('data-stock')).toBe('film-0');
});
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('reveals the selection when an initially empty catalogue arrives', async () => {
  await render([]);
  expect(box().scrollTop).toBe(0);
  await render();
  expect(box().scrollTop).toBe(384);
});

it('reveals the selection after a kept-mounted resource page becomes visible again', async () => {
  await render();
  visible = false; await act(async () => resize());
  box().scrollTop = 0;
  visible = true; await act(async () => resize());
  expect(box().scrollTop).toBe(384);
});

it('preserves a user scroll across equivalent parent renders and repeated observer notifications', async () => {
  await render();
  await act(async () => resize());
  box().scrollTop = 70;
  await render(rows.map(row => ({ ...row })));
  await act(async () => resize());
  expect(box().scrollTop).toBe(70);
});

it('keeps an active search while the resource page is hidden and shown', async () => {
  await render();
  const input = div.querySelector<HTMLInputElement>('input[type=search]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Film 1');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  box().scrollTop = 20;
  visible = false; await act(async () => resize());
  visible = true; await act(async () => resize());
  expect(input.value).toBe('Film 1');
  expect(box().scrollTop).toBe(20);
});

it('starts only visible compatible tiles after settling, cancels on export and restores the cover toggle', async () => {
  vi.useFakeTimers();
  const initial = sessionStore.getState();
  const request = vi.spyOn(previews, 'requestStockPreview').mockImplementation(() => new Promise(() => {}));
  let update!: (ids: string[]) => void;
  const targets: HTMLElement[] = [];
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) {
      update = ids => callback(targets.map(target => ({ target, isIntersecting: ids.includes(target.dataset.stock!) } as unknown as IntersectionObserverEntry)), this as unknown as IntersectionObserver);
    }
    observe(target: HTMLElement) { targets.push(target); }
    disconnect() { targets.length = 0; }
  });
  try {
    sessionStore.setState({ selection: 'a.ARW', engineSession: 's', hello: { methods: ['render_style_preview'] } as HelloResult });
    await render(rows.map((r, i) => ({ ...r, disabled: i === 1 })));
    await act(async () => update(['film-0', 'film-1']));
    await act(async () => { await vi.advanceTimersByTimeAsync(140); });
    await act(async () => update(['film-1', 'film-2']));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(request).toHaveBeenCalledOnce();
    expect(request.mock.calls[0]![0]).toBe('film-2');
    await act(async () => sessionStore.setState({ exportOpen: true }));
    expect(request.mock.calls[0]![1].aborted).toBe(true);
    await act(async () => div.querySelector<HTMLButtonElement>('.stock-photo-toggle')!.click());
    expect(box().dataset.live).toBe('false');
    expect(targets).toHaveLength(0);
    expect(div.querySelector('canvas')).toBeNull();
  } finally {
    await act(async () => sessionStore.setState(initial, true));
    vi.useRealTimers();
  }
});

it('paints a real browser-shim response and restores the cover on toggle', async () => {
  vi.useFakeTimers();
  const initial = sessionStore.getState();
  const photo = await host().open('/mock/Roll 01/DSC_0001.NEF', {});
  const draw = vi.fn();
  vi.stubGlobal('ImageData', class {
    constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {}
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ putImageData: draw } as unknown as CanvasRenderingContext2D);
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private notify: IntersectionObserverCallback) {}
    observe(target: HTMLElement) {
      this.notify([{ target, isIntersecting: true } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    disconnect() {}
  });
  try {
    sessionStore.setState({ selection: '/mock/Roll 01/DSC_0001.NEF', engineSession: photo.session,
      catalog: new StockCatalog(stocks.stocks), hello: { methods: ['render_style_preview'] } as HelloResult });
    await render([{ id: 'kodak_ektar_100', name: 'Ektar', cover: 'cover.jpg' }]);
    expect(box().querySelector('img')).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    const canvas = box().querySelector('canvas')!;
    expect(draw).toHaveBeenCalledOnce();
    expect(canvas.hidden).toBe(false);
    expect(Math.max(canvas.width, canvas.height)).toBe(96);
    expect(box().querySelector('img')).toBeNull();
    await act(async () => div.querySelector<HTMLButtonElement>('.stock-photo-toggle')!.click());
    expect(box().querySelector('img.cover')).not.toBeNull();
    expect(box().querySelector('canvas')).toBeNull();
  } finally {
    await act(async () => sessionStore.setState(initial, true));
    clearDisplayMemoryCache();
    await host().close(photo.session);
    vi.useRealTimers();
  }
});
