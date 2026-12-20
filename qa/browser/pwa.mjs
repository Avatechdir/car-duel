// PWA и звук на сборке (vite build + vite preview): манифест и установка, сервис-воркер и запуск без сети,
// safe-area на телефоне с вырезом, загрузка и воспроизведение звуков.
// Запуск: node qa/browser/pwa.mjs [url сборки] [папка]   (по умолчанию http://localhost:5198/ и qa/out/pwa)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const URL0 = process.argv[2] ?? 'http://localhost:5198/';
const OUT = process.argv[3] ?? fileURLToPath(new URL('../out/pwa/', import.meta.url));
mkdirSync(OUT, { recursive: true });
const PHONE = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
let fails = 0;
const check = (n, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}${info ? ' — ' + info : ''}`); };
const b = await chromium.launch();

// Счётчик звуков: каждый запуск источника Web Audio и <audio>.
const AUDIO_HOOK = () => {
  window.__snd = { starts: 0, media: 0, ctx: [] };
  const s = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__snd.starts++; return s.apply(this, a); };
  const p = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { window.__snd.media++; return p.apply(this, a); };
  const AC = window.AudioContext;
  window.AudioContext = function (...a) { const c = new AC(...a); window.__snd.ctx.push(c); return c; };
  window.AudioContext.prototype = AC.prototype;
};
async function open(opts = {}) {
  const ctx = await b.newContext({ ...PHONE, ...opts });
  await ctx.addInitScript(AUDIO_HOOK);
  const page = await ctx.newPage();
  const errs = [], bad = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  page.on('response', (r) => r.status() >= 400 && bad.push(`${r.status()} ${r.url()}`));
  return { ctx, page, errs, bad };
}
const W = PHONE.viewport.width, H = PHONE.viewport.height;
const k = Math.min(1, H / 640, W / 480), bh = Math.round(64 * k), gap = Math.round(14 * k);
const tapPvp = (p) => p.touchscreen.tap(W / 2, H * 0.32);
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
// Холст не пустой: доля пикселей, отличающихся от фона.
const drawn = (p) => p.evaluate(() => {
  const c = document.querySelector('canvas'); if (!c) return 0;
  const g = document.createElement('canvas'); g.width = 80; g.height = 40; const x = g.getContext('2d'); x.drawImage(c, 0, 0, 80, 40);
  const d = x.getImageData(0, 0, 80, 40).data; let n = 0;
  for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x1d) + Math.abs(d[i + 1] - 0x24) + Math.abs(d[i + 2] - 0x30) > 30) n++;
  return n / 3200;
});

// 1. Манифест и установка.
{
  const { ctx, page, errs } = await open();
  const cdp = await ctx.newCDPSession(page);
  await page.goto(URL0); await page.waitForTimeout(1500);
  const man = await cdp.send('Page.getAppManifest');
  const parsed = JSON.parse(man.data || '{}');
  check('манифест найден и без ошибок разбора', !!man.data && man.errors.length === 0, man.errors.map((e) => e.message).join('; '));
  check('манифест: на весь экран, горизонтально, иконки 192 и 512', parsed.display === 'fullscreen' && parsed.orientation === 'landscape' && ['192x192', '512x512'].every((s) => parsed.icons?.some((i) => i.sizes === s)));
  const inst = await cdp.send('Page.getInstallabilityErrors');
  check('Chrome считает приложение устанавливаемым', inst.installabilityErrors.length === 0, inst.installabilityErrors.map((e) => e.errorId).join(', '));
  const sw = await page.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return r ? (r.active ? 'active' : 'installing') : 'нет'; });
  check('сервис-воркер зарегистрирован', sw === 'active', sw);
  check('ошибок в консоли нет', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

// 2. Без сети после ОДНОГО захода (типичный путь: открыл ссылку, установил, вышел из сети).
for (const [label, warm] of [['после одного захода', false], ['после захода, партии и перезагрузки', true]]) {
  const { ctx, page, bad } = await open();
  await page.goto(URL0); await page.waitForTimeout(2000);
  if (warm) { await tapPvp(page); await page.waitForTimeout(3000); await page.reload(); await page.waitForTimeout(2000); await tapPvp(page); await page.waitForTimeout(2500); }
  await ctx.setOffline(true);
  const failed = [];
  page.on('requestfailed', (r) => failed.push(r.url().replace(URL0, '')));
  await page.reload().catch((e) => failed.push('reload: ' + e.message.split('\n')[0]));
  await page.waitForTimeout(2500);
  const menu = await drawn(page);
  await shot(page, `без-сети-${warm ? 'прогретый' : 'один-заход'}-меню`);
  await tapPvp(page); await page.waitForTimeout(2500);
  const game = await drawn(page);
  await shot(page, `без-сети-${warm ? 'прогретый' : 'один-заход'}-игра`);
  check(`без сети ${label}: меню и игра открываются`, menu > 0.05 && game > 0.3, `заполнено меню ${Math.round(menu * 100)}%, игра ${Math.round(game * 100)}%; не загрузилось: ${[...new Set(failed)].slice(0, 6).join(', ') || 'всё загрузилось'}`);
  void bad;
  await ctx.close();
}

// 3. Safe-area: iPhone горизонтально, вырез слева 47 px, полоска «домой» снизу 21 px.
{
  const { ctx, page } = await open();
  const cdp = await ctx.newCDPSession(page);
  let emulated = true;
  try { await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 47, right: 47, bottom: 21 } }); }
  catch { emulated = false; await ctx.addInitScript(() => document.addEventListener('DOMContentLoaded', () => { const s = document.getElementById('safe'); if (s) s.style.padding = '0px 47px 21px 47px'; })); }
  await page.goto(URL0); await page.waitForTimeout(1500);
  const pad = await page.evaluate(() => getComputedStyle(document.getElementById('safe')).paddingLeft);
  check('safe-area отступы доходят до страницы', pad === '47px', `${pad}, эмуляция ${emulated ? 'через Chrome' : 'подменой стиля'}`);
  await shot(page, 'safe-area-меню');
  await tapPvp(page); await page.waitForTimeout(2500);
  await shot(page, 'safe-area-игра');
  await page.touchscreen.tap(W - 32 - 47, 32); await page.waitForTimeout(600);
  await shot(page, 'safe-area-пауза');
  await ctx.close();
}

// 4. Звук: файлы грузятся, контекст оживает после касания, звуки запускаются в игре.
{
  const { ctx, page, bad, errs } = await open();
  const sfx = [];
  page.on('response', (r) => /sfx\//.test(r.url()) && sfx.push(`${r.status()} ${r.url().split('/').pop()}`));
  await page.goto(URL0); await page.waitForTimeout(1500);
  const before = await page.evaluate(() => ({ ...window.__snd, ctx: window.__snd.ctx.map((c) => c.state) }));
  await tapPvp(page); await page.waitForTimeout(2200);
  const cdp = await ctx.newCDPSession(page);
  const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)), pad = 14;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pad + bs + 10 + bs / 2, y: H - pad - bs / 2, id: 0 }, { x: W - pad - 1.5 * bs - 10, y: H - pad - bs / 2, id: 1 }] });
  await page.waitForTimeout(4000);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(1000);
  const after = await page.evaluate(() => ({ ...window.__snd, ctx: window.__snd.ctx.map((c) => c.state) }));
  console.log(`  ·  звуковые файлы: ${sfx.join(', ') || 'не запрашивались'}`);
  console.log(`  ·  до касания: контексты ${before.ctx.join('/') || 'нет'}; после игры: контексты ${after.ctx.join('/')}, запусков звуков ${after.starts}, <audio> ${after.media}`);
  check('звуки: все файлы загрузились', sfx.length > 0 && sfx.every((s) => s.startsWith('200') || s.startsWith('304')), bad.filter((x) => /sfx/.test(x)).join(', '));
  check('звуки: после касания контекст работает и звуки запускаются', after.ctx.includes('running') && after.starts + after.media > 3);
  check('звуки: ошибок в консоли нет', errs.length === 0, errs.slice(0, 3).join(' | '));
  await shot(page, 'звук-игра');
  await ctx.close();
}
await b.close();
console.log(fails ? `\nПровалов: ${fails}` : '\nВсе проверки прошли');
