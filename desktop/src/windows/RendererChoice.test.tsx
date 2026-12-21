// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const fake = vi.hoisted(() => ({ state: { phase: 'choosing', preferred: 'off' }, choose: vi.fn() }));
vi.mock('../state/session', () => ({ useSession: (select: (s: unknown) => unknown) => select({ hostState: fake.state }) }));
vi.mock('./renderMode', () => ({ selectRenderer: fake.choose }));
vi.mock('../i18n', () => ({ tz: (s: string) => s }));
import { RendererChoice } from './RendererChoice';
let root: Root, div: HTMLDivElement;
beforeEach(() => {
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.clearAllMocks(); fake.state = { phase: 'choosing', preferred: 'off' }; fake.choose.mockResolvedValue(undefined);
  div = document.createElement('div'); document.body.append(div); root = createRoot(div);
});
afterEach(async () => { await act(async () => root.unmount()); div.remove(); vi.unstubAllGlobals(); });

it('requires a launch choice even with a last-used renderer and starts only the selected one', async () => {
  await act(async () => root.render(<RendererChoice />));
  expect(fake.choose).not.toHaveBeenCalled();
  const cpu = document.querySelector<HTMLButtonElement>('[data-testid="choose-cpu"]')!;
  expect(cpu.textContent).toContain('last used');
  expect(document.body.textContent).toContain('Slight colour differences');
  await act(async () => cpu.click());
  expect(fake.choose).toHaveBeenCalledExactlyOnceWith('off');
  expect(document.querySelector<HTMLButtonElement>('[data-testid="choose-gpu"]')!.disabled).toBe(true);
});

it('leaves the choice available when saving or starting is rejected', async () => {
  fake.choose.mockRejectedValue(new Error('Cannot save renderer'));
  await act(async () => root.render(<RendererChoice />));
  await act(async () => document.querySelector<HTMLButtonElement>('[data-testid="choose-gpu"]')!.click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('Cannot save renderer');
  expect(document.querySelector<HTMLButtonElement>('[data-testid="choose-cpu"]')!.disabled).toBe(false);
});

it('does not offer another startup choice once the renderer has started', async () => {
  fake.state.phase = 'ready';
  await act(async () => root.render(<RendererChoice />));
  expect(document.querySelector('[data-testid="renderer-choice"]')).toBeNull();
  expect(fake.choose).not.toHaveBeenCalled();
});
