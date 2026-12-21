// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../i18n';
import { settingsStore } from '../state/settings';
import { browseDropFolders, closeDropImport, requestDropImport, selectDropPaths } from '../state/dropImport';
import { DropImportDialog } from './DropImportDialog';

const fake = vi.hoisted(() => ({ open: vi.fn(async () => {}), expand: vi.fn(), list: vi.fn(), batch: false }));
vi.mock('../state/session', () => ({ openPaths: fake.open, useSession: (select: (s: { batchExporting: boolean }) => unknown) => select({ batchExporting: fake.batch }) }));
vi.mock('../lighttable/review', () => ({ lighttableStore: { getState: () => ({ open: false }) } }));
vi.mock('../platform', () => ({ dirName: () => '/owned', platform: () => ({ expandPaths: fake.expand, listImages: fake.list }) }));
const entry = (name: string) => ({ path: `/owned/${name}`, name, size: 1, mtime_ms: 1 });
const mixed = [entry('first.NEF'), entry('companion.JPG'), entry('second.CR3')];
let root: Root, container: HTMLDivElement;

beforeEach(async () => {
  vi.clearAllMocks(); fake.batch = false;
  fake.expand.mockResolvedValue(mixed); fake.list.mockResolvedValue(mixed);
  setLanguage('english'); settingsStore.setState({ importRawOnly: false }); closeDropImport();
  vi.stubGlobal('React', React); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
  await act(async () => { await requestDropImport(['/owned']); root.render(<DropImportDialog />); });
});
afterEach(async () => { await act(async () => { closeDropImport(); root.unmount(); }); container.remove(); vi.unstubAllGlobals(); });
const button = (id: string) => document.querySelector<HTMLButtonElement>(`[data-testid=${id}]`)!;
async function format(value: string) {
  const select = document.querySelector<HTMLSelectElement>('[data-testid=drop-import-format]')!;
  expect(select).not.toBeNull();
  await act(async () => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
}

it('imports only selected RAW paths in the chosen format, including selections outside the search', async () => {
  await format('raw');
  const search = document.querySelector<HTMLInputElement>('[data-testid=drop-import-search]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'first');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(document.querySelectorAll('.drop-import-file')).toHaveLength(1);
  expect(button('drop-import-confirm').textContent).toContain('Import 2 photographs');
  await act(async () => button('drop-import-confirm').click());
  expect(fake.open).toHaveBeenCalledExactlyOnceWith(['/owned/first.NEF', '/owned/second.CR3']);
});

it('retains the all-format selections when switching back and does not import before confirmation', async () => {
  await format('raw');
  expect(document.querySelectorAll('.drop-import-file')).toHaveLength(2);
  expect(document.querySelector('[data-testid=drop-import-excluded]')?.textContent).toContain('1');
  await format('all');
  expect(document.querySelectorAll('.drop-import-file input:checked')).toHaveLength(3);
  expect(button('drop-import-confirm').textContent).toContain('Import 3 photographs');
  expect(fake.open).not.toHaveBeenCalled();
});

it('shows an empty RAW scope and disables import, then applies the same scope to folder results', async () => {
  await act(async () => {
    closeDropImport(); fake.expand.mockResolvedValue([entry('only.JPG')]);
    await requestDropImport(['/owned']);
  });
  await format('raw');
  expect(document.querySelector('[data-testid=drop-import-empty]')?.textContent).toContain('No RAW photographs');
  expect(button('drop-import-confirm').disabled).toBe(true);
  await act(async () => { fake.list.mockResolvedValue([entry('only.JPG'), entry('new.ARW')]); await browseDropFolders(); });
  expect(document.querySelectorAll('.drop-import-file')).toHaveLength(1);
  expect(document.querySelector('.drop-import-file')?.textContent).toContain('new.ARW');
  expect(button('drop-import-confirm').disabled).toBe(true);
  await act(async () => selectDropPaths(['/owned/new.ARW'], true));
  await act(async () => button('drop-import-confirm').click());
  expect(fake.open).toHaveBeenCalledExactlyOnceWith(['/owned/new.ARW']);
});
