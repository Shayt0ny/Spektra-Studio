// User-selected preset files only; never use the photo decoder as a text reader.
import { invoke } from '@tauri-apps/api/core';
import { inTauri } from '../host/transport';
import { platform, baseName } from './index';
export const PRESET_BYTES = 8 * 1024 * 1024;
export interface PresetFile { name: string; text: string }
export async function choosePresetFiles(): Promise<PresetFile[]> {
  if (inTauri()) {
    const paths = await platform().pickFiles('Import style, .cube, .xmp or .lrtemplate');
    const files: PresetFile[] = [];
    for (const path of paths.slice(0, 32)) files.push({ name: baseName(path), text: await invoke<string>('preset_read_text', { path }) });
    return files;
  }
  return new Promise((resolve, reject) => {
    const input = document.createElement('input'); input.type = 'file'; input.multiple = true;
    input.accept = '.json,.cube,.xmp,.lrtemplate,.sprkpreset'; input.hidden = true; input.dataset.testid = 'style-file-input';
    const finish = () => input.remove();
    input.addEventListener('cancel', () => { finish(); resolve([]); }, { once: true });
    input.addEventListener('change', () => {
      void (async () => {
        const files = [...(input.files ?? [])].slice(0, 32), result: PresetFile[] = [];
        for (const file of files) {
          if (file.size > PRESET_BYTES) throw new Error(`${file.name}: file exceeds 8 MB`);
          result.push({ name: file.name, text: await file.text() });
        }
        return result;
      })().then(resolve, reject).finally(finish);
    }, { once: true });
    document.body.append(input); input.click();
  });
}
export async function savePresetText(name: string, text: string, extension = 'json', title = 'Save Spektra style'): Promise<boolean> {
  if (new TextEncoder().encode(text).byteLength > PRESET_BYTES) throw new Error('Preset exceeds 8 MB');
  if (inTauri()) {
    const path = await platform().pickSave(title, name, extension);
    if (!path) return false;
    await invoke('preset_write_text', { path, text }); return true;
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000); return true;
}
