// Рисование из фигур: фон, арена, вода, машинки, эффекты. Мировые координаты в метрах, ось Y вверх;
// перевод в пиксели делает переданная функция tx.
import * as Phaser from 'phaser';
import { CAR } from '../sim/config';
import { helmetPoints, PartState } from '../sim/car';
import type { Arena, V } from '../sim/arenas';

type G = Phaser.GameObjects.Graphics;
type Tx = (p: V) => Phaser.Math.Vector2;
export type P = V;

export const TEAM = {
  main: [0xe5484d, 0x3e8ef7],
  dark: [0x9e2a2f, 0x1f56a8],
  light: [0xff8a8c, 0x8fbcff],
};

const rot = (p: P, a: number): P => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
const place = (pts: P[], st: { x: number; y: number; a: number }) => pts.map((q) => rot(q, st.a)).map((q) => ({ x: q.x + st.x, y: q.y + st.y }));

function roundedRect(cx: number, cy: number, w: number, h: number, r: number, seg = 3): P[] {
  const out: P[] = [];
  const c = [[w / 2 - r, -h / 2 + r, -90], [w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 90], [-w / 2 + r, -h / 2 + r, 180]];
  for (const [x, y, a0] of c) for (let i = 0; i <= seg; i++) {
    const a = ((a0 + (i / seg) * 90) * Math.PI) / 180;
    out.push({ x: cx + x + r * Math.cos(a), y: cy + y + r * Math.sin(a) });
  }
  return out;
}

function fill(g: G, tx: Tx, pts: P[], color: number, alpha = 1) {
  g.fillStyle(color, alpha);
  g.fillPoints(pts.map(tx), true);
}

function stroke(g: G, tx: Tx, pts: P[], width: number, color: number, alpha = 1, closed = true) {
  g.lineStyle(width, color, alpha);
  g.strokePoints(pts.map(tx), closed, closed);
}

// ---------- Фон ----------

export function drawBackground(g: G, W: number, H: number, t: number) {
  g.fillGradientStyle(0x7cc4ec, 0x7cc4ec, 0xdff2fb, 0xdff2fb, 1);
  g.fillRect(0, 0, W, H);
  // Облака: плоский низ, пухлый верх, лёгкая тень снизу. Медленно плывут, ниже счёта.
  const CLOUDS = [
    { x: 0.08, y: 0.24, k: 1.0, v: 0.004 }, { x: 0.42, y: 0.17, k: 0.75, v: 0.006 },
    { x: 0.7, y: 0.3, k: 1.15, v: 0.003 }, { x: 0.95, y: 0.2, k: 0.6, v: 0.005 },
  ];
  for (const c of CLOUDS) {
    const r = H * 0.045 * c.k, span = W + r * 8;
    const x = ((c.x * span + t * c.v * W) % span) - r * 4, y = H * c.y;
    const puffs = [[-1.6, 0, 0.75], [-0.6, -0.55, 1.0], [0.6, -0.35, 0.9], [1.5, 0, 0.7]];
    g.fillStyle(0xcfe3f1, 1);
    g.fillRoundedRect(x - r * 2.3, y - r * 0.2 + r * 0.12, r * 4.6, r * 0.95, r * 0.45);
    for (const [dx, dy, rr] of puffs) g.fillCircle(x + dx * r, y + dy * r + r * 0.12, rr * r);
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(x - r * 2.3, y - r * 0.2, r * 4.6, r * 0.9, r * 0.45);
    for (const [dx, dy, rr] of puffs) g.fillCircle(x + dx * r, y + dy * r, rr * r);
  }
  // Два слоя холмов
  const hills = (base: number, amp: number, freq: number, phase: number, color: number) => {
    const pts: Phaser.Math.Vector2[] = [new Phaser.Math.Vector2(0, H)];
    for (let x = 0; x <= W + 20; x += 20) pts.push(new Phaser.Math.Vector2(x, H * base - amp * H * (0.5 + 0.5 * Math.sin(x * freq / W + phase))));
    pts.push(new Phaser.Math.Vector2(W, H));
    g.fillStyle(color, 1).fillPoints(pts, true);
  };
  hills(0.62, 0.12, 7, 1.3, 0xb8dbe8);
  hills(0.72, 0.09, 11, 0.2, 0x9fcadb);
}

// ---------- Арена ----------

function signedArea(pts: P[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

// Линия, сдвинутая внутрь твёрдого на d метров (для каёмки по краю камня).
function inset(loop: P[], d: number, solidOutside: boolean): P[] {
  const ccw = signedArea(loop) > 0;
  const sign = (ccw ? 1 : -1) * (solidOutside ? -1 : 1); // левая нормаль у CCW смотрит внутрь контура
  return loop.map((p, i) => {
    const a = loop[(i - 1 + loop.length) % loop.length], b = loop[(i + 1) % loop.length];
    let nx = -(b.y - a.y), ny = b.x - a.x;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    return { x: p.x + nx * d * sign, y: p.y + ny * d * sign };
  });
}

const ROCK = 0x3a4256, ROCK_RIM = 0x6b7a99, ROCK_TOP = 0x8fd16a, OUTLINE = 0x1b1f2a;

export function drawArena(g: G, tx: Tx, arena: Arena, s: number) {
  for (const w of arena.walls) fill(g, tx, w, ROCK);
  for (const p of arena.props) fill(g, tx, p, ROCK);
  // Каёмка внутри камня и трава на верхних кромках.
  const loops = arena.chains.map((c, i) => ({ c, outside: i === 0 && arena.walls.length > 0 }));
  for (const { c, outside } of loops) {
    stroke(g, tx, inset(c, 0.22, outside), 0.44 * s, ROCK_RIM);
    // Трава: только на участках, где нормаль смотрит вверх (по ним ездят).
    const ins = inset(c, 0.12, outside);
    g.lineStyle(0.24 * s, ROCK_TOP, 1);
    for (let i = 0; i < c.length; i++) {
      const a = c[i], b = c[(i + 1) % c.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const im = { x: (ins[i].x + ins[(i + 1) % c.length].x) / 2, y: (ins[i].y + ins[(i + 1) % c.length].y) / 2 };
      if (mid.y - im.y > 0.08) { // твёрдое ниже края: это пол
        const p1 = tx(ins[i]), p2 = tx(ins[(i + 1) % c.length]);
        g.lineBetween(p1.x, p1.y, p2.x, p2.y);
      }
    }
    stroke(g, tx, c, Math.max(2, 0.08 * s), OUTLINE);
  }
}

export function drawSeesaw(g: G, tx: Tx, st: { x: number; y: number; a: number }, shape: P[], s: number) {
  const body = place(shape, st);
  fill(g, tx, place(shape.map((p) => ({ x: p.x + 0.08, y: p.y - 0.12 })), st), 0x000000, 0.2);
  fill(g, tx, body, 0xb07a45);
  const xs = shape.map((p) => p.x), top = Math.max(...shape.map((p) => p.y));
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  // Светлая доска сверху и поперечные планки
  fill(g, tx, place([{ x: x0 + 0.1, y: top - 0.05 }, { x: x1 - 0.1, y: top - 0.05 }, { x: x1 - 0.1, y: top - 0.22 }, { x: x0 + 0.1, y: top - 0.22 }], st), 0xd9a066);
  for (let i = 1; i < 6; i++) {
    const x = x0 + ((x1 - x0) * i) / 6;
    const [a, b] = place([{ x, y: top - 0.25 }, { x, y: top - 0.25 - 0.9 * (1 - Math.abs(x) / x1) }], st).map(tx);
    g.lineStyle(Math.max(1, 0.05 * s), 0x7a4f28).lineBetween(a.x, a.y, b.x, b.y);
  }
  stroke(g, tx, body, Math.max(2, 0.07 * s), OUTLINE);
  const c = tx(st);
  g.fillStyle(0x6b7280).fillCircle(c.x, c.y, 0.3 * s).fillStyle(0x2d3340).fillCircle(c.x, c.y, 0.14 * s);
}

export function drawDrum(g: G, tx: Tx, st: { x: number; y: number; a: number }, shape: P[], s: number) {
  const body = place(shape, st);
  fill(g, tx, place(shape.map((p) => ({ x: p.x + 0.1, y: p.y - 0.14 })), st), 0x000000, 0.2);
  fill(g, tx, body, 0x6b7a99);
  fill(g, tx, place(shape.map((p) => ({ x: p.x * 0.72, y: p.y * 0.72 })), st), 0x58657f);
  // Спицы: видно, как барабан крутится
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI;
    const r = Math.hypot(shape[0].x, shape[0].y) * 0.7;
    const [p1, p2] = place([{ x: Math.cos(a) * r, y: Math.sin(a) * r }, { x: -Math.cos(a) * r, y: -Math.sin(a) * r }], st).map(tx);
    g.lineStyle(Math.max(2, 0.12 * s), 0x3a4256).lineBetween(p1.x, p1.y, p2.x, p2.y);
  }
  stroke(g, tx, body, Math.max(2, 0.08 * s), OUTLINE);
  const c = tx(st);
  g.fillStyle(0x2d3340).fillCircle(c.x, c.y, 0.35 * s);
}

export function drawWater(g: G, tx: Tx, wy: number, v: Arena['view'], t: number, W: number, H: number) {
  const wave = (amp: number, k: number, sp: number, off: number) => {
    const pts: P[] = [];
    for (let x = v.x0 - 30; x <= v.x1 + 30; x += 0.4) pts.push({ x, y: wy + off + amp * Math.sin(x * k + t * sp) });
    return pts;
  };
  const back = wave(0.18, 0.9, -2.1, 0.12);
  const front = wave(0.14, 1.4, 2.8, 0);
  const bottom = (pts: P[]) => [...pts, { x: v.x1 + 30, y: wy - 80 }, { x: v.x0 - 30, y: wy - 80 }];
  fill(g, tx, bottom(back), 0x5fa8ef, 0.7);
  fill(g, tx, bottom(front), 0x2f7fd6, 0.85);
  const top = tx({ x: 0, y: wy });
  if (top.y < H) {
    g.fillGradientStyle(0x2f7fd6, 0x2f7fd6, 0x1a4f9c, 0x1a4f9c, 0.0, 0.0, 0.5, 0.5);
    g.fillRect(0, top.y + 6, W, H - top.y);
  }
  stroke(g, tx, front, 3, 0xe8f6ff, 0.9, false);
}

// ---------- Машинка ----------
// Кузов рисуется внутри коллайдера 3.2 × 0.83, шлем совпадает с коллайдером головы.

const HB = CAR.bodyW / 2, VB = CAR.bodyH / 2;
const BODY_SHAPE: P[] = [
  { x: -HB + 0.12, y: -VB }, { x: HB - 0.2, y: -VB }, { x: HB, y: -VB + 0.22 }, { x: HB, y: 0.02 },
  { x: HB - 0.12, y: 0.14 }, { x: 0.75, y: VB - 0.04 }, { x: 0.55, y: VB }, { x: -HB + 0.1, y: VB },
  { x: -HB, y: VB - 0.12 }, { x: -HB, y: -VB + 0.12 },
];
const mirror = (pts: P[], f: number) => pts.map((p) => ({ x: p.x * f, y: p.y }));

export function drawCarShadow(g: G, tx: Tx, parts: PartState[], f: number) {
  for (const p of parts) {
    const off = { x: p.x + 0.1, y: p.y - 0.14, a: p.a };
    if (p.kind === 'body') fill(g, tx, place(mirror(BODY_SHAPE, f), off), 0x000000, 0.18);
    if (p.kind === 'wheel') { const c = tx(off); g.fillStyle(0x000000, 0.18).fillCircle(c.x, c.y, CAR.wheelRadius * scaleOf(tx)); }
  }
}

function scaleOf(tx: Tx): number {
  return tx({ x: 1, y: 0 }).x - tx({ x: 0, y: 0 }).x;
}

export function drawCarBody(g: G, tx: Tx, ci: number, p: PartState, f: number) {
  const s = scaleOf(tx);
  const m = (pts: P[]) => place(mirror(pts, f), p);
  // Туловище и рука за рулём (за кузовом).
  const tx0 = CAR.headX, ty0 = VB + CAR.torsoH / 2 - 0.05;
  fill(g, tx, m(roundedRect(tx0, ty0, CAR.torsoW, CAR.torsoH + 0.1, 0.14)), TEAM.dark[ci]);
  fill(g, tx, m(roundedRect(tx0 + 0.06, ty0 + 0.05, CAR.torsoW * 0.45, CAR.torsoH * 0.7, 0.08)), TEAM.main[ci], 0.6);
  stroke(g, tx, m(roundedRect(tx0, ty0, CAR.torsoW, CAR.torsoH + 0.1, 0.14)), Math.max(1.5, 0.05 * s), OUTLINE);
  const arm = m([{ x: tx0 + 0.15, y: ty0 + 0.05 }, { x: 0.55, y: VB + 0.18 }]).map(tx);
  g.lineStyle(0.13 * s, TEAM.dark[ci]).lineBetween(arm[0].x, arm[0].y, arm[1].x, arm[1].y);
  const wheelSpot = tx(m([{ x: 0.6, y: VB + 0.18 }])[0]);
  g.fillStyle(0x2d3340).fillCircle(wheelSpot.x, wheelSpot.y, 0.09 * s);

  // Кузов: основа, тёмный низ, блик сверху, арки колёс, фары.
  fill(g, tx, m(BODY_SHAPE), TEAM.main[ci]);
  fill(g, tx, m([{ x: -HB, y: -VB + 0.12 }, { x: -HB + 0.12, y: -VB }, { x: HB - 0.2, y: -VB }, { x: HB, y: -VB + 0.22 }, { x: HB, y: -0.12 }, { x: -HB, y: -0.12 }]), TEAM.dark[ci]);
  fill(g, tx, m([{ x: -HB + 0.15, y: VB - 0.1 }, { x: 0.5, y: VB - 0.1 }, { x: 0.45, y: VB - 0.2 }, { x: -HB + 0.15, y: VB - 0.2 }]), 0xffffff, 0.35);
  for (const ax of [-CAR.wheelBase / 2, CAR.wheelBase / 2]) {
    const arch: P[] = [];
    for (let i = 0; i <= 10; i++) { const a = (Math.PI * i) / 10; arch.push({ x: ax + 0.6 * Math.cos(a), y: -VB + 0.42 * Math.sin(a) }); }
    fill(g, tx, m(arch), 0x1e2230);
  }
  fill(g, tx, m(roundedRect(HB - 0.13, -0.02, 0.18, 0.24, 0.06)), 0xffe48a);
  fill(g, tx, m(roundedRect(-HB + 0.08, 0.05, 0.1, 0.22, 0.04)), 0xff4d4d);
  fill(g, tx, m([{ x: -0.3, y: -0.05 }, { x: 0.3, y: -0.05 }, { x: 0.3, y: 0.0 }, { x: -0.3, y: 0.0 }]), 0x000000, 0.2); // ручка двери
  stroke(g, tx, m(BODY_SHAPE), Math.max(2, 0.07 * s), OUTLINE);
}

export function drawWheel(g: G, tx: Tx, p: PartState) {
  const s = scaleOf(tx), c = tx(p), r = CAR.wheelRadius * s;
  g.fillStyle(0x1f2228).fillCircle(c.x, c.y, r);
  // Протектор
  for (let i = 0; i < 10; i++) {
    const a = p.a + (i / 10) * Math.PI * 2;
    const q = tx({ x: p.x + Math.cos(a) * CAR.wheelRadius * 0.93, y: p.y + Math.sin(a) * CAR.wheelRadius * 0.93 });
    g.fillStyle(0x3a3f48).fillCircle(q.x, q.y, r * 0.1);
  }
  g.fillStyle(0xc9ced6).fillCircle(c.x, c.y, r * 0.55);
  g.fillStyle(0xe9edf2).fillCircle(c.x - r * 0.12, c.y - r * 0.12, r * 0.32);
  g.lineStyle(Math.max(1.5, r * 0.09), 0x6b7280);
  for (let i = 0; i < 3; i++) {
    const a = p.a + (i / 3) * Math.PI * 2;
    const q = tx({ x: p.x + Math.cos(a) * CAR.wheelRadius * 0.5, y: p.y + Math.sin(a) * CAR.wheelRadius * 0.5 });
    g.lineBetween(c.x, c.y, q.x, q.y);
  }
  g.fillStyle(0x2d3340).fillCircle(c.x, c.y, r * 0.16);
  g.lineStyle(Math.max(2, 0.06 * s), OUTLINE).strokeCircle(c.x, c.y, r);
}

const HELMET = helmetPoints();

export function drawHelmet(g: G, tx: Tx, ci: number, p: PartState, f: number) {
  const s = scaleOf(tx);
  const m = (pts: P[]) => place(mirror(pts, f), p);
  const hw = CAR.headW / 2, hh = CAR.headH / 2;
  fill(g, tx, m(HELMET), TEAM.main[ci]);
  fill(g, tx, m([{ x: -hw, y: -hh + 0.12 }, { x: -hw + 0.12, y: -hh }, { x: hw - 0.12, y: -hh }, { x: hw, y: -hh + 0.12 }, { x: hw, y: -0.08 }, { x: -hw, y: -0.08 }]), TEAM.dark[ci], 0.8);
  // Белая полоса через макушку
  fill(g, tx, m([{ x: -0.1, y: hh }, { x: 0.06, y: hh }, { x: 0.06, y: -hh + 0.02 }, { x: -0.1, y: -hh + 0.02 }]), 0xffffff, 0.85);
  // Визор спереди
  const visor = roundedRect(hw - 0.17, 0.03, 0.34, 0.27, 0.08);
  fill(g, tx, m(visor), 0x1b2433);
  fill(g, tx, m([{ x: hw - 0.25, y: 0.12 }, { x: hw - 0.08, y: 0.12 }, { x: hw - 0.12, y: 0.07 }, { x: hw - 0.25, y: 0.07 }]), 0xbfe6ff, 0.9);
  // Блик
  fill(g, tx, m(roundedRect(-0.16, hh - 0.1, 0.22, 0.07, 0.03)), 0xffffff, 0.55);
  stroke(g, tx, m(HELMET), Math.max(2, 0.06 * s), OUTLINE);
}

export const OUTLINE_COLOR = OUTLINE;
