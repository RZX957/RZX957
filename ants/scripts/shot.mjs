// Usage: [READY='window.__x'] node scripts/shot.mjs <url> <out.png> [width] [height] [waitMs] [scrollToSelector]
// Headless Chromium with SwiftShader WebGL. Prints console errors.
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, out, w = '1280', h = '800', wait = '1500', sel] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'load' });
// optional: READY='js expression' waits (up to 180s) for it to be truthy before the fixed wait
if (process.env.READY) await page.waitForFunction(process.env.READY, null, { timeout: 180000, polling: 500 });
if (sel) await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'start' }), sel);
await page.waitForTimeout(+wait);
await page.screenshot({ path: out });
await browser.close();
console.log('saved', out);
