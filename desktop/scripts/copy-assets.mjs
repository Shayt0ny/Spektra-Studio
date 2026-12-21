// copy-assets.mjs — the macOS app's data the interface reads, copied into
// `public/assets/` (generated, gitignored) before `vite` runs:
//   StockCatalog.json, the film covers, the licence texts.
// One source of truth: edit them under modern_UI/, not here.

import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '../../modern_UI/Spektrafilm/Spektrafilm/Resources');
const out = resolve(here, '../public/assets');
mkdirSync(out, { recursive: true });
const ordinary = JSON.parse(readFileSync(resolve(app, 'StockCatalog.json'), 'utf8'));
const studies = JSON.parse(readFileSync(resolve(here, '../../engine/resources_research/catalog.json'), 'utf8'));
writeFileSync(resolve(out, 'StockCatalog.json'), JSON.stringify({ stocks: [...ordinary.stocks, ...studies.stocks] }));
cpSync(resolve(app, 'FilmCovers'), resolve(out, 'FilmCovers'), { recursive: true });
mkdirSync(resolve(out, 'licenses'), { recursive: true });
for (const f of readdirSync(resolve(app, 'Licenses'))) {
  if (f.endsWith('.txt')) cpSync(resolve(app, 'Licenses', f), resolve(out, 'licenses', f));
}
cpSync(resolve(here, '../../engine/third_party/RawTherapee-NOTICE.txt'), resolve(out, 'licenses/RawTherapee-NOTICE.txt'));
for(const file of ['Mesa-CPU-NOTICE.txt','LLVM-CPU-LICENSE.txt'])cpSync(resolve(here,'../../engine/third_party',file),resolve(out,'licenses',file));
cpSync(resolve(here, '../../engine/third_party/nikon_he/NOTICE.txt'), resolve(out, 'licenses/Nikon-HE-NOTICE.txt'));
cpSync(resolve(here, '../../license/Photo-All-NOTICE.txt'), resolve(out, 'licenses/Photo-All-NOTICE.txt'));
cpSync(resolve(here, '../../engine/resources_research/NOTICE.md'), resolve(out, 'licenses/Research-materials-NOTICE.txt'));
cpSync(resolve(here, '../../engine/resources_product/Upstream-profiles-20261122-NOTICE.md'),resolve(out,'licenses/Upstream-profiles-20261122-NOTICE.txt'));
cpSync(resolve(here, '../../engine/resources/minilab/README.md'),resolve(out,'licenses/Minilab-NOTICE.txt'));
console.log('assets: copied to public/assets');
