// Арена картинкой: фон и порода рисуются один раз на раунд ровно под плотность экрана, в кадре только показываются.
// Порода: плитка камня или бетона, темнеет вглубь, верхние грани освещены, нижние в тени.
import * as Phaser from 'phaser';
import type { Arena, Seesaw, V } from '../../sim/arenas';
import { arenaImage, themeOf, type Theme } from './themes';

type G2 = CanvasRenderingContext2D;
const canvas = (w: number, h: number): [HTMLCanvasElement, G2] => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return [c, c.getContext('2d')!];
};
// Повторяемая случайность: одна и та же арена всегда выглядит одинаково.
const random = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

export class ArenaView {
  theme!: Theme;
  private key = '';
  private arena: Arena | null = null;
  private bg: Phaser.GameObjects.Image;
  private rock: Phaser.GameObjects.Image;
  private saws: Phaser.GameObjects.Image[] = [];
  private pad = 0;

  constructor(private scene: Phaser.Scene) {
    this.bg = scene.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(-20);
    this.rock = scene.add.image(0, 0, '__WHITE').setOrigin(0).setDepth(7);
  }

  destroy() {
    for (const k of ['arena-bg', 'arena-rock', 'arena-saw-0', 'arena-saw-1']) if (this.scene.textures.exists(k)) this.scene.textures.remove(k);
  }

  private texture(im: Phaser.GameObjects.Image, key: string, c: HTMLCanvasElement) {
    im.setTexture('__WHITE');
    if (this.scene.textures.exists(key)) this.scene.textures.remove(key);
    this.scene.textures.addCanvas(key, c);
    im.setTexture(key);
  }

  // ox, oy — экранное место начала координат без встряски, s — единиц экрана на метр, d — плотность экрана.
  fit(arena: Arena, W: number, H: number, ox: number, oy: number, s: number, d: number) {
    const key = [W, H, ox, oy, s, d].join();
    if (this.arena === arena && this.key === key) return;
    this.arena = arena; this.key = key;
    this.theme = themeOf(arena.name);
    this.pad = Math.ceil(0.75 * s); // запас по краям на встряску
    const p = this.pad, w = (W + 2 * p) * d, h = (H + 2 * p) * d;
    const X = (v: V) => (ox + p + v.x * s) * d, Y = (v: V) => (oy + p - v.y * s) * d;
    const shape = solid(arena, X, Y, w, h);
    this.texture(this.bg, 'arena-bg', paintBack(this.theme, shape, w, h, s * d));
    this.texture(this.rock, 'arena-rock', paintRock(this.theme, arena, shape, X, Y, w, h, s * d));
    for (const im of [this.bg, this.rock]) im.setScale(1 / d);
    this.saws.forEach((o) => o.destroy());
    this.saws = arena.seesaws.map((sw, i) => {
      const drum = sw.kind === 'drum', im = this.scene.add.image(0, 0, '__WHITE').setDepth(drum ? -5 : 4);
      this.texture(im, `arena-saw-${i}`, drum ? paintDrum(sw, s * d) : paintPlank(sw, s * d));
      return im.setScale(1 / d).setOrigin(0.5);
    });
  }

  // Смещение встряски округляется до точки экрана, чтобы неподвижная порода не размывалась.
  place(dx: number, dy: number, d: number, seesaws: { x: number; y: number; a: number }[], tx: (p: V) => V) {
    const r = (v: number) => Math.round(v * d) / d;
    this.bg.setPosition(r(dx) - this.pad, r(dy) - this.pad);
    this.rock.setPosition(r(dx) - this.pad, r(dy) - this.pad);
    seesaws.forEach((st, i) => { const c = tx(st); this.saws[i]?.setPosition(c.x, c.y).setRotation(-st.a); });
  }
}

// Миниатюра арены для карточек и списка: та же отрисовка, что в матче, поэтому после правок карты не устаревает.
// Перед вызовом нужен loadArenaImages().
export function arenaThumb(arena: Arena, w: number, h: number): HTMLCanvasElement {
  const v = arena.view, s = Math.min(w / (v.x1 - v.x0), h / (v.y1 - v.y0)), t = themeOf(arena.name);
  const X = (p: V) => w / 2 + (p.x - (v.x0 + v.x1) / 2) * s, Y = (p: V) => h / 2 - (p.y - (v.y0 + v.y1) / 2) * s;
  const shape = solid(arena, X, Y, w, h), c = paintBack(t, shape, w, h, s), g = c.getContext('2d')!;
  const saw = (drum: boolean) => arena.seesaws.forEach((sw) => {
    if ((sw.kind === 'drum') !== drum) return;
    const im = drum ? paintDrum(sw, s) : paintPlank(sw, s);
    g.save();
    g.translate(X(sw), Y(sw));
    g.drawImage(im, -im.width / 2, -im.height / 2);
    g.restore();
  });
  saw(true);
  saw(false);
  g.drawImage(paintRock(t, arena, shape, X, Y, w, h, s), 0, 0);
  return c;
}

// Твёрдое одним контуром: рамка с вырезанной полостью и все полки. Полость обходится против рамки, полки — вместе с ней.
export function solid(arena: Arena, X: (v: V) => number, Y: (v: V) => number, w: number, h: number): Path2D {
  const path = new Path2D();
  const loop = (c: V[], hole: boolean) => {
    let area = 0;
    c.forEach((a, i) => { const b = c[(i + 1) % c.length]; area += a.x * b.y - b.x * a.y; });
    (area > 0 === hole ? c : [...c].reverse()).forEach((v, i) => (i ? path.lineTo(X(v), Y(v)) : path.moveTo(X(v), Y(v))));
    path.closePath();
  };
  if (arena.walls.length) { path.rect(-w, -h, w * 3, h * 3); loop(arena.chains[0], true); }
  for (const p of arena.props) {
    loop(p, false);
    // Бугор на дне чуть не доходит до пола: щель закрываем той же фигурой, опущенной ниже.
    if (arena.walls.length && Math.min(...p.map((v) => v.y)) < arena.floorY + 0.15) loop(p.map((v) => ({ x: v.x, y: v.y - 0.4 })), false);
  }
  return path;
}

function paintBack(t: Theme, shape: Path2D, w: number, h: number, u: number) {
  const [c, g] = canvas(w, h), im = arenaImage(t.bg), k = Math.max(w / im.width, h / im.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(im, (w - im.width * k) / 2, (h - im.height * k) / 2, im.width * k, im.height * k);
  // Тень породы на воздух за ней: отделяет передний план от фона.
  g.shadowColor = 'rgba(12,12,22,0.55)';
  for (const [blur, dy] of [[1.6, 0.5], [0.5, 0.2]]) {
    g.shadowBlur = blur * u;
    g.shadowOffsetY = dy * u;
    g.fillStyle = '#20202a';
    g.fill(shape);
  }
  return c;
}

export function paintRock(t: Theme, arena: Arena, shape: Path2D, X: (v: V) => number, Y: (v: V) => number, w: number, h: number, u: number) {
  const [c, g] = canvas(w, h), tile = arenaImage(t.tile);
  const pattern = (metres: number) => { const p = g.createPattern(tile, 'repeat')!; p.setTransform(new DOMMatrix().translate(X({ x: 0, y: 0 }), Y({ x: 0, y: 0 })).scale((metres * u) / tile.width)); return p; };
  g.fillStyle = pattern(t.tile === 'rock' ? 7 : 6);
  g.fill(shape);
  g.globalCompositeOperation = 'source-atop';
  const tint = (color: string, mode: GlobalCompositeOperation, alpha = 1) => { g.save(); g.globalCompositeOperation = mode; g.globalAlpha = alpha; g.fillStyle = color; g.clip(shape); g.fillRect(0, 0, w, h); g.restore(); };
  tint(shade(t.rock, 1.35), 'multiply');
  tint(shade(t.rock, 0.62), 'source-over', 0.4); // трещины мягче

  // Темнота в глубине: сплошная заливка, из которой у края вынута мягкая полоса.
  const [dc, dg] = canvas(w, h);
  dg.fillStyle = t.deep;
  dg.globalAlpha = 0.74;
  dg.fill(shape);
  dg.globalAlpha = 0.11;
  dg.globalCompositeOperation = 'destination-out';
  dg.lineJoin = 'round';
  for (let i = 1; i <= 26; i++) { dg.lineWidth = i * 0.3 * u; dg.stroke(shape); }
  g.drawImage(dc, 0, 0);

  // Грани по направлению: фигура минус она же со сдвигом даёт мягкий серп на гранях, смотрящих против сдвига.
  const [sc, sg] = canvas(w, h);
  const crescent = (dx: number, dy: number, fill: string | CanvasPattern) => {
    sg.globalCompositeOperation = 'source-over';
    sg.setTransform(1, 0, 0, 1, 0, 0);
    sg.clearRect(0, 0, w, h);
    sg.fillStyle = fill;
    sg.fill(shape);
    sg.globalCompositeOperation = 'destination-out';
    sg.translate(dx * u, dy * u);
    sg.fill(shape);
    sg.setTransform(1, 0, 0, 1, 0, 0);
    return sc;
  };
  const lay = (im: HTMLCanvasElement, alpha: number) => { g.globalAlpha = alpha; g.drawImage(im, 0, 0); g.globalAlpha = 1; };
  for (const k of [0.75, 0.5, 0.28, 0.12]) lay(crescent(0.12 * k, -k, '#07080e'), 0.15); // низ нависающих граней
  for (const k of [0.9, 0.6, 0.35]) lay(crescent(0.25 * k, 0.8 * k, '#fff2dc'), 0.15); // свет сверху

  // Кромка, по которой ездят: песок, ил или трава той же фактурой.
  const crust = (th: number, color: string, alpha: number) => {
    crescent(0, th, pattern(3));
    sg.globalCompositeOperation = 'source-atop';
    sg.globalAlpha = 0.62; sg.fillStyle = color; sg.fillRect(0, 0, w, h);
    sg.globalAlpha = 1;
    lay(sc, alpha);
  };
  lay(crescent(0, 0.42, '#0a0a10'), 0.35); // тень под кромкой
  crust(0.3, t.crust, 1);
  lay(crescent(0, 0.07, '#fff6e2'), 0.55); // светлая грань — линия, по которой читается дорога
  g.globalCompositeOperation = 'source-over';

  cover(g, t, arena, shape, X, Y, u);
  return c;
}

// Трава и камешки вдоль пола.
function cover(g: G2, t: Theme, arena: Arena, shape: Path2D, X: (v: V) => number, Y: (v: V) => number, u: number) {
  if (t.cover === 'none') return;
  const rnd = random(arena.name.length * 977 + 13);
  arena.chains.forEach((c, ci) => {
    let area = 0;
    c.forEach((a, i) => { const b = c[(i + 1) % c.length]; area += a.x * b.y - b.x * a.y; });
    const out = (area > 0 ? 1 : -1) * (ci === 0 && arena.walls.length ? -1 : 1);
    c.forEach((a, i) => {
      const b = c[(i + 1) % c.length], L = Math.hypot(b.x - a.x, b.y - a.y);
      if (!L) return;
      const nx = (out * (b.y - a.y)) / L, ny = (-out * (b.x - a.x)) / L; // наружу из твёрдого
      if (ny < 0.55) return;
      const n = L * (t.cover === 'grass' ? 16 : 2.4);
      for (let k = 0; k < n; k++) {
        if (k > n - 1 && rnd() > n % 1) break;
        const f = rnd(), x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f;
        if (g.isPointInPath(shape, X({ x: x + nx * 0.12, y }), Y({ x, y: y + ny * 0.12 }))) continue; // пол накрыт другой породой
        if (t.cover === 'grass') {
          const h = 0.08 + 0.13 * rnd() ** 2, lean = (rnd() - 0.5) * 0.14, sh = rnd();
          g.strokeStyle = sh < 0.35 ? shade(t.crust, 0.62) : sh < 0.75 ? t.crust : shade(t.crust, 1.25);
          g.lineWidth = Math.max(1, 0.028 * u);
          g.lineCap = 'round';
          g.beginPath();
          g.moveTo(X({ x: x - nx * 0.06, y }), Y({ x, y: y - ny * 0.06 }));
          g.quadraticCurveTo(X({ x: x + nx * h * 0.6, y }), Y({ x, y: y + ny * h * 0.6 }), X({ x: x + nx * h + lean, y }), Y({ x, y: y + ny * h }));
          g.stroke();
        } else {
          const r = 0.03 + 0.06 * rnd() ** 2, px = X({ x: x + nx * r * 0.3, y }), py = Y({ x, y: y + ny * r * 0.3 });
          g.fillStyle = shade(t.crust, 0.45);
          g.beginPath(); g.ellipse(px, py, r * 1.35 * u, r * u, 0, 0, 7); g.fill();
          g.fillStyle = shade(t.crust, 0.8 + 0.25 * rnd());
          g.beginPath(); g.ellipse(px - r * 0.18 * u, py - r * 0.22 * u, r * u, r * 0.68 * u, 0, 0, 7); g.fill();
        }
      }
    });
  });
}

const shade = (hex: string, k: number) => `rgb(${[1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).join()})`;

// Качели: клёпаная стальная балка с дощатым настилом. Картинка центрирована на оси.
function paintPlank(sw: Seesaw, u: number) {
  const R = Math.max(...sw.shape.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) + 0.4;
  const h0 = Math.max(...sw.shape.map((p) => Math.abs(p.y)), 0.5) + 0.4, w = Math.ceil(R * u) * 2, h = Math.ceil(h0 * u) * 2, [c, g] = canvas(w, h);
  const X = (x: number) => w / 2 + x * u, Y = (y: number) => h / 2 - y * u;
  const top = Math.max(...sw.shape.map((p) => p.y)), low = Math.min(...sw.shape.map((p) => p.y)), x0 = Math.min(...sw.shape.map((p) => p.x)), x1 = Math.max(...sw.shape.map((p) => p.x));
  const path = new Path2D();
  sw.shape.forEach((p, i) => (i ? path.lineTo(X(p.x), Y(p.y)) : path.moveTo(X(p.x), Y(p.y))));
  path.closePath();
  g.save();
  g.clip(path);
  const steel = g.createLinearGradient(0, Y(top), 0, Y(low));
  steel.addColorStop(0, '#d5d8de'); steel.addColorStop(0.4, '#a3a7ae'); steel.addColorStop(1, '#565a63');
  g.fillStyle = steel;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'multiply';
  const pt = g.createPattern(arenaImage('concrete'), 'repeat')!;
  pt.setTransform(new DOMMatrix().scale((5 * u) / 1024));
  g.fillStyle = pt; g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'source-over';
  const rnd = random(31);
  // Ржавые потёки
  for (let i = 0; i < 26; i++) {
    const x = X(x0 + rnd() * (x1 - x0)), y = Y(top - 0.25), l = (0.15 + rnd() * 0.6) * u, b = (0.03 + rnd() * 0.1) * u, gr = g.createLinearGradient(0, y, 0, y + l);
    gr.addColorStop(0, 'rgba(150,78,38,0.55)'); gr.addColorStop(1, 'rgba(150,78,38,0)');
    g.fillStyle = gr; g.fillRect(x, y, b, l);
  }
  // Рёбра жёсткости с заклёпками
  const n = Math.max(4, Math.round((x1 - x0) / 1.5));
  for (let i = 1; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / n;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(X(x) + 0.05 * u, 0, 0.05 * u, h);
    g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(X(x) - 0.05 * u, 0, 0.1 * u, h);
    for (const dx of [-0.17, 0.2]) rivet(g, X(x + dx), Y(top - 0.38), 0.045 * u);
  }
  // Настил
  const th = 0.24, plank = 0.9;
  for (let x = x0; x < x1; x += plank) {
    const k = 0.85 + 0.3 * rnd(), gr = g.createLinearGradient(0, Y(top), 0, Y(top - th));
    gr.addColorStop(0, shade('#c08d5a', k)); gr.addColorStop(0.3, shade('#94663c', k)); gr.addColorStop(1, shade('#5a3b22', k));
    g.fillStyle = gr; g.fillRect(X(x), Y(top), plank * u + 1, th * u);
    g.strokeStyle = 'rgba(40,22,10,0.35)'; g.lineWidth = Math.max(1, 0.015 * u);
    for (let i = 0; i < 3; i++) { const y = Y(top - th * (0.25 + 0.25 * i)); g.beginPath(); g.moveTo(X(x), y); g.lineTo(X(x + plank), y + (rnd() - 0.5) * 0.04 * u); g.stroke(); }
    g.fillStyle = 'rgba(20,10,5,0.75)'; g.fillRect(X(x) - 0.015 * u, Y(top), Math.max(1, 0.03 * u), th * u);
  }
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, Y(top - th), w, 0.07 * u);
  g.fillStyle = 'rgba(255,240,215,0.5)'; g.fillRect(0, Y(top), w, Math.max(1.5, 0.045 * u));
  g.restore();
  g.strokeStyle = '#17181d'; g.lineWidth = Math.max(1.5, 0.05 * u); g.lineJoin = 'round'; g.stroke(path);
  hub(g, w / 2, h / 2, 0.36 * u);
  return c;
}

function rivet(g: G2, x: number, y: number, r: number) {
  g.fillStyle = 'rgba(0,0,0,0.5)'; g.beginPath(); g.arc(x + r * 0.3, y + r * 0.4, r * 1.15, 0, 7); g.fill();
  g.fillStyle = '#9a9da3'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.35, r * 0.4, 0, 7); g.fill();
}
function hub(g: G2, x: number, y: number, r: number) {
  const gr = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gr.addColorStop(0, '#c9ccd2'); gr.addColorStop(0.6, '#74777e'); gr.addColorStop(1, '#30333a');
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.beginPath(); g.arc(x, y + r * 0.12, r * 1.12, 0, 7); g.fill();
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  g.fillStyle = '#1c1e24'; g.beginPath(); g.arc(x, y, r * 0.36, 0, 7); g.fill();
}

// Барабан: стальная бочка с рёбрами по граням; по спицам и заплатке видно вращение.
function paintDrum(sw: Seesaw, u: number) {
  const R = Math.hypot(sw.shape[0].x, sw.shape[0].y), w = Math.ceil((R + 0.3) * u) * 2, [c, g] = canvas(w, w), m = w / 2, r = R * u;
  const path = new Path2D();
  sw.shape.forEach((p, i) => (i ? path.lineTo(m + p.x * u, m - p.y * u) : path.moveTo(m + p.x * u, m - p.y * u)));
  path.closePath();
  g.save();
  g.clip(path);
  const pt = g.createPattern(arenaImage('concrete'), 'repeat')!;
  pt.setTransform(new DOMMatrix().translate(m, m).scale((4 * u) / 1024));
  g.fillStyle = pt; g.fillRect(0, 0, w, w);
  g.globalCompositeOperation = 'color-dodge'; g.fillStyle = '#4a4a4a'; g.fillRect(0, 0, w, w);
  g.globalCompositeOperation = 'multiply';
  const gr = g.createRadialGradient(m, m, r * 0.1, m, m, r);
  gr.addColorStop(0, '#7f8894'); gr.addColorStop(0.74, '#66707d'); gr.addColorStop(0.76, '#ffdcae'); gr.addColorStop(1, '#fff0d6');
  g.fillStyle = gr; g.fillRect(0, 0, w, w);
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 0.08 * u; g.beginPath(); g.arc(m, m, r * 0.75, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 0.035 * u; g.beginPath(); g.arc(m, m, r * 0.775, 0, 7); g.stroke();
  const n = sw.shape.length;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    rivet(g, m + Math.cos(a + 0.12) * r * 0.86, m + Math.sin(a + 0.12) * r * 0.86, 0.07 * u);
    if (i % 2) continue;
    g.save();
    g.translate(m, m); g.rotate(a);
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, -0.07 * u, r * 0.74, 0.24 * u);
    g.fillStyle = '#a89c90'; g.fillRect(0, -0.11 * u, r * 0.74, 0.22 * u);
    g.fillStyle = 'rgba(255,240,220,0.25)'; g.fillRect(0, -0.11 * u, r * 0.74, 0.04 * u);
    g.restore();
  }
  // Предупреждающая краска на одной грани
  g.fillStyle = 'rgba(226,170,52,0.8)'; g.beginPath(); g.arc(m, m, r * 1.1, 0, (Math.PI * 2) / n); g.arc(m, m, r * 0.8, (Math.PI * 2) / n, 0, true); g.fill();
  g.restore();
  g.strokeStyle = '#17181d'; g.lineWidth = Math.max(1.5, 0.06 * u); g.lineJoin = 'round'; g.stroke(path);
  hub(g, m, m, 0.45 * u);
  return c;
}
