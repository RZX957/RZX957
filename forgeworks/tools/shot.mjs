// Usage: node tools/shot.mjs <url-query> <out.png> [waitMs] [script.js]
// Serves dist/ via vite preview (must be running on :4173) and captures console errors.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let chromium; try { ({ chromium } = require('playwright')); } catch { ({ chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
import fs from 'fs';
const [,, query = '', out = 'shot.png', wait = '2500', scriptPath] = process.argv;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${m.type()}] ${m.text()}`.slice(0, 400)); });
page.on('pageerror', (e) => errors.push('[pageerror] ' + e.message));
await page.goto(`http://localhost:${process.env.PORT || 4173}/` + query);
await page.waitForTimeout(+wait);
if (scriptPath) {
  const code = fs.readFileSync(scriptPath, 'utf8');
  await page.evaluate(code).catch((e) => errors.push('[script] ' + e.message));
  await page.waitForTimeout(+(process.env.AFTER || 2000));
}
await page.screenshot({ path: out });
const fps = await page.evaluate(() => { const c = window.FORGEWORKS; return c ? { pr: c.engine.renderer.getPixelRatio(), calls: c.engine.renderer.info.render.calls, tris: c.engine.renderer.info.render.triangles } : null; });
console.log(JSON.stringify(fps));
console.log(errors.slice(0, 15).join('\n') || 'no errors');
await browser.close();
