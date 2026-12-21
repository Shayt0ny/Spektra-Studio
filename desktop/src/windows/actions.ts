// actions.ts — commands shared by the menu, the keys and the buttons.

import { dropImportStore, requestDropImport } from '../state/dropImport';
import { tz } from '../i18n';
import { platform } from '../platform';
import { host } from '../host/client';
import { flushSave, openPaths, pairComplete, sessionStore, setPages } from '../state/session';

export async function openDialog() { return openFilesDialog(); }

export async function openFolderDialog() {
  if (sessionStore.getState().batchExporting || dropImportStore.getState().open) return;
  const dir = await platform().pickFolder(tz('Open a folder of photographs', '打开照片文件夹'));
  if (!dir || sessionStore.getState().batchExporting || dropImportStore.getState().open) return;
  // A folder may contain RAW/JPEG pairs. Use the same explicit selection and
  // confirmation as a drop before replacing the current editor selection.
  await requestDropImport([dir]);
}

export async function openFilesDialog() {
  if (sessionStore.getState().batchExporting || dropImportStore.getState().open) return;
  const files = await platform().pickFiles(tz('Open photographs', '打开照片'));
  if (!files.length || sessionStore.getState().batchExporting || dropImportStore.getState().open) return;
  // Explicitly picked files are the selection; a folder's RAW preference must
  // never silently discard a JPEG the photographer chose here.
  await openPaths(files);
}

export async function revealSettings() {
  const sel = sessionStore.getState().selection;
  if (!sel) return;
  await flushSave();
  try {
    await platform().reveal(await platform().sidecarPath(sel));
  } catch {
    const p = await platform().appPaths();
    await platform().reveal(p.sidecars);
  }
}

export async function restartHost() {
  await host().restart();
}

export function openExport() {
  if (sessionStore.getState().selection && pairComplete()) setPages({ exportOpen: true });
}
