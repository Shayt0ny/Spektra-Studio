// SPDX-License-Identifier: GPL-3.0-or-later
// One vector master for the Studio UI, browser and desktop application.
// The installed Tauri CLI runs offline, with no ImageMagick/librsvg dependency.
// Keep multi-platform staging in build/; copy only desktop files into icons/.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const source = resolve(desktop, 'src/assets/spektra-mark.svg');
const out = resolve(desktop, 'src-tauri/icons');
const work = resolve(desktop, '../build/brand-icons');
mkdirSync(work, { recursive: true });
mkdirSync(out, { recursive: true });
const stage = mkdtempSync(join(work, 'desktop-'));
const cli = createRequire(import.meta.url).resolve('@tauri-apps/cli/tauri.js');
execFileSync(process.execPath, [cli, 'icon', source, '--output', stage], { cwd: desktop, stdio: 'pipe' });
const files = readdirSync(stage, { withFileTypes: true })
  .filter(entry => entry.isFile() && /\.(png|ico|icns)$/i.test(entry.name)).map(entry => entry.name).sort();
for (const required of ['32x32.png', '128x128.png', '128x128@2x.png', 'icon.png', 'icon.ico', 'icon.icns']) {
  if (!files.includes(required)) throw new Error(`Tauri did not generate ${required}; existing icons retained.`);
}
for (const file of files) copyFileSync(join(stage, file), join(out, file));
console.log(`Studio icons: ${files.length} desktop assets generated from src/assets/spektra-mark.svg`);
console.log(`Staged originals: ${stage}`);
