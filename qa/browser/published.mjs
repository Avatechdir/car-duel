// Опубликованная версия на телефоне: загрузка, ошибки консоли, меню, игра, отклик сенсорных кнопок (по пикселям), FPS при CPU×4.
// Запуск: node qa/browser/published.mjs [url] [папка]
import { chromium } from 'playwright';
const URL = process.argv[2] ?? 'https://avatechdir.github.io/car-duel/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const views = { 'гориз': { width: 844, height: 390 }, 'верт': { width: 390, height: 844 } };
for (const [vn, vp] of Object.entries(views)) {
  const ctx = await b.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  const errs = [], failed = [];
  p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  p.on('requestfailed', (r) => failed.push(r.url()));
  const t0 = Date.now();
  const resp = await p.goto(URL, { waitUntil: 'load' });
  const loadMs = Date.now() - t0;
  await p.waitForTimeout(1000);
  await p.screenshot({ path: `${out}/опубл-${vn}-меню.png` });
  const W = vp.width, H = vp.height;
  await p.touchscreen.tap(W / 2, H * 0.45);
  await p.waitForTimeout(2200);
  await p.screenshot({ path: `${out}/опубл-${vn}-игра.png` });
  // Держим «›» красного 1.2 с и сравниваем кадры.
  const cdp = await ctx.newCDPSession(p);
  const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)), pad = 14;
  const x = pad + bs + 10 + bs / 2, y = H - pad - bs / 2;
  const before = await p.screenshot();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 0 }] });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/опубл-${vn}-газ.png` });
  const after = await p.screenshot();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const fps = await p.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 5000) requestAnimationFrame(f); else res(n / 5); }; requestAnimationFrame(f); }));
  console.log(`${vn}: HTTP ${resp.status()}, загрузка ${loadMs} мс, кадр изменился после газа: ${!before.equals(after)}, FPS при CPU×4: ${fps.toFixed(0)}, ошибок: ${errs.length} ${errs.slice(0, 3).join(' | ')}, не загрузилось: ${failed.join(', ') || 'всё'}`);
  await ctx.close();
}
await b.close();
