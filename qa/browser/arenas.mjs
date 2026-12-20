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
await p.mouse.click(640, H * 0.32); await p.waitForTimeout(500);
// Арену рисует сцена при старте, поэтому перезапускаем игру из меню, пока не соберём все арены.
const total = 6, shots = [], seen = new Set();
for (let tries = 0; seen.size < total && tries < 80; tries++) {
  if (tries) { await p.keyboard.press('Escape'); await p.waitForTimeout(100); await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.mouse.click(640, H * 0.32); }
  await p.waitForTimeout(200);
  const name = await p.evaluate(() => window.match.arena.name);
  if (seen.has(name)) continue;
  while ((await p.evaluate(() => window.match.phase)) !== 'play') await p.waitForTimeout(30);
  const f = `${dir}${name}.png`;
  await p.screenshot({ path: f });
  seen.add(name);
  shots.push([name, readFileSync(f).toString('base64')]);
}
const order = ['Купол', 'Две площадки', 'Горб', 'Качели над ямой', 'Остров-чаша', 'Два острова'];
shots.sort((x, y) => order.indexOf(x[0]) - order.indexOf(y[0]));
const names = shots.map((x) => x[0]);
const grid = await b.newPage({ viewport: { width: 1960, height: 900 } });
await grid.setContent(`<body style="margin:0;background:#1d2430;font:bold 26px system-ui;color:#fff"><div style="display:grid;grid-template-columns:repeat(3,640px);gap:12px;padding:12px">${
  shots.map(([n, d]) => `<div><div style="padding:6px 2px">${n}</div><img src="data:image/png;base64,${d}" width=640></div>`).join('')}</div></body>`);
await grid.screenshot({ path: `${dir}все-арены.png`, fullPage: true });
await b.close();
console.log(names.join(', '));
