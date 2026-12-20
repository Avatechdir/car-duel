// Детальные машинки из SVG-спрайтов (design/sprites → public/cars). Каждая часть — отдельная картинка,
// её ставит физика: кузов с раскраской, колёса крутятся, рычаги подвески и амортизаторы тянутся к ступицам,
// шлем на шарнире. Координаты спрайтов — в единицах физики, 128 px на единицу, ось y вниз.
import * as Phaser from 'phaser';
import type { PartState } from '../sim/car';
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import parts from './car-parts.json';
import type { V } from '../sim/arenas';
import { PAINTS, recolorBody, type Look } from './shopCatalog';

const SCALE = 2; // растеризуем SVG вдвое крупнее (256 px на единицу), чтобы было чётко на ретине
const PX = 128 * SCALE;

interface PartInfo { file: string; viewBox: number[]; anchor: number[] }
interface CarParts {
  name: string;
  body: PartInfo;
  head: PartInfo & { center: number[]; neckPivot: number[] };
  wheel: PartInfo & { radius: number; hubs: number[][] };
  arm: PartInfo & { length: number; pivots: number[][] };
  shock?: PartInfo & { restLength: number; mounts: number[][] };
}
const P = (parts as unknown as { cars: Record<CarId, CarParts> }).cars;

const key = (id: CarId, part: string) => `car-${id}-${part}`;

export function preloadCars(scene: Phaser.Scene) {
  for (const id of CAR_IDS) {
    // Раскраски — все четыре: их можно купить и надеть на любую машинку.
    const files = ['body-p1', 'body-p2', 'head-p1', 'head-p2', 'wheel-p1', 'wheel-p2', 'arm', 'preview-p1', 'preview-p2',
      ...PAINTS.flatMap((p) => [`livery-${p.id}-p1`, `livery-${p.id}-p2`])];
    if (P[id].shock) files.push('shock');
    // Номер в кружке: у отражённой машинки цифра в *-m.svg отражена заранее, чтобы читалась не зеркально.
    files.push('livery-stripes-p1-m', 'livery-stripes-p2-m');
    if (id === 'zhuk') files.push('preview-p1-m', 'preview-p2-m'); // у остальных в превью номера нет
    for (const f of files) scene.load.svg(key(id, f), `./cars/${id}/${f}.svg`, { scale: SCALE });
    // Исходный текст кузова — для перекраски в купленный цвет (bodyTexture).
    for (const pl of ['p1', 'p2']) scene.load.text(key(id, `body-${pl}-src`), `./cars/${id}/body-${pl}.svg`);
  }
}

// Кузов в купленном цвете: SVG перекрашивается и грузится как отдельная картинка (один раз на машинку и цвет).
// Вызывать в preload() сцены, где машинка будет нарисована.
function bodyKey(id: CarId, player: number, color: string | null) {
  return key(id, color ? `body-${color}-p${player + 1}` : `body-p${player + 1}`);
}
export function loadBodyColor(scene: Phaser.Scene, id: CarId, player: number, color: string | null) {
  const k = bodyKey(id, player, color);
  if (!color || scene.textures.exists(k)) return;
  const src = scene.cache.text.get(key(id, `body-p${player + 1}-src`)) as string | undefined;
  if (!src) return;
  const url = URL.createObjectURL(new Blob([recolorBody(src, player, color)], { type: 'image/svg+xml' }));
  scene.load.svg(k, url, { scale: SCALE });
}

// flipped — превью будет отражено (setFlipX): берём вариант с заранее отражённым номером, если он есть.
export function previewKey(id: CarId, player: number, flipped = false) {
  const k = key(id, `preview-p${player + 1}`);
  return flipped && id === 'zhuk' ? `${k}-m` : k;
}

const rot = (p: V, a: number): V => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

export class CarSprite {
  private body: Phaser.GameObjects.Image;
  private livery: Phaser.GameObjects.Image;
  private wheels: Phaser.GameObjects.Image[];
  private arms: Phaser.GameObjects.Image[];
  private shocks: Phaser.GameObjects.Image[];
  private head: Phaser.GameObjects.Image;
  private p: CarParts;

  constructor(scene: Phaser.Scene, readonly id: CarId, readonly player: number, readonly facing: number, depth: number, look: Look = { color: null, paint: null }) {
    this.p = P[id];
    const pl = `p${player + 1}`;
    const img = (k: string, info: PartInfo, d: number) => {
      const mk = key(id, `${k}-m`);
      const im = scene.add.image(0, 0, facing < 0 && scene.textures.exists(mk) ? mk : key(id, k)).setDepth(depth + d);
      // У отражённой (синей) машинки точка привязки зеркалится по x.
      im.setOrigin(facing > 0 ? info.anchor[0] : 1 - info.anchor[0], info.anchor[1]).setFlipX(facing < 0);
      return im;
    };
    // Порядок слоёв как в parts.json: кузов, раскраска, колёса, рычаги, амортизаторы, шлем.
    this.arms = [0, 1].map(() => img('arm', this.p.arm, 0.4));
    this.shocks = this.p.shock ? [0, 1].map(() => img('shock', this.p.shock!, 0.45)) : [];
    // Купленный цвет — если его картинка успела загрузиться, иначе цвет команды.
    const colored = `body-${look.color}-${pl}`;
    this.body = img(look.color && scene.textures.exists(key(id, colored)) ? colored : `body-${pl}`, this.p.body, 0.1);
    this.livery = img(`livery-${look.paint ?? CARS[id].livery}-${pl}`, this.p.body, 0.2);
    this.wheels = [0, 1].map(() => img(`wheel-${pl}`, this.p.wheel, 0.3));
    this.head = img(`head-${pl}`, this.p.head, 0.5);
  }

  destroy() {
    for (const o of [this.body, this.livery, this.head, ...this.wheels, ...this.arms, ...this.shocks]) o.destroy();
  }

  // parts: [заднее колесо, переднее колесо, кузов, шлем] из физики (уже сглаженные между шагами).
  // tx — мир → экран, s — пикселей на метр, squash — сплющивание кузова от удара.
  update(parts: PartState[], tx: (p: V) => Phaser.Math.Vector2, s: number, squash: { sx: number; sy: number }) {
    const f = this.facing, k = s / PX;
    const [w0, w1, body, head] = parts;
    const at = (o: Phaser.GameObjects.Image, p: V, a: number, sx = 1, sy = 1) => {
      const c = tx(p);
      o.setPosition(c.x, c.y).setRotation(-a).setScale(k * sx, k * sy);
    };
    at(this.body, body, body.a, squash.sx, squash.sy);
    at(this.livery, body, body.a, squash.sx, squash.sy);
    [w0, w1].forEach((w, i) => at(this.wheels[i], w, w.a));
    at(this.head, head, head.a);
    // Точка на кузове в мировых координатах: x вперёд по ходу машинки, y из спрайта (вниз) → вверх.
    const onBody = (lx: number, ly: number): V => {
      const r = rot({ x: lx * f, y: -ly }, body.a);
      return { x: body.x + r.x, y: body.y + r.y };
    };
    // Рычаги: от шарнира на кузове к ступице колеса; длина подгоняется под ход подвески.
    const toward = (o: Phaser.GameObjects.Image, from: V, to: V, rest: number) => {
      const a = tx(from), b = tx(to);
      const len = Math.hypot(b.x - a.x, b.y - a.y) / s; // в метрах
      // Картинка смотрит вправо; у отражённой — влево, поэтому угол считаем от её направления.
      const ang = Math.atan2(b.y - a.y, b.x - a.x) - (f < 0 ? Math.PI : 0);
      o.setPosition(a.x, a.y).setRotation(ang).setScale(k * (len / rest), k);
    };
    const wheelsByHub = [w0, w1]; // заднее, переднее — как и шарниры в parts.json (сначала левый у машинки «вправо»)
    this.p.arm.pivots.forEach((pv, i) => toward(this.arms[i], onBody(pv[0], pv[1]), wheelsByHub[i], this.p.arm.length));
    if (this.p.shock) this.p.shock.mounts.forEach((mt, i) => toward(this.shocks[i], onBody(mt[0], mt[1]), wheelsByHub[i], this.p.shock!.restLength));
  }
}
