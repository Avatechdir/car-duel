// Эффекты ударов по скиллу game-feel: несколько мелких откликов на одно событие, все возвращаются в покой.
// Три уровня: удар о землю или стену (пыль, лёгкая встряска), машинка о машинку (искры, осколки краски, дым, вспышка света,
// волна, сплющивание кузовов, встряска, короткий стоп-кадр), удар по шлему (крестик, осколки визора, вспышка, сильная встряска).
// Плюс пыль из-под буксующих колёс и брызги при падении в воду.
// Встряска двигает только картинку, физику не трогает.
import * as Phaser from 'phaser';
import type { V } from '../sim/arenas';
import type { Stamps } from './gfx/stamps';

type G = Phaser.GameObjects.Graphics;
type Tx = (p: V) => Phaser.Math.Vector2;

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number }
interface Puff { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number; color: number; rot: number; spin: number; grow: number }
interface Shard { x: number; y: number; vx: number; vy: number; life: number; max: number; color: number; size: number; rot: number; spin: number; drop: boolean }
interface Ring { x: number; y: number; age: number; max: number; size: number; rays: number }
interface Cross { car: number; age: number }

// Пороги силы удара в м/с по нормали [на глаз].
const BUMP_MIN = 3.5;
const IMPACT_MIN = 2;
const IMPACT_BIG = 7;

export class Effects {
  private sparks: Spark[] = [];
  private puffs: Puff[] = [];
  private rings: Ring[] = [];
  private shards: Shard[] = [];
  water = -99; // уровень воды: брызги исчезают, вернувшись в неё
  dust = 0xd9cbb0; // цвет пыли арены
  paint = [0xcf2417, 0x1c55d4]; // цвет осколков каждой машинки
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
    this.shards = [];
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
      this.puff(x, y, Math.cos(a) * v * (Math.random() < 0.5 ? -1 : 1), Math.sin(a) * v * 0.6, 0.3 + 0.3 * Math.random() + 0.25 * k, life * 1.5, this.dust, 1.1);
    }
    if (k > 0.25) this.debris(x, y, Math.round(8 * k), 3 + 4 * k, [this.dust, 0x4a4238], 0.07);
    this.squash[car] = Math.max(this.squash[car], 0.25 * k);
    if (k > 0.3) this.addTrauma(0.12 * k);
  }

  // Машинка о машинку. Возвращает длительность стоп-кадра (0 — без стоп-кадра).
  impact(x: number, y: number, strength: number, cars: number[]): number {
    if (strength < IMPACT_MIN || this.cooldown[0] > 0) return 0;
    this.cooldown[0] = 0.1;
    const k = Math.min(1, (strength - IMPACT_MIN) / (IMPACT_BIG + 3 - IMPACT_MIN));
    this.burst(x, y, 14 + Math.round(k * 30), 5 + 9 * k, [0xffffff, 0xfff3b0, 0xffc542, 0xff8a3d], 0.08 + 0.06 * k);
    this.debris(x, y, 4 + Math.round(k * 16), 4 + 7 * k, [...cars.map((c) => this.paint[c]), 0x2a2c33, 0xb9bcc4], 0.09 + 0.07 * k);
    for (let i = 0; i < 3 + 7 * k; i++) this.puff(x, y, (Math.random() - 0.5) * 5 * k, 0.6 + Math.random() * 2, 0.35 + 0.4 * k * Math.random(), 0.7 + 0.6 * Math.random(), 0x8d8a90, 1.6);
    this.rings.push({ x, y, age: 0, max: 0.34, size: 1.4 + 2.4 * k, rays: 5 + Math.round(5 * k) });
    for (const c of cars) this.squash[c] = Math.max(this.squash[c], 0.35 + 0.5 * k);
    this.addTrauma(0.25 + 0.45 * k);
    this.flash = Math.max(this.flash, 0.15 * k);
    return strength >= IMPACT_BIG ? 0.06 : 0;
  }

  headHit(car: number, x: number, y: number) {
    this.crosses.push({ car, age: 0 });
    this.burst(x, y, 40, 11, [0xffffff, 0xfff3b0, 0xffc542, 0xe02424], 0.12);
    this.debris(x, y, 22, 9, [0x1a2028, 0xcfe6f2, 0xffffff, this.paint[car]], 0.13);
    for (let i = 0; i < 10; i++) this.puff(x, y, (Math.random() - 0.5) * 6, 0.5 + Math.random() * 3, 0.5 + 0.4 * Math.random(), 1 + 0.5 * Math.random(), 0x9a969c, 1.9);
    this.rings.push({ x, y, age: 0, max: 0.5, size: 4.4, rays: 13 });
    this.addTrauma(0.85);
    this.flash = 0.55;
  }

  // Пыль из-под буксующего колеса: летит против вращения. slip — проскальзывание, м/с.
  skid(x: number, y: number, dir: number, slip: number, dt: number) {
    if (Math.random() > dt * Math.min(45, slip * 3)) return;
    this.puff(x, y, -dir * (1 + Math.random() * 2.2), 0.4 + Math.random() * 1.2, 0.16 + 0.16 * Math.random(), 0.45 + 0.35 * Math.random(), this.dust, 1.3);
    if (Math.random() < 0.35) this.debris(x, y, 1, 3.5, [this.dust, 0x4a4238], 0.05, -dir);
  }

  // Брызги при входе в воду.
  splash(x: number, y: number, speed: number, foam: number) {
    const k = Math.min(1, speed / 10);
    for (let i = 0; i < 12 + 26 * k; i++) {
      const a = Math.PI * (0.2 + 0.6 * Math.random()), v = (2.5 + 7 * k) * (0.4 + 0.6 * Math.random()), life = 0.5 + 0.5 * Math.random();
      this.shards.push({ x: x + (Math.random() - 0.5) * 0.8, y, vx: Math.cos(a) * v * 0.7, vy: Math.sin(a) * v, life, max: life, color: foam, size: 0.06 + 0.1 * Math.random(), rot: 0, spin: 0, drop: true });
    }
    for (let i = 0; i < 6; i++) this.puff(x + (Math.random() - 0.5), y, (Math.random() - 0.5) * 3, 1 + 2 * k * Math.random(), 0.3 + 0.2 * k, 0.5, foam, 1.4);
  }

  private puff(x: number, y: number, vx: number, vy: number, r: number, life: number, color: number, grow: number) {
    this.puffs.push({ x, y, vx, vy, r, life, max: life, color, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 1.5, grow });
  }

  private debris(x: number, y: number, n: number, speed: number, colors: number[], size: number, side = 0) {
    for (let i = 0; i < n; i++) {
      const a = side ? Math.PI / 2 - side * (0.4 + 0.7 * Math.random()) : Math.random() * Math.PI * 2, v = speed * (0.3 + 0.8 * Math.random()), life = 0.6 + 0.7 * Math.random();
      this.shards.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 2.5, life, max: life, color: colors[i % colors.length], size: size * (0.5 + Math.random()), rot: Math.random() * 6, spin: (Math.random() - 0.5) * 24, drop: false });
    }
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
      p.r += p.grow * dt * (0.3 + 0.7 * (p.life / p.max));
      p.rot += p.spin * dt;
    }
    this.puffs = this.puffs.filter((p) => p.life > 0);
    for (const s of this.shards) {
      s.life -= dt;
      s.vy -= 20 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.spin * dt;
    }
    this.shards = this.shards.filter((s) => s.life > 0 && !(s.drop && s.vy < 0 && s.y < this.water));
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

  drawBack(st: Stamps, tx: Tx, s: number) {
    for (const p of this.puffs) {
      const c = tx(p), a = p.life / p.max, d = p.r * 2.6 * s;
      st.put('smoke', c.x, c.y, d, d, p.rot, p.color, 0.8 * a * Math.min(1, (1 - a) * 8 + 0.3));
    }
  }

  drawFront(g: G, st: Stamps, tx: Tx, s: number) {
    for (const p of this.shards) {
      const c = tx(p), a = Math.min(1, (p.life / p.max) * 2.5), d = p.size * 2 * s;
      if (p.drop) st.put('drop', c.x, c.y, d, d * (1 + Math.min(1.2, Math.abs(p.vy) * 0.12)), Math.atan2(p.vx, p.vy), p.color, 0.85 * a);
      else st.put('shard', c.x, c.y, d, d * (0.45 + 0.55 * Math.abs(Math.cos(p.rot * 1.7))), p.rot, p.color, a);
    }
    for (const r of this.rings) {
      const k = r.age / r.max, c = tx(r), e = Phaser.Math.Easing.Cubic.Out(k), f = 1 - k;
      // Свет вспышки, лучи и расходящаяся волна
      const d = r.size * 4.2 * s * (0.75 + 0.25 * e);
      st.put('glow', c.x, c.y, d, d, 0, 0xffb45a, 0.8 * f * f * f, true);
      if (k < 0.3) st.put('glow', c.x, c.y, d * 0.4, d * 0.4, 0, 0xffffff, 1 - k / 0.3, true);
      for (let i = 0; i < r.rays; i++) {
        const q = (Math.sin(r.x * 91 + i * 47.3) * 43758.5) % 1, a = (i / r.rays) * Math.PI * 2 + q * 0.7, l = r.size * s * (0.8 + 0.9 * Math.abs(q)) * e, m = r.size * s * (0.25 + 0.75 * e);
        st.put('glow', c.x + Math.cos(a) * m, c.y + Math.sin(a) * m, l * 1.7, 0.34 * s * f, a, 0xffd690, f, true);
      }
      g.lineStyle(Math.max(1, 0.14 * s * f), 0xfff2d8, 0.65 * f).strokeCircle(c.x, c.y, r.size * s * e);
    }
    for (const p of this.sparks) {
      const q = p.life / p.max, a = q * Math.min(1, (1 - q) * 5 + 0.15), c = tx({ x: p.x - p.vx * 0.02, y: p.y - p.vy * 0.02 }), v = Math.hypot(p.vx, p.vy), rot = Math.atan2(-p.vy, p.vx);
      const l = (0.25 + v * 0.085) * s, w = p.size * 3.2 * s;
      st.put('glow', c.x, c.y, l * 1.5, w * 1.7, rot, p.color, a, true);
      st.put('glow', c.x, c.y, l, w * 0.7, rot, 0xffffff, a, true);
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
