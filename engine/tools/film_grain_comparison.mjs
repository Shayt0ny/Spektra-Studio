// Turn the real desktop-view test dumps into a labelled 1:1 comparison.
// No image is rescaled. Run after spk_vulkan_grain_film <resources> <prefix>.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../../desktop/package.json', import.meta.url));
const { chromium } = require('@playwright/test');
const prefix = path.resolve(process.argv[2] ?? 'build/precision-fp64/film-grain');
const w = 769, h = 257;
function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) { crc ^= byte; for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  return (crc ^ 0xffffffff) >>> 0;
}
function png(data, width, height) {
  function chunk(type, bytes) {
    const name = Buffer.from(type), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(bytes.length); crc.writeUInt32BE(crc32(Buffer.concat([name, bytes])));
    return Buffer.concat([len, name, bytes, crc]);
  }
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(width); hdr.writeUInt32BE(height, 4); hdr[8] = 8; hdr[9] = 6;
  const rows = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) data.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',hdr),chunk('IDAT',zlib.deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
const chroma = process.argv.includes('--chroma');
const samples = (chroma ? ['standard', 'film-matched-before', 'film-matched'] : ['standard', 'film', 'film-matched']).map((model) => {
  const raw = fs.readFileSync(`${prefix}-${model}.rgba8`);
  if (raw.length !== w * h * 4) throw new Error(`Invalid ${model} view dump`);
  const image = png(raw, w, h);
  fs.writeFileSync(`${prefix}-${model}.png`, image);
  return image.toString('base64');
});
const match = JSON.parse(fs.readFileSync(`${prefix}-matched.json`, 'utf8'));
const browser = await chromium.launch({headless:true, executablePath:process.env.PW_CHROMIUM});
try {
  const page = await browser.newPage({viewport:{width:817,height:700},deviceScaleFactor:1});
  await page.setContent(`<style>body{margin:0;padding:24px;background:#202124;color:#eee;font:14px Arial}h1{font-size:19px;margin:0 0 10px}p{color:#bbc0c5;margin:0 0 18px}h2{font-size:14px;margin:18px 0 8px}img{display:block;width:769px;height:257px}</style>
  <h1>Portra 400 / Endura · real desktop output · 1:1 pixels</h1>
  <p>Synthetic scene-linear patches: shadow / middle grey / highlight.<br>${chroma ? 'Film before/after: same cached grain and amount; only chroma finishing changes.' : 'Same film, print, grain amount and output finish. Independent grain realizations.'}</p>
  <h2>Standard</h2><img src="data:image/png;base64,${samples[0]}">
  <h2>${chroma ? 'Film · previous chroma finish · same cached coating' : 'Film · experimental physical-coordinate clouds · amount 1.00'}</h2><img src="data:image/png;base64,${samples[1]}">
  <h2>Film · ${chroma ? 'reduced cloud chroma · same cached coating' : 'matched mid-grey luminance RMS'} · amount ${match.amount.toFixed(2)}</h2><img src="data:image/png;base64,${samples[2]}">`);
  await page.locator('img').last().waitFor();
  const output = `${prefix}-${chroma ? 'chroma-' : ''}comparison.png`;
  await page.screenshot({path:output,fullPage:true});
  console.log(output);
} finally { await browser.close(); }
