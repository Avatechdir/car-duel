// Эффекты ударов по скиллу game-feel: несколько мелких откликов на одно событие, все возвращаются в покой.
// Три уровня: удар о землю или стену (пыль, лёгкая встряска), машинка о машинку (искры, вспышка-звезда,
// волна, сплющивание кузовов, встряска, короткий стоп-кадр), удар по шлему (крестик, осколки, вспышка, сильная встряска).
// Встряска двигает только картинку, физику не трогает.
import * as Phaser from 'phaser';
import type { V } from '../sim/arenas';

type G = Phaser.GameObjects.Graphics;
type Tx = (p: V) => Phaser.Math.Vector2;

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number }
interface Puff { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; color: number }
interface Ring { x: number; y: number; age: number; max: number; size: number }
interface Cross { car: number; age: number }

// Пороги силы удара в м/с по нормали [на глаз].
const BUMP_MIN = 3.5;
const IMPACT_MIN = 2;
const IMPACT_BIG = 7;

export class Effects {
  private sparks: Spark[] = [];
  private puffs: Puff[] = [];
  private rings: Ring[] = [];
  crosses: Cross[] = [];
  private trauma = 0;
  private t = 0;
  private flash = 0;
  private cooldown = [0, 0, 0]; // [машинка-машинка, пыль красного, пыль синего]
  squash = [0, 0]; // сплющивание кузова каждой машинки, 0..1

  reset() {
    this.sparks = [];
    this.puffs = [];
    this.rings = [];
    this.crosses = [];
    this.trauma = 0;
    this.flash = 0;
    this.squash = [0, 0];
  }

  private addTrauma(a: number) {
    this.trauma = Math.min(1, this.trauma + a);
  }

  // Машинка о землю или стену: облачко пыли, при сильном ударе лёгкая встряска.
  bump(car: number, x: number, y: number, strength: number) {
    if (strength < BUMP_MIN || this.cooldown[1 + car] > 0) return;
    this.cooldown[1 + car] = 0.12;
    const k = Math.min(1, (strength - BUMP_MIN) / 8);
    for (let i = 0; i < 5 + Math.round(k * 8); i++) {
      const a = Math.PI * (0.15 + 0.7 * Math.random()), v = 1 + 3 * k * Math.random();
      const life = 0.4 + Math.random() * 0.35;
      this.puffs.push({ x, y, vx: Math.cos(a) * v * (Math.random() < 0.5 ? -1 : 1), vy: Math.sin(a) * v * 0.6, r: 0.18 + 0.25 * Math.random() + 0.2 * k, life, max: life, color: 0xd9cbb0 });
    }
    this.squash[car] = Math.max(this.squash[car], 0.25 * k);
    if (k > 0.3) this.addTrauma(0.12 * k);
  }

  // Машинка о машинку. Возвращает длительность стоп-кадра (0 — без стоп-кадра).
  impact(x: number, y: number, strength: number, cars: number[]): number {
    if (strength < IMPACT_MIN || this.cooldown[0] > 0) return 0;
    this.cooldown[0] = 0.1;
    const k = Math.min(1, (strength - IMPACT_MIN) / (IMPACT_BIG + 3 - IMPACT_MIN));
    this.burst(x, y, 14 + Math.round(k * 30), 5 + 9 * k, [0xffffff, 0xfff3b0, 0xffc542, 0xff8a3d], 0.08 + 0.06 * k);
    this.rings.push({ x, y, age: 0, max: 0.3, size: 1.3 + 2 * k });
    for (const c of cars) this.squash[c] = Math.max(this.squash[c], 0.35 + 0.5 * k);
    this.addTrauma(0.25 + 0.45 * k);
    this.flash = Math.max(this.flash, 0.15 * k);
    return strength >= IMPACT_BIG ? 0.06 : 0;
  }

  headHit(car: number, x: number, y: number) {
    this.crosses.push({ car, age: 0 });
    this.burst(x, y, 40, 11, [0xffffff, 0xfff3b0, 0xffc542, 0xe02424], 0.12);
    this.rings.push({ x, y, age: 0, max: 0.4, size: 3 });
    this.addTrauma(0.85);
    this.flash = 0.55;
  }

  private burst(x: number, y: number, n: number, speed: number, colors: number[], size: number) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.85);
      const life = 0.25 + Math.random() * 0.35;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 2, life, max: life, color: colors[i % colors.length], size: size * (0.6 + Math.random() * 0.8) });
    }
  }

  // dt — реальное время: эффекты не замедляются вместе с физикой.
  update(dt: number) {
    this.t += dt;
    this.cooldown = this.cooldown.map((c) => Math.max(0, c - dt));
    for (const s of this.sparks) {
      s.life -= dt;
      s.vy -= 16 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const p of this.puffs) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 2.5 * dt;
      p.vy *= 1 - 2.5 * dt;
      p.r += 0.6 * dt;
    }
    this.puffs = this.puffs.filter((p) => p.life > 0);
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < r.max);
    for (const c of this.crosses) c.age += dt;
    this.trauma = Math.max(0, this.trauma - dt * 1.5);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.squash = this.squash.map((q) => Math.max(0, q - dt * 3));
  }

  // Плавная встряска: амплитуда = trauma², смещение по синусам, а не случайный шум каждый кадр.
  shakeOffset(): V {
    const s = this.trauma * this.trauma * 0.7;
    return { x: s * Math.sin(this.t * 47), y: s * Math.sin(this.t * 61 + 1.3) };
  }

  // Масштаб кузова по осям X/Y: сплющивание с отскоком назад (затухающая синусоида).
  squashScale(car: number): { sx: number; sy: number } {
    const q = this.squash[car];
    if (q <= 0) return { sx: 1, sy: 1 };
    const w = Math.sin((1 - q) * Math.PI * 3) * q * 0.3;
    return { sx: 1 + w, sy: 1 - w };
  }

  drawBack(g: G, tx: Tx, s: number) {
    for (const p of this.puffs) {
      const c = tx(p), a = p.life / p.max;
      g.fillStyle(p.color, 0.55 * a).fillCircle(c.x, c.y, p.r * s);
    }
  }

  drawFront(g: G, tx: Tx, s: number) {
    for (const r of this.rings) {
      const k = r.age / r.max, c = tx(r);
      g.lineStyle(Math.max(3, 0.3 * s * (1 - k)), 0xffffff, 0.95 * (1 - k)).strokeCircle(c.x, c.y, r.size * s * Phaser.Math.Easing.Cubic.Out(k));
      if (k < 0.35) { // звезда-вспышка в точке удара
        const star: Phaser.Math.Vector2[] = [];
        const R = r.size * 0.9 * s * (1 - k / 0.35), n = 8;
        for (let i = 0; i < n * 2; i++) {
          const a = (i / (n * 2)) * Math.PI * 2 + r.x, rr = i % 2 ? R * 0.4 : R;
          star.push(new Phaser.Math.Vector2(c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr));
        }
        g.fillStyle(0xfff6c8, 0.95).fillPoints(star, true);
      }
    }
    for (const p of this.sparks) {
      const a = p.life / p.max;
      const head = tx(p), tail = tx({ x: p.x - p.vx * 0.035, y: p.y - p.vy * 0.035 });
      g.lineStyle(Math.max(3, p.size * s), p.color, a).lineBetween(tail.x, tail.y, head.x, head.y);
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
