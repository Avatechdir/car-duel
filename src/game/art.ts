// Рисование из фигур: вода. Мировые координаты в метрах, ось Y вверх; перевод в пиксели делает переданная функция tx.
import * as Phaser from 'phaser';
import type { Arena, V } from '../sim/arenas';
import type { Theme } from './gfx/themes';

type G = Phaser.GameObjects.Graphics;
type Tx = (p: V) => Phaser.Math.Vector2;

export const TEAM = {
  main: [0xe5484d, 0x3e8ef7],
  dark: [0x9e2a2f, 0x1f56a8],
  light: [0xff8a8c, 0x8fbcff],
};

// Две волны: дальняя позади машинок, ближняя прозрачная поверх них — утонувшее видно сквозь толщу.
const surface = (wy: number, x: number, t: number, near: boolean) => near
  ? wy + 0.09 * Math.sin(x * 1.1 + t * 1.9) + 0.045 * Math.sin(x * 2.7 - t * 2.6)
  : wy + 0.2 + 0.1 * Math.sin(x * 0.8 - t * 1.5) + 0.04 * Math.sin(x * 2.1 + t * 2.2);

export function drawWater(g: G, tx: Tx, wy: number, v: Arena['view'], t: number, H: number, th: Theme, near: boolean) {
  const x0 = v.x0 - 30, x1 = v.x1 + 30;
  if (tx({ x: 0, y: wy + 0.5 }).y > H) return;
  const line: Phaser.Math.Vector2[] = [];
  for (let x = x0; x <= x1; x += 0.35) line.push(tx({ x, y: surface(wy, x, t, near) }));
  const L = line[0].x, R = line[line.length - 1].x, base = tx({ x: 0, y: wy - 0.25 }).y, deep = tx({ x: 0, y: wy - 5 }).y;
  const [c0, c1] = [th.water, th.waterDeep], a0 = near ? 0.34 : 0.72, a1 = near ? 0.72 : 0.95;
  g.fillStyle(c0, a0).fillPoints([...line, new Phaser.Math.Vector2(R, base), new Phaser.Math.Vector2(L, base)], true);
  g.fillGradientStyle(c0, c0, c1, c1, a0, a0, a1, a1).fillRect(L, base, R - L, deep - base);
  if (deep < H) g.fillStyle(c1, a1).fillRect(L, deep, R - L, H - deep + 40);
  const s = tx({ x: 1, y: 0 }).x - tx({ x: 0, y: 0 }).x;
  if (!near) return void g.lineStyle(Math.max(1, 0.05 * s), th.foam, 0.35).strokePoints(line, false, false);
  // Гребень и короткие блики под поверхностью
  g.lineStyle(Math.max(1.5, 0.16 * s), th.foam, 0.16).strokePoints(line.map((p) => new Phaser.Math.Vector2(p.x, p.y + 0.09 * s)), false, false);
  g.lineStyle(Math.max(1.5, 0.055 * s), th.foam, 0.9).strokePoints(line, false, false);
  for (let i = 0; i < 26; i++) {
    const k = (i * 0.618) % 1, x = v.x0 + ((k * (v.x1 - v.x0) * 1.6 + t * (0.15 + 0.2 * k)) % ((v.x1 - v.x0) * 1.2)) - 2, d = 0.35 + ((i * 0.37) % 1) * 1.6;
    const p = tx({ x, y: surface(wy, x, t, true) - d }), l = (0.35 + 0.5 * k) * s * (0.6 + 0.4 * Math.sin(t * 1.3 + i));
    g.lineStyle(Math.max(1, 0.04 * s), th.foam, 0.26 * (1 - d / 2.2) * (0.6 + 0.4 * Math.sin(t * 1.7 + i * 2))).lineBetween(p.x - l, p.y, p.x + l, p.y);
  }
}
