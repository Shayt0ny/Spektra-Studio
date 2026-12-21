import { beforeEach, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  session: { batchExporting: false, selection: '/owned/current.tif' },
  drop: { open: false },
  pickFolder: vi.fn(async () => null as string | null),
  pickFiles: vi.fn(async () => [] as string[]),
  staged: vi.fn(async (_paths: string[]) => {}),
  openFolder: vi.fn(async (_path: string) => {}),
  openPaths: vi.fn(async (_paths: string[]) => {}),
}));
vi.mock('../state/dropImport', () => ({ dropImportStore: { getState: () => fake.drop }, requestDropImport: fake.staged }));
vi.mock('../platform', () => ({ platform: () => ({ pickFolder: fake.pickFolder, pickFiles: fake.pickFiles }) }));
vi.mock('../host/client', () => ({ host: () => ({}) }));
vi.mock('../state/session', () => ({ sessionStore: { getState: () => fake.session },
  openFolder: fake.openFolder, openPaths: fake.openPaths, flushSave: vi.fn(), pairComplete: vi.fn(), setPages: vi.fn() }));
import { openDialog, openFilesDialog, openFolderDialog } from './actions';

beforeEach(() => {
  vi.clearAllMocks();
  fake.session.batchExporting = false; fake.drop.open = false;
  fake.pickFolder.mockReset().mockResolvedValue(null);
  fake.pickFiles.mockReset().mockResolvedValue([]);
});

it('routes a selected folder through staging before applying the import filter', async () => {
  fake.pickFolder.mockResolvedValue('/owned/mixed-raw-jpeg');
  await openFolderDialog();
  expect(fake.staged).toHaveBeenCalledExactlyOnceWith(['/owned/mixed-raw-jpeg']);
  expect(fake.openFolder).not.toHaveBeenCalled();
  expect(fake.openPaths).not.toHaveBeenCalled();
});

it('opens explicitly selected files directly, including a JPEG selected while a folder filter may prefer RAW', async () => {
  fake.pickFiles.mockResolvedValue(['/owned/selected.JPG', '/owned/selected.NEF']);
  await openDialog();
  expect(fake.openPaths).toHaveBeenCalledExactlyOnceWith(['/owned/selected.JPG', '/owned/selected.NEF']);
  expect(fake.staged).not.toHaveBeenCalled();
  expect(fake.openFolder).not.toHaveBeenCalled();
});

it('leaves the current photo untouched when either native picker is cancelled', async () => {
  await openFolderDialog(); await openFilesDialog();
  expect(fake.staged).not.toHaveBeenCalled();
  expect(fake.openPaths).not.toHaveBeenCalled();
  expect(fake.openFolder).not.toHaveBeenCalled();
  expect(fake.session.selection).toBe('/owned/current.tif');
});

for (const kind of ['folder', 'files'] as const) for (const gate of ['batch', 'dialog'] as const) {
  it(`does not open the ${kind} picker while ${gate} owns the photo`, async () => {
    fake.session.batchExporting = gate === 'batch'; fake.drop.open = gate === 'dialog';
    await (kind === 'folder' ? openFolderDialog() : openFilesDialog());
    expect(fake.pickFolder).not.toHaveBeenCalled(); expect(fake.pickFiles).not.toHaveBeenCalled();
    expect(fake.staged).not.toHaveBeenCalled(); expect(fake.openPaths).not.toHaveBeenCalled();
  });
  it(`rejects a late ${kind} selection when ${gate} starts during the native picker`, async () => {
    let release!: () => void;
    if (kind === 'folder') fake.pickFolder.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve('/owned/new-folder'); }));
    else fake.pickFiles.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(['/owned/new.JPG']); }));
    const pending = kind === 'folder' ? openFolderDialog() : openFilesDialog();
    fake.session.batchExporting = gate === 'batch'; fake.drop.open = gate === 'dialog';
    release(); await pending;
    expect(fake.staged).not.toHaveBeenCalled(); expect(fake.openPaths).not.toHaveBeenCalled();
    expect(fake.openFolder).not.toHaveBeenCalled();
    expect(fake.session.selection).toBe('/owned/current.tif');
  });
}
