// Прогон игры в headless Chromium: экраны, клавиатура, мультитач, конец партии и переигровка, FPS с замедленным CPU.
// Нужен запущенный dev-сервер (по умолчанию http://localhost:5199, другой адрес — первым аргументом).
// Запуск: node qa/browser/play.mjs [url]  → скриншоты и report.json в qa/out/<время>/
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL = process.argv[2] ?? 'http://localhost:5199/';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'out', new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-'));
mkdirSync(OUT, { recursive: true });

const VIEWS = {
  'телефон-горизонтально': { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
  'телефон-вертикально': { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
  'планшет': { viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true },
  'ноутбук-1280': { viewport: { width: 1280, height: 720 } },
  'ноутбук-1440': { viewport: { width: 1440, height: 900 } },
};

const results = [];
const errors = [];
function check(name, ok, info = '') {
  results.push({ name, ok, info });
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
}

const browser = await chromium.launch();

async function open(view, dsf = 2) {
  const ctx = await browser.newContext({ ...VIEWS[view], deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${view}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${view}: ${m.text()}`); });
  await page.goto(URL);
  await page.waitForTimeout(2500); // меню грузит спрайты машинок
  return { ctx, page };
}
const shot = (page, name) => page.screenshot({ path: join(OUT, name + '.png') });
const state = (page) => page.evaluate(() => {
  const m = window.match;
  if (!m) return null;
  return { phase: m.phase, score: [...m.score], inputs: [...m.inputs], arena: m.arena.name,
    cars: m.cars.map((c) => ({ x: c.body.getPosition().x, y: c.body.getPosition().y })), result: m.result };
});
// Раскладка меню повторяет MenuScene (main.ts): кнопки от H*0.32 с шагом bh+gap, масштаб k на маленьком экране.
function menuY(view, i) {
  const { width: W, height: H } = VIEWS[view].viewport;
  const k = Math.min(1, H / 640, W / 480), bh = Math.round(64 * k), gap = Math.round(14 * k);
  return H * 0.32 + i * (bh + gap);
}
async function tap(page, view, x, y) {
  if (VIEWS[view].hasTouch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  await page.waitForTimeout(300);
}
// Кнопка «Старт» на экране выбора машинки (раскладка MenuScene: ряд машинок у каждого игрока, против бота — один ряд).
async function tapStart(page, view, rows) {
  const { width: W, height: H } = VIEWS[view].viewport;
  const k = Math.min(1, H / 640, W / 480), bh = Math.round(64 * k);
  const cw = Math.min(150, (W - 40) / 5 - 8), chh = Math.round(Math.min(cw * 0.62, H * 0.19));
  const rowY = (r) => H * 0.26 + 18 * k + r * (chh + 40 * k);
  await tap(page, view, W / 2, rowY(rows - 1) + chh / 2 + 24 * k + bh / 2);
}
// which: 'pvp' | 'levels' | 'easy' | 'medium' | 'hard'. После выбора режима — экран машинок и «Старт».
async function tapMenu(page, view, which) {
  const W = VIEWS[view].viewport.width;
  if (which === 'pvp') { await tap(page, view, W / 2, menuY(view, 0)); return tapStart(page, view, 2); }
  await tap(page, view, W / 2, menuY(view, 1));
  if (which === 'levels') return;
  await tap(page, view, W / 2, menuY(view, ['easy', 'medium', 'hard'].indexOf(which)));
  await tapStart(page, view, 1);
}
async function toMenu(page) {
  await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
}
async function waitPhase(page, phase, ms = 6000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { const s = await state(page); if (s?.phase === phase) return true; await page.waitForTimeout(50); }
  return false;
}

// 1. Экраны: меню, игра вдвоём, игра против бота на каждом размере.
for (const view of Object.keys(VIEWS)) {
  const { ctx, page } = await open(view);
  await shot(page, `${view}-1-меню`);
  await tapMenu(page, view, 'pvp');
  const portrait = VIEWS[view].hasTouch && VIEWS[view].viewport.height > VIEWS[view].viewport.width;
  const started = await waitPhase(page, 'play');
  // В вертикальном положении на телефоне игра стоит и просит повернуть телефон — это ожидаемо.
  check(`${view}: из меню запускается игра вдвоём${portrait ? ' (вертикально: стоит на просьбе повернуть)' : ''}`, portrait ? !started : started);
  await page.waitForTimeout(600);
  await shot(page, `${view}-2-вдвоём`);
  await toMenu(page);
  await tapMenu(page, view, 'levels');
  await shot(page, `${view}-2б-уровни`);
  await tap(page, view, VIEWS[view].viewport.width / 2, menuY(view, 2));
  await tapStart(page, view, 1);
  { const ok = await waitPhase(page, 'play'); const lvl = await page.evaluate(() => window.match?.level);
    check(`${view}: из меню запускается игра с ботом (сложный)`, (portrait ? !ok : ok) && lvl === 'hard', `уровень ${lvl}`); }
  await page.waitForTimeout(1200);
  await shot(page, `${view}-3-бот`);
  await ctx.close();
}

// 2. Клавиатура (ноутбук): A/D — красный, ←/→ — синий; в режиме бота стрелки тоже красные.
{
  const { ctx, page } = await open('ноутбук-1440', 1);
  await tapMenu(page, 'ноутбук-1440', 'pvp');
  await waitPhase(page, 'play');
  for (const [key, car, want] of [['KeyD', 0, 1], ['KeyA', 0, -1], ['ArrowLeft', 1, -1], ['ArrowRight', 1, 1]]) {
    await page.keyboard.down(key);
    await page.waitForTimeout(150);
    const s = await state(page);
    await page.keyboard.up(key);
    await page.waitForTimeout(100);
    check(`клавиатура: ${key} → машинка ${car} направление ${want}`, s.inputs[car] === want && s.inputs[1 - car] === 0, `inputs ${s.inputs}`);
  }
  await page.keyboard.down('KeyD'); await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(150);
  const both = await state(page);
  await page.keyboard.up('KeyD'); await page.keyboard.up('ArrowLeft');
  check('клавиатура: оба игрока одновременно', both.inputs.join() === '1,-1', `inputs ${both.inputs}`);
  await toMenu(page);
  await tapMenu(page, 'ноутбук-1440', 'medium');
  await waitPhase(page, 'play');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(150);
  const b = await state(page);
  await page.keyboard.up('ArrowRight');
  check('режим бота: стрелка → управляет красным', b.inputs[0] === 1, `inputs ${b.inputs}`);
  await ctx.close();
}

// 3. Мультитач (телефон горизонтально): касания через CDP, несколько пальцев сразу.
{
  const view = 'телефон-горизонтально';
  const { ctx, page } = await open(view);
  const cdp = await ctx.newCDPSession(page);
  const { width: W, height: H } = VIEWS[view].viewport;
  await tapMenu(page, view, 'pvp');
  await waitPhase(page, 'play');
  // Координаты кнопок повторяют раскладку GameScene.layout().
  const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)), pad = 14, y = H - bs - pad + bs / 2;
  const btn = { rL: [pad + bs / 2, y], rR: [pad + bs + 10 + bs / 2, y], bL: [W - pad - 2 * bs - 10 + bs / 2, y], bR: [W - pad - bs / 2, y] };
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  async function hold(pts, label, want) {
    await waitPhase(page, 'play', 8000); // между проверками раунд мог кончиться: ждём следующий
    await touch('touchStart', pts);
    await page.waitForTimeout(200);
    const s = await state(page);
    if (label === 'shot') await shot(page, `${view}-4-мультитач`);
    await touch('touchEnd', []);
    await page.waitForTimeout(150);
    return s.inputs.join();
  }
  check('мультитач: красный › и синий ‹ одновременно', (await hold([btn.rR, btn.bL], 'shot')) === '1,-1');
  check('мультитач: синий › один', (await hold([btn.bR])) === '0,1');
  check('мультитач: красный ‹ и › вместе = 0', (await hold([btn.rL, btn.rR])) === '0,0');
  check('мультитач: четыре пальца', (await hold([btn.rL, btn.bR, [W / 2, H / 2], [W / 2, 40]])) === '-1,1');
  // Палец съехал с кнопки: направление должно сброситься.
  await touch('touchStart', [btn.rR]);
  await page.waitForTimeout(150);
  await touch('touchMove', [[W / 2, H / 2]]);
  await page.waitForTimeout(150);
  const slid = await state(page);
  await touch('touchEnd', []);
  check('мультитач: палец съехал с кнопки — газ отпущен', slid.inputs[0] === 0, `inputs ${slid.inputs}`);
  const after = (await state(page)).inputs.join();
  check('мультитач: после отпускания всех пальцев кнопки не залипают', after === '0,0', after);
  await ctx.close();
}

// 4. Конец партии и переигровка: счёт 4:0, синяя переворачивается, ждём экран победы, жмём пробел / тап.
for (const view of ['ноутбук-1440', 'телефон-горизонтально']) {
  const { ctx, page } = await open(view);
  await tapMenu(page, view, 'pvp');
  await waitPhase(page, 'play');
  await page.evaluate(() => {
    const m = window.match;
    m.score = [4, 0];
    const c = m.cars[1], p0 = c.body.getPosition(), cx = p0.x, cy = p0.y + 2.5;
    for (const b of [c.body, ...c.wheels, c.head]) {
      const p = b.getPosition();
      b.setTransform({ x: cx - (p.x - p0.x), y: cy - (p.y - p0.y) }, b.getAngle() + Math.PI);
      b.setLinearVelocity({ x: 0, y: 0 }); b.setAngularVelocity(0); b.setAwake(true);
    }
  });
  await page.waitForTimeout(700);
  await shot(page, `${view}-5-очко`);
  const over = await waitPhase(page, 'matchover', 8000);
  const s = await state(page);
  check(`${view}: на 5 очках партия кончается`, over && s.score.join() === '5,0', `фаза ${s.phase}, счёт ${s.score}`);
  await page.waitForTimeout(1000);
  await shot(page, `${view}-6-победа`);
  // Кнопка «Ещё раз» слева от центра на высоте 0.55 (GameScene.drawHud).
  { const { width: W, height: H } = VIEWS[view].viewport; const bw = Math.min(240, W * 0.4), bh = Math.max(48, Math.min(64, H * 0.12));
    await tap(page, view, W / 2 - bw / 2 - 8, H * 0.55 + bh / 2); }
  await page.waitForTimeout(500);
  const s2 = await state(page);
  check(`${view}: переигровка — счёт 0:0, новый отсчёт`, s2.score.join() === '0,0' && (s2.phase === 'countdown' || s2.phase === 'play'), `фаза ${s2.phase}, счёт ${s2.score}`);
  await shot(page, `${view}-7-переигровка`);
  await ctx.close();
}

// 5. Пауза и поворот телефона посреди раунда: время раунда должно стоять.
{
  const view = 'телефон-горизонтально';
  const { ctx, page } = await open(view);
  const { width: W, height: H } = VIEWS[view].viewport;
  const rt = () => page.evaluate(() => window.match.roundTime);
  await tapMenu(page, view, 'pvp');
  await waitPhase(page, 'play');
  await page.waitForTimeout(500);
  await tap(page, view, W - 32, 32); // кнопка II
  const t1 = await rt(); await page.waitForTimeout(1000); const t2 = await rt();
  check('пауза: кнопка II останавливает раунд', t1 > 0 && t2 === t1, `время ${t1.toFixed(2)} → ${t2.toFixed(2)}`);
  await shot(page, `${view}-8-пауза`);
  const bw = Math.min(240, W * 0.4), bh = Math.max(48, Math.min(64, H * 0.12));
  await tap(page, view, W / 2 - bw / 2 - 8, H * 0.55 + bh / 2); // «Продолжить»
  await page.waitForTimeout(500);
  check('пауза: «Продолжить» запускает время', (await rt()) > t2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const p1 = await rt(); await page.waitForTimeout(1000); const p2 = await rt();
  check('поворот в вертикаль: раунд стоит', p2 === p1, `время ${p1.toFixed(2)} → ${p2.toFixed(2)}`);
  await shot(page, 'поворот-в-вертикаль');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(600);
  check('поворот обратно: раунд идёт', (await rt()) > p2);
  await shot(page, 'поворот-обратно');
  await tap(page, view, W - 32, 32);
  await tap(page, view, W / 2 + 8 + bw / 2, H * 0.55 + bh / 2); // «Меню»
  await page.waitForTimeout(400);
  await shot(page, `${view}-9-из-паузы-в-меню`);
  await tapMenu(page, view, 'easy');
  check('из паузы в меню и обратно в игру (лёгкий)', (await waitPhase(page, 'play')) && (await page.evaluate(() => window.match.level)) === 'easy');
  await ctx.close();
}

// 6. FPS: телефон горизонтально, вдвоём, случайные кнопки 12 с, CPU замедлен в 1×, 4× и 6×.
for (const rate of [1, 4, 6]) {
  const view = 'телефон-горизонтально';
  const { ctx, page } = await open(view, 2);
  const cdp = await ctx.newCDPSession(page);
  await tapMenu(page, view, 'pvp');
  await waitPhase(page, 'play');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.evaluate(() => {
    window.__ft = [];
    let last = performance.now();
    const loop = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 100000) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  });
  const keys = ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'];
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    const k = keys[Math.floor(Math.random() * 4)];
    await page.keyboard.down(k); await page.waitForTimeout(150 + Math.random() * 400); await page.keyboard.up(k);
  }
  const ft = await page.evaluate(() => window.__ft.slice(5));
  ft.sort((a, b) => a - b);
  const avg = ft.reduce((a, b) => a + b, 0) / ft.length;
  const p95 = ft[Math.floor(ft.length * 0.95)], worst = ft[ft.length - 1];
  const fps = 1000 / avg;
  console.log(`  ·  CPU ×${rate}: средний FPS ${fps.toFixed(0)}, 95% кадров быстрее ${p95.toFixed(1)} мс, худший кадр ${worst.toFixed(0)} мс, кадров ${ft.length}`);
  results.push({ name: `FPS CPU×${rate}`, ok: fps >= 50, info: { fps, p95, worst } });
  await ctx.close();
}

check('ошибок в консоли нет', errors.length === 0, errors.slice(0, 5).join(' | '));
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ url: URL, results, errors }, null, 2));
console.log('\nСкриншоты и отчёт: ' + OUT);
await browser.close();
