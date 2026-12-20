// Профиль JS-кадра: телефон горизонтально, вдвоём, CPU×4, 6 с случайных кнопок. Итог — самые дорогие функции по собственному времени.
// Запуск: node qa/browser/profile.mjs [url]
import { chromium } from 'playwright';
const URL = process.argv[2] ?? 'http://localhost:5199/';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.goto(URL); await p.waitForTimeout(800);
await p.touchscreen.tap(422, 390 * 0.45); await p.waitForTimeout(2000);
const cdp = await ctx.newCDPSession(p);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
await cdp.send('Profiler.start');
const keys = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'];
const t0 = Date.now();
while (Date.now() - t0 < 6000) { const k = keys[Math.floor(Math.random() * 4)]; await p.keyboard.down(k); await p.waitForTimeout(300); await p.keyboard.up(k); }
const { profile } = await cdp.send('Profiler.stop');
const dt = {}; const byFile = {};
const ids = new Map(profile.nodes.map((n) => [n.id, n]));
const self = new Map();
for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + profile.timeDeltas[i] / 1000);
let total = 0;
for (const [id, ms] of self) {
  const n = ids.get(id), cf = n.callFrame;
  const file = (cf.url.split('/').pop() || '(native)').replace(/\?.*/, '');
  const key = `${cf.functionName || '(anon)'} @ ${file}:${cf.lineNumber + 1}`;
  dt[key] = (dt[key] ?? 0) + ms; byFile[file] = (byFile[file] ?? 0) + ms; total += ms;
}
const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(100 * v / total).toFixed(1).padStart(5)}%  ${k}`).join('\n');
console.log('По файлам:\n' + top(byFile, 10) + '\n\nПо функциям:\n' + top(dt, 18));
await b.close();
