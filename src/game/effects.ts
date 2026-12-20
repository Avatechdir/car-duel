// Эффекты ударов (скилл game-feel): искры и встряска при столкновении машинок,
// крестик над шлемом, вспышка и встряска при ударе по голове. Стоп-кадр делает Match (freeze).
import * as Phaser from 'phaser';
import type { V } from '../sim/arenas';

type G = Phaser.GameObjects.Graphics;
type Tx = (p: V) => Phaser.Math.Vector2;

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number }
interface Cross { car: number; age: number }

const IMPACT_MIN = 2.5; // м/с: слабее не искрим [на глаз]

export class Effects {
  private sparks: Spark[] = [];
  crosses: Cross[] = [];
  private shake = 0; // амплитуда в метрах
  private flash = 0;
  private cooldown = 0;

  reset() {
    this.sparks = [];
    this.crosses = [];
    this.shake = 0;
    this.flash = 0;
  }

  impact(x: number, y: number, strength: number) {
    if (strength < IMPACT_MIN || this.cooldown > 0) return;
    this.cooldown = 0.08;
    const k = Math.min(1, (strength - IMPACT_MIN) / 8);
    this.burst(x, y, 8 + Math.round(k * 14), 3 + 6 * k, [0xfff3b0, 0xffc542, 0xff8a3d]);
    this.shake = Math.max(this.shake, 0.08 + 0.22 * k);
  }

  headHit(car: number, x: number, y: number) {
    this.crosses.push({ car, age: 0 });
    this.burst(x, y, 26, 9, [0xffffff, 0xfff3b0, 0xffc542]);
    this.shake = 0.45;
    this.flash = 0.5;
  }

  private burst(x: number, y: number, n: number, speed: number, colors: number[]) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
      const life = 0.25 + Math.random() * 0.3;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 2, life, max: life, color: colors[i % colors.length], size: 0.06 + Math.random() * 0.06 });
    }
  }

  // dt — реальное время: эффекты не замедляются вместе с физикой, иначе крестик «тянется».
  update(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    for (const s of this.sparks) {
      s.life -= dt;
      s.vy -= 14 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const c of this.crosses) c.age += dt;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.flash = Math.max(0, this.flash - dt * 2.5);
  }

  shakeOffset(): V {
    if (this.shake <= 0) return { x: 0, y: 0 };
    return { x: (Math.random() * 2 - 1) * this.shake, y: (Math.random() * 2 - 1) * this.shake };
  }

  drawSparks(g: G, tx: Tx, s: number) {
    for (const p of this.sparks) {
      const a = p.life / p.max;
      const head = tx(p), tail = tx({ x: p.x - p.vx * 0.03, y: p.y - p.vy * 0.03 });
      g.lineStyle(Math.max(1.5, p.size * s), p.color, a).lineBetween(tail.x, tail.y, head.x, head.y);
    }
  }

  // Крестик над шлемом: выскакивает с перелётом масштаба и висит до конца раунда.
  drawCross(g: G, tx: Tx, s: number, at: V, age: number) {
    const t = Math.min(1, age / 0.18);
    const scale = t < 1 ? 1.35 * Phaser.Math.Easing.Back.Out(t) : 1;
    const size = 0.42 * scale * s;
    const c = tx({ x: at.x, y: at.y + 0.85 });
    const arms = [[-1, -1, 1, 1], [-1, 1, 1, -1]];
    for (const [w, color] of [[0.3, 0xffffff], [0.18, 0xe02424]] as const) {
      g.lineStyle(w * scale * s, color, 1);
      for (const [x1, y1, x2, y2] of arms) g.lineBetween(c.x + x1 * size, c.y + y1 * size, c.x + x2 * size, c.y + y2 * size);
      g.fillStyle(color, 1);
      for (const [x1, y1, x2, y2] of arms) {
        g.fillCircle(c.x + x1 * size, c.y + y1 * size, (w * scale * s) / 2);
        g.fillCircle(c.x + x2 * size, c.y + y2 * size, (w * scale * s) / 2);
      }
    }
  }

  drawFlash(g: G, W: number, H: number) {
    if (this.flash > 0) g.fillStyle(0xffffff, this.flash * 0.6).fillRect(0, 0, W, H);
  }
}
