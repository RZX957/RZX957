// node scripts/_multishot.mjs <url> <outPrefix> <js1> <js2> ...   (each js runs then a screenshot <outPrefix>_<i>.png)
import { createRequire } from 'module';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, prefix, ...steps] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${m.type()}]`, m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url);
for (let i = 0; i < 120; i++) { if (await page.evaluate(() => !!window.api)) break; await page.waitForTimeout(500); }
for (let i = 0; i < steps.length; i++) {
  await page.evaluate(steps[i]);
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${prefix}_${i}.png` });
  console.log('shot', i);
}
await browser.close();
