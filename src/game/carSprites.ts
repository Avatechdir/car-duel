// Машинки в игре: детали собирает gfx/bake.ts, двигает их физика. Кузов, колёса крутятся, рычаги и амортизаторы
// тянутся к ступицам, шлем на шарнире. Картинка каждой детали готовится под точный размер на экране —
// без этого при движении края и мелкие детали рябят.
import * as Phaser from 'phaser';
import type { PartState } from '../sim/car';
import { type CarId } from '../sim/cars';
import type { V } from '../sim/arenas';
import type { Look } from './shopCatalog';
import { bakePart, CAR_META, loadCarImages, PARTS, scaleTo, shockFoot, spinBlur, wheelLight, type CarMeta, type Part, type Skin } from './gfx/bake';
import { loadArenaImages } from './gfx/themes';

// Файл загрузчика, который ждёт промис: сцена не начнётся, пока он не выполнится.
class PromiseFile extends Phaser.Loader.File {
  constructor(loader: Phaser.Loader.LoaderPlugin, key: string, private job: () => Promise<void>) {
    super(loader, { type: 'promise', key, url: key } as Phaser.Types.Loader.FileConfig);
  }
  load() {
    this.job().then(() => this.loader.nextFile(this, true), () => this.loader.nextFile(this, false));
  }
  onProcess() { this.onProcessComplete(); }
  addToCache() { /* картинки держит bake.ts */ }
}
const wait = (scene: Phaser.Scene, key: string, job: () => Promise<void>) => scene.load.addFile(new PromiseFile(scene.load, key, job));

// Матч может стартовать без меню: детали должны быть загружены.
export function loadBodyColor(scene: Phaser.Scene, _id: CarId, _player: number, _color: string | null) {
  wait(scene, `car-images-${_player}`, loadCarImages);
}

// Фоны и порода арен.
export const loadArt = (scene: Phaser.Scene) => wait(scene, 'arena-images', loadArenaImages);

const rot = (p: V, a: number): V => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });
type Slot = Part | 'blur' | 'light';
const SHARP = 1.3; // запас плотности картинки: чётко при повороте и ещё без ряби

export class CarSprite {
  private im: Record<Slot, Phaser.GameObjects.Image[]>;
  private master: Record<Slot, HTMLCanvasElement>;
  private meta: CarMeta;
  private density = 0; // пикселей экрана на единицу, под которые готовы текстуры
  private lastA = [0, 0];
  private lastT = 0;
  private spin = [0, 0];

  constructor(private scene: Phaser.Scene, readonly id: CarId, readonly player: number, readonly facing: number, depth: number, look: Look = { color: null, paint: null }) {
    this.meta = CAR_META[id];
    const skin: Skin = { player, look, mirrored: facing < 0 };
    const m = Object.fromEntries(PARTS.map((p) => [p, bakePart(id, p, skin)])) as Record<Slot, HTMLCanvasElement>;
    m.blur = spinBlur(m.wheel);
    m.light = wheelLight(m.wheel.width / 2);
    this.master = m;
    const mk = (d: number, n: number) => Array.from({ length: n }, () => scene.add.image(0, 0, '__WHITE').setDepth(depth + d).setFlipX(facing < 0));
    // Порядок: изнанка, амортизаторы, рычаги, колёса со светом, кузов, шлем.
    this.im = { under: mk(0, 1), shock: mk(0.1, 2), arm: mk(0.2, 2), wheel: mk(0.3, 2), blur: mk(0.31, 2), light: mk(0.32, 2), body: mk(0.4, 1), head: mk(0.5, 1) };
    this.im.light.forEach((i) => i.setFlipX(false));
  }

  destroy() {
    for (const list of Object.values(this.im)) for (const o of list) o.destroy();
    for (const k of Object.keys(this.im)) this.scene.textures.remove(this.texKey(k as Slot));
  }

  private texKey = (k: Slot) => `carpart-${this.player}-${k}`;
  private partOf = (k: Slot): Part => (k === 'blur' || k === 'light' ? 'wheel' : k);

  // Текстуры под текущий масштаб арены (меняется от арены к арене и при повороте экрана).
  private fit(density: number) {
    if (Math.abs(density / (this.density || 1e-6) - 1) < 0.02) return;
    this.density = density;
    const tex = this.scene.textures;
    for (const k of Object.keys(this.im) as Slot[]) {
      const v = this.meta.parts[this.partOf(k)].view, src = this.master[k], f = Math.min(1, (density * SHARP * (v[2] - v[0])) / src.width);
      const key = this.texKey(k);
      for (const o of this.im[k]) o.setTexture('__WHITE');
      if (tex.exists(key)) tex.remove(key);
      tex.addCanvas(key, scaleTo(src, Math.round(src.width * f), Math.round(src.height * f)));
      const ax = -v[0] / (v[2] - v[0]), ay = v[3] / (v[3] - v[1]);
      for (const o of this.im[k]) o.setTexture(key).setOrigin(this.facing > 0 || k === 'light' ? ax : 1 - ax, ay);
    }
  }

  // parts: [заднее колесо, переднее колесо, кузов, шлем] из физики (уже сглаженные между шагами).
  // tx — мир → экран, s — единиц экрана на метр, dpr — плотность экрана, squash — сплющивание кузова от удара.
  update(parts: PartState[], tx: (p: V) => Phaser.Math.Vector2, s: number, squash: { sx: number; sy: number }, dpr = 1) {
    this.fit(s * dpr);
    const f = this.facing, [w0, w1, body, head] = parts, wheels = [w0, w1];
    const unit = (k: Slot) => { const v = this.meta.parts[this.partOf(k)].view; return (s * (v[2] - v[0])) / this.im[k][0].width; };
    const at = (k: Slot, i: number, p: V, a: number, sx = 1, sy = 1) => {
      const c = tx(p), u = unit(k);
      this.im[k][i].setPosition(c.x, c.y).setRotation(-a).setScale(u * sx, u * sy);
    };
    at('under', 0, body, body.a, squash.sx, squash.sy);
    at('body', 0, body, body.a, squash.sx, squash.sy);
    at('head', 0, head, head.a);
    // Быстрое колесо плавно переходит в смазанное: иначе протектор мельтешит и будто крутится назад.
    const now = performance.now(), dt = Math.max(0.004, (now - this.lastT) / 1000);
    this.lastT = now;
    wheels.forEach((w, i) => {
      const rate = Math.abs(w.a - this.lastA[i]) / dt;
      this.lastA[i] = w.a;
      this.spin[i] += (Math.min(60, rate) - this.spin[i]) * 0.3;
      const b = Math.min(1, Math.max(0, (this.spin[i] - 5) / 9));
      at('wheel', i, w, w.a);
      at('blur', i, w, w.a);
      at('light', i, w, 0);
      this.im.blur[i].setAlpha(b);
    });
    const onBody = (p: number[]): V => {
      const r = rot({ x: p[0] * f, y: p[1] }, body.a);
      return { x: body.x + r.x, y: body.y + r.y };
    };
    const toward = (k: 'arm' | 'shock', i: number, from: V, to: V) => {
      const a = tx(from), b = tx(to), len = Math.hypot(b.x - a.x, b.y - a.y) / s, u = unit(k);
      // Картинка смотрит вправо; у отражённой — влево, поэтому угол считаем от её направления.
      this.im[k][i].setPosition(a.x, a.y).setRotation(Math.atan2(b.y - a.y, b.x - a.x) - (f < 0 ? Math.PI : 0)).setScale(u * (len / this.meta.parts[k].L!), u);
    };
    this.meta.hubs.forEach((hub, i) => {
      toward('arm', i, onBody(this.meta.pivots[i]), wheels[i]);
      const foot = shockFoot(this.id, hub), d = rot({ x: (foot[0] - hub[0]) * f, y: foot[1] - hub[1] }, body.a);
      toward('shock', i, onBody(this.meta.mounts[i]), { x: wheels[i].x + d.x, y: wheels[i].y + d.y });
    });
  }
}

