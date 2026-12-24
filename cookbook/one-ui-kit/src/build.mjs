// Renders the wallpapers and icons from the SVG sources. Run: node src/build.mjs
import { createRequire } from 'module'; import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.dirname(here);
const W = 1440, H = 3120, S = 2;                      // drawn at twice the size, then reduced
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: S });
for (const f of fs.readdirSync(here).filter(f => f.endsWith('.svg'))) {
  const svg = fs.readFileSync(path.join(here, f), 'utf8');
  await pg.setContent(`<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@800&display=block"><style>*{margin:0}body{background:#000}svg{display:block;width:${W}px;height:${H}px}</style>${svg}`);
  if (svg.includes('<text')) { const ok = await pg.evaluate(async () => { await document.fonts.load('800 30px "Barlow Condensed"'); await document.fonts.ready; return document.fonts.check('800 30px "Barlow Condensed"') && [...document.fonts].some(f => f.status === 'loaded'); }); if (!ok) throw new Error('title font did not load'); }
  await pg.screenshot({ path: path.join(here, '..', 'wallpapers', f.replace('.svg', '@2x.png')) });
  console.log(f);
}
const icons = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));
await pg.setViewportSize({ width: 256, height: 256 });
for (const [name, body, hot] of icons) {
  await pg.setContent(`<style>*{margin:0}html,body{background:transparent}</style><svg viewBox="0 0 62 62" width="256" height="256"><rect x="1" y="1" width="60" height="60" rx="21" fill="${hot ? '#E11D2E' : '#0A0405'}" stroke="${hot ? '#E11D2E' : '#5A1A22'}" stroke-width="1"/><g transform="translate(18 18) scale(1.0833)" fill="none" stroke="${hot ? '#fff' : '#FF4A5A'}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`);
  await pg.screenshot({ path: path.join(root, 'icons', name.toLowerCase() + '.png'), omitBackground: true });
}
console.log(icons.length, 'icons'); await b.close();
