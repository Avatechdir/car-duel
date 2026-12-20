// Скриншоты всех арен (обе машинки на старте) и сетка из них с подписями.
// Запуск: node qa/browser/arenas.mjs [url] → qa/out/arenas/*.png и qa/out/arenas/все-арены.png
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const PAGE = process.argv[2] ?? 'http://localhost:5199/';
const dir = fileURLToPath(new URL('../out/arenas/', import.meta.url));
mkdirSync(dir, { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
await p.goto(PAGE); await p.waitForTimeout(800);
const H = 720, k = Math.min(1, H / 640, 1280 / 480);
// Каждую арену выбираем в меню «Арена» (сетка в 3 колонки), затем «Вдвоём» → «Старт». Раскладка повторяет MenuScene при 1280×720.
const NAMES = JSON.parse(process.argv[3] ?? '[]'); // имена арен по порядку buildArenas(); без списка — первые 19
const total = NAMES.length || 19, shots = [];
const click = async (x, y, ms = 250) => { await p.mouse.click(x, y); await p.waitForTimeout(ms); };
for (let i = 0; i < total; i++) {
  if (i) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
  await click(640, H * 0.32 + 2 * 78); // «Арена: …»
  await click(640 + (((i + 1) % 3) - 1) * 270, H * 0.22 + Math.floor((i + 1) / 3) * 54); // пункт арены (0 — «Все арены»)
  await click(640, H * 0.32); // «Вдвоём»
  await click(640, 412, 400); // «Старт»
  for (let t = 0; t < 100 && (await p.evaluate(() => window.match?.phase)) !== 'play'; t++) await p.waitForTimeout(50);
  const name = await p.evaluate(() => window.match.arena.name);
  const f = `${dir}${String(i + 1).padStart(2, '0')}-${name}.png`;
  await p.screenshot({ path: f });
  shots.push([name, readFileSync(f).toString('base64')]);
}
const names = shots.map((x) => x[0]);
if (NAMES.length && names.join() !== NAMES.join()) console.log('ВНИМАНИЕ: порядок не совпал со списком');
const grid = await b.newPage({ viewport: { width: 2620, height: 900 } });
await grid.setContent(`<body style="margin:0;background:#1d2430;font:bold 26px system-ui;color:#fff"><div style="display:grid;grid-template-columns:repeat(4,640px);gap:12px;padding:12px">${
  shots.map(([n, d]) => `<div><div style="padding:6px 2px">${n}</div><img src="data:image/png;base64,${d}" width=640></div>`).join('')}</div></body>`);
await grid.screenshot({ path: `${dir}все-арены.png`, fullPage: true });
await b.close();
console.log(names.join(', '));
