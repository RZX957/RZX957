// Usage: node scripts/capture.mjs <url> <out.jpg> <hookName> [w] [h] [minFrames]
// Reads pixels straight from the WebGL canvas via window[hook].capture() — robust under SwiftShader load.
import { createRequire } from 'module'; import fs from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const [url, out, hook, w = '1280', h = '760', minFrames = '4'] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels')) console.log(`[${m.type()}]`, m.text().slice(0, 600)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.goto(url);
await p.waitForFunction(`window.${hook} && (window.${hook}.frames||0) > ${minFrames}`, null, { timeout: 280000, polling: 500 });
const data = await p.evaluate(`window.${hook}.capture()`);
fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'));
console.log('saved', out); await b.close();
