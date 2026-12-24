// Сборка картинок машинок в браузере. Детали отрендерены заранее (design/render) отдельными каналами:
// цвет без краски и каналы краски (маска, рассеянный свет, блик, отражение). Здесь на краску кладётся цвет,
// раскраска и материал (глянец, матовый, металл), поэтому рисунок раскраски получает настоящие тени и блики.
import type { CarId } from '../../sim/cars';
import { CAR_IDS, CARS } from '../../sim/cars';
import meta from './car-parts.json';
import { colorById, type Livery, type Look } from '../shopCatalog';
import { drawLivery } from './liveries';

export type Part = 'under' | 'body' | 'wheel' | 'head' | 'arm' | 'shock';
export const PARTS: Part[] = ['under', 'body', 'wheel', 'head', 'arm', 'shock'];
export interface PartMeta { view: number[]; w: number; h: number; paint: boolean; accent: boolean; L?: number }
export interface CarMeta { hubs: number[][]; pivots: number[][]; mounts: number[][]; head: number[]; livBox: number[]; parts: Record<Part, PartMeta> }
export const PPU = meta.ppu;
export const CAR_META = (meta as unknown as { cars: Record<CarId, CarMeta> }).cars;

export const TEAM_PAINT = ['#cf2417', '#1c55d4'];

const images = new Map<string, HTMLImageElement>();
let ready: Promise<void> | null = null;
export function loadCarImages(): Promise<void> {
  ready ??= Promise.all(CAR_IDS.flatMap((id) => PARTS.flatMap((p) => {
    const m = CAR_META[id].parts[p];
    return [p, ...(m.paint || m.accent ? [`${p}-m`] : [])].map(async (f) => {
      const im = new Image();
      im.src = `./gfx/cars/${id}/${f}.webp`;
      await im.decode();
      images.set(`${id}/${f}`, im);
    });
  }))).then(() => undefined).catch((e) => { ready = null; throw e; });
  return ready;
}

function pixels(im: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(im, 0, 0);
  return g.getImageData(0, 0, w, h).data;
}

// Таблицы: 8 бит → линейный свет, sRGB → линейный, линейный → экран (та же кривая, что в design/render/compose.js).
const LIGHT = Float32Array.from({ length: 256 }, (_, i) => 4 * (i / 255) ** 2);
const LIN = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const TM = Uint8ClampedArray.from({ length: 4096 }, (_, i) => {
  const x = (i / 4095) * 6 * 0.62;
  const v = Math.min(1, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
  return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
});
const hexLin = (h: string) => [1, 3, 5].map((i) => LIN[parseInt(h.slice(i, i + 2), 16)]);

// Материал краски: доля рассеянного света, блик лака, зеркальное отражение, окрашенное в цвет.
interface Finish { dif: number; spec: number; refl: number }
const GLOSS: Finish = { dif: 0.88, spec: 1, refl: 0 };
const FINISH: Record<string, Finish> = {
  't-chrome': { dif: 0.1, spec: 0.6, refl: 1.15 }, 't-gold': { dif: 0.22, spec: 0.8, refl: 1.35 }, 't-copper': { dif: 0.25, spec: 0.7, refl: 1.35 },
  't-caramel': { dif: 0.6, spec: 1, refl: 0.5 }, 't-bordeaux': { dif: 0.75, spec: 1.3, refl: 0.55 }, 't-raspberry': { dif: 0.75, spec: 1.2, refl: 0.45 },
  't-granite': { dif: 1.05, spec: 0.15, refl: 0 }, 'purple': { dif: 0.75, spec: 1.2, refl: 0.45 }, 'teal': { dif: 0.75, spec: 1.2, refl: 0.4 },
  'black': { dif: 0.8, spec: 1.5, refl: 0.1 },
};

// Место и радиус номера на двери.
const DISC: Record<CarId, number[]> = { zhuk: [-0.08, -0.03, 0.17], taksa: [-0.46, -0.03, 0.14], utyug: [-0.2, -0.04, 0.17], bizon: [-0.06, -0.04, 0.17], blokha: [-0.14, -0.04, 0.16] };

export interface Skin { player: number; look: Look; mirrored?: boolean }

export function bakePart(id: CarId, part: Part, skin: Skin): HTMLCanvasElement {
  const m = CAR_META[id].parts[part], { w, h } = m, n = w * h;
  const out = document.createElement('canvas');
  out.width = w; out.height = h;
  const g = out.getContext('2d')!, im = g.createImageData(w, h), d = im.data;
  const base = pixels(images.get(`${id}/${part}`)!, w, h);
  const tiles = (m.paint ? 4 : 0) + (m.accent ? 3 : 0);
  const mask = tiles ? pixels(images.get(`${id}/${part}-m`)!, w, h * tiles) : null;
  const color = colorById(skin.look.color)?.hex ?? TEAM_PAINT[skin.player];
  const P = hexLin(color), A = hexLin(TEAM_PAINT[skin.player]), F = FINISH[skin.look.color ?? ''] ?? GLOSS;
  let liv: Uint8ClampedArray | null = null;
  if (part === 'body') {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    drawLivery(c.getContext('2d')!, (skin.look.paint ?? CARS[id].livery) as Livery, CAR_META[id].livBox, m.view, PPU, skin.player + 1, !!skin.mirrored, DISC[id]);
    liv = pixels(c, w, h);
  }
  const acc = m.paint ? 4 : 0;
  for (let i = 0; i < n; i++) {
    const j = i * 4, al = base[j + 3];
    if (al === 0) continue;
    const a = al / 255;
    let r = LIGHT[base[j]] * a, gg = LIGHT[base[j + 1]] * a, b = LIGHT[base[j + 2]] * a;
    if (mask && m.paint && mask[j] > 0) {
      const dif = LIGHT[mask[(n + i) * 4]], spec = LIGHT[mask[(2 * n + i) * 4]], refl = LIGHT[mask[(3 * n + i) * 4]];
      let pr = P[0], pg = P[1], pb = P[2], k = 0;
      if (liv && liv[j + 3] > 0) {
        k = liv[j + 3] / 255;
        pr += (LIN[liv[j]] - pr) * k; pg += (LIN[liv[j + 1]] - pg) * k; pb += (LIN[liv[j + 2]] - pb) * k;
      }
      // Раскраска — глянцевая плёнка поверх любого материала.
      const kd = F.dif + (1 - F.dif) * k, kr = F.refl * (1 - k), ks = F.spec + (1 - F.spec) * k;
      r += dif * pr * kd + refl * pr * kr + spec * ks;
      gg += dif * pg * kd + refl * pg * kr + spec * ks;
      b += dif * pb * kd + refl * pb * kr + spec * ks;
    }
    if (mask && m.accent && mask[(acc * n + i) * 4] > 0) {
      const dif = LIGHT[mask[((acc + 1) * n + i) * 4]], spec = LIGHT[mask[((acc + 2) * n + i) * 4]];
      r += dif * A[0] + spec; gg += dif * A[1] + spec; b += dif * A[2] + spec;
    }
    const q = 4095 / 6 / a;
    d[j] = TM[Math.min(4095, (r * q) | 0)]; d[j + 1] = TM[Math.min(4095, (gg * q) | 0)]; d[j + 2] = TM[Math.min(4095, (b * q) | 0)];
    d[j + 3] = al;
  }
  g.putImageData(im, 0, 0);
  return out;
}

// Уменьшение с настоящим усреднением: сначала пополам, пока можно, потом до точного размера.
export function scaleTo(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  let cur = src;
  while (cur.width > w * 2 || cur.height > h * 2) cur = resize(cur, Math.max(w, Math.ceil(cur.width / 2)), Math.max(h, Math.ceil(cur.height / 2)));
  return resize(cur, w, h);
}
function resize(src: HTMLCanvasElement, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d')!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

// Колесо на большой скорости: смаз по окружности. Половинные повороты дают 128 положений за 7 проходов.
export function spinBlur(src: HTMLCanvasElement): HTMLCanvasElement {
  let cur = src;
  for (let a = Math.PI; a > 0.04; a /= 2) {
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const g = c.getContext('2d')!;
    g.drawImage(cur, 0, 0);
    g.globalAlpha = 0.5;
    g.translate(c.width / 2, c.height / 2);
    g.rotate(a);
    g.drawImage(cur, -c.width / 2, -c.height / 2);
    cur = c;
  }
  return cur;
}

// Машинка целиком в покое — для меню и магазина. px — ширина картинки.
const assembled = new Map<string, HTMLCanvasElement>();
export function bakeCar(id: CarId, skin: Skin, px: number): HTMLCanvasElement {
  const key = [id, skin.player, skin.look.color, skin.look.paint, skin.mirrored, px].join();
  const hit = assembled.get(key);
  if (hit) return hit;
  const c = CAR_META[id], r = (c.parts.wheel.view[2]);
  const x0 = c.parts.body.view[0], x1 = c.parts.body.view[2], y1 = c.head[1] + c.parts.head.view[3], y0 = c.hubs[0][1] - r;
  const cv = document.createElement('canvas'), full = document.createElement('canvas');
  full.width = Math.round((x1 - x0) * PPU); full.height = Math.round((y1 - y0) * PPU);
  const g = full.getContext('2d')!;
  const put = (part: Part, im: HTMLCanvasElement, x: number, y: number, a = 0, sx = 1) => {
    const v = c.parts[part].view;
    g.save();
    g.translate((x - x0) * PPU, (y1 - y) * PPU);
    g.rotate(-a);
    g.scale(sx, 1);
    g.drawImage(im, v[0] * PPU, -v[3] * PPU);
    g.restore();
  };
  const to = (part: Part, im: HTMLCanvasElement, m: number[], h: number[]) => put(part, im, m[0], m[1], Math.atan2(h[1] - m[1], h[0] - m[0]), Math.hypot(h[0] - m[0], h[1] - m[1]) / c.parts[part].L!);
  const b = Object.fromEntries(PARTS.map((p) => [p, bakePart(id, p, skin)])) as Record<Part, HTMLCanvasElement>;
  put('under', b.under, 0, 0);
  c.hubs.forEach((h, i) => { to('shock', b.shock, c.mounts[i], shockFoot(id, h)); to('arm', b.arm, c.pivots[i], h); });
  c.hubs.forEach((h, i) => {
    put('wheel', b.wheel, h[0], h[1], 0.4 + i);
    g.save();
    g.translate((h[0] - x0) * PPU, (y1 - h[1]) * PPU);
    g.drawImage(wheelLight(r * PPU), -r * PPU, -r * PPU);
    g.restore();
  });
  put('body', b.body, 0, 0);
  put('head', b.head, c.head[0], c.head[1]);
  const s = scaleTo(full, px, (px * full.height) / full.width);
  cv.width = s.width; cv.height = s.height;
  cv.getContext('2d')!.drawImage(s, 0, 0);
  if (assembled.size > 80) assembled.clear();
  assembled.set(key, cv);
  return cv;
}

// Нижнее крепление амортизатора — на рычаге, чуть внутрь от ступицы.
export const shockFoot = (id: CarId, hub: number[]) => [hub[0] - Math.sign(hub[0]) * 0.3 * CARS[id].wheelR, hub[1] + 0.02];

// Неподвижный свет на колесе: светлый верх, тень снизу. Колесо крутится под ним, поэтому блик не вращается.
export function wheelLight(r: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(r * 2);
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(r * 0.75, 0, r * 1.2, r * 2);
  gr.addColorStop(0, 'rgba(255,238,214,0.30)');
  gr.addColorStop(0.35, 'rgba(255,238,214,0.05)');
  gr.addColorStop(0.55, 'rgba(8,6,10,0.05)');
  gr.addColorStop(1, 'rgba(8,6,10,0.50)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(r, r, r * 0.955, 0, Math.PI * 2);
  g.fill();
  return c;
}
