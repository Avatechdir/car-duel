// Тепловые карты из qa/out/botduel/data.json: где машинки проводят время (тепло) и где гибнут (точки).
// Запуск: node qa/browser/heatmap.mjs → qa/out/botduel/heatmap.png
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Аргументы: [data.json] [картинка.png] [колонок]; по умолчанию qa/out/botduel/.
const IN = process.argv[2] ?? fileURLToPath(new URL('../out/botduel/data.json', import.meta.url));
const OUT = process.argv[3] ?? fileURLToPath(new URL('../out/botduel/heatmap.png', import.meta.url));
const COLS = Number(process.argv[4] ?? 3);
const data = JSON.parse(readFileSync(IN));
const html = `<html><body style="margin:0;background:#fff;font:14px system-ui"><div id=w style="display:grid;grid-template-columns:repeat(${COLS},520px);gap:10px;padding:10px"></div>
<div style="padding:0 12px 10px;color:#333">Тепло: доля времени машинок в клетке 0.5 м (лог. шкала). Точки — где шлем проигравшего в момент гибели:
<b style=color:#d62728>●</b> удар шлемом о соперника, <b style=color:#1f77b4>●</b> вода, <b style=color:#9467bd>●</b> перевернул соперник / сам, <b style=color:#2ca02c>●</b> за экраном.
«Две площадки» приведены к виду «верхняя площадка слева».</div>
<script>
const data = ${JSON.stringify(data)};
const col = { 'удар шлемом о соперника': '#d62728', 'вода': '#1f77b4', 'перевернул соперник': '#9467bd', 'сам перевернулся': '#9467bd', 'за экраном': '#2ca02c' };
for (const [name, A] of Object.entries(data)) {
  const box = document.createElement('div'); box.innerHTML = '<b>' + name + '</b> · раундов ' + A.rounds.length; w.appendChild(box);
  const c = document.createElement('canvas'); const v = A.view, Wm = v.x1 - v.x0, Hm = v.y1 - v.y0, s = 520 / Wm;
  c.width = 520; c.height = Math.round(Hm * s); box.appendChild(c);
  const g = c.getContext('2d'); const X = (x) => (x - v.x0) * s, Y = (y) => (v.y1 - y) * s;
  g.fillStyle = '#eef3f7'; g.fillRect(0, 0, c.width, c.height);
  const max = Math.max(...Object.values(A.grid));
  for (const [k, n] of Object.entries(A.grid)) {
    const [i, j] = k.split(',').map(Number), t = Math.log(1 + n) / Math.log(1 + max);
    g.fillStyle = 'rgba(255,' + Math.round(200 - 200 * t) + ',0,' + (0.15 + 0.8 * t) + ')';
    g.fillRect(X(i * 0.5), Y((j + 1) * 0.5), 0.5 * s + 0.5, 0.5 * s + 0.5);
  }
  g.strokeStyle = '#333'; g.lineWidth = 1.5;
  for (const ch of A.chains) { g.beginPath(); ch.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y)))); g.closePath(); g.stroke(); }
  g.strokeStyle = '#1f77b4'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(0, Y(A.floorY - 2.2)); g.lineTo(520, Y(A.floorY - 2.2)); g.stroke(); g.setLineDash([]);
  for (const r of A.rounds) if (r.death) { g.fillStyle = col[r.death.end]; g.globalAlpha = 0.45; g.beginPath(); g.arc(X(r.death.x), Y(r.death.y), 2.5, 0, 7); g.fill(); g.globalAlpha = 1; }
}
</script></body></html>`;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
await p.setViewportSize({ width: COLS * 530 + 20, height: 900 });
await p.setContent(html);
await p.screenshot({ path: OUT, fullPage: true });
await b.close();
console.log(OUT);
