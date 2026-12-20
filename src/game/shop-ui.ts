// Магазин: машинки, цвета кузова, раскраски. Окно HTML поверх меню, как окно аккаунта.
// Нажатие на вещь сразу примеряет её на машинку в превью; купить или надеть — кнопкой под превью.
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import parts from './car-parts.json';
import { account, coinsText } from './account';
import { closeAccount, openOverlay } from './account-ui';
import { CAR_PRICE, COLORS, PAINTS, TROPHIES, colorById, priceOf, recolorBody, type Livery } from './shopCatalog';
import { RACERS } from '../sim/racers';

const css = `
#acc .box.shop { width: min(560px, 96vw); padding: 16px; }
#acc .shop h2 { display: flex; justify-content: space-between; align-items: baseline; padding-right: 36px; }
#acc .shop h2 small { font-size: 16px; font-weight: normal; color: #ffd45a; }
#acc .pv { position: relative; height: 130px; margin: 4px 0 8px; background: #1d2430; border-radius: 8px; overflow: hidden; }
#acc .pv img { position: absolute; transform-origin: 0 0; pointer-events: none; }
#acc .pv .cap { position: absolute; left: 10px; bottom: 6px; font-size: 13px; color: #9aa4b2; }
#acc .act { width: 100%; padding: 12px; border: 0; border-radius: 8px; font-size: 17px; color: #fff; background: #2f9e6b; cursor: pointer; }
#acc .act.own { background: #3e8ef7; }
#acc .act:disabled { background: #3a4256; color: #9aa4b2; cursor: default; }
#acc .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; margin-top: 10px; }
#acc .it { position: relative; padding: 6px 4px; border: 2px solid transparent; border-radius: 8px; background: #2f3747; color: #fff; font-size: 13px; text-align: center; cursor: pointer; }
#acc .it.focus { border-color: #fff; }
#acc .it img { width: 100%; height: 44px; object-fit: contain; display: block; }
#acc .it .sw { width: 36px; height: 36px; margin: 4px auto; border-radius: 50%; border: 2px solid #0005; }
#acc .it .tag { display: block; margin-top: 2px; font-size: 12px; color: #ffd45a; }
#acc .it .tag.got { color: #8fd19e; }
#acc .it .tag.on { color: #8fbcff; }
#acc .err { min-height: 18px; margin-top: 6px; }
/* Телефон боком: превью с кнопкой слева, вещи справа, чтобы всё помещалось без прокрутки окна. */
@media (max-height: 500px) and (min-width: 600px) {
  #acc .box.shop { width: 96vw; max-height: 96vh; }
  #acc .shop .cols { display: grid; grid-template-columns: 40% 1fr; gap: 12px; }
  #acc .shop .cols > div:last-child { max-height: calc(96vh - 70px); overflow: auto; }
  #acc .shop h2 { margin-bottom: 6px; }
}
`;

type Tab = 'car' | 'color' | 'paint';
interface Choice { car: CarId; color: string | null; paint: Livery | null }

// ——— Превью: машинка собирается из тех же частей и точек крепления, что в игре (car-parts.json) ———
interface PartInfo { viewBox: number[]; anchor: number[] }
interface CarParts {
  body: PartInfo; head: PartInfo & { center: number[] }; wheel: PartInfo & { hubs: number[][] };
  arm: PartInfo & { length: number; pivots: number[][] }; shock?: PartInfo & { restLength: number; mounts: number[][] };
}
const PARTS = (parts as unknown as { cars: Record<CarId, CarParts> }).cars;

const bodyUrls = new Map<string, Promise<string>>();
function bodyUrl(car: CarId, color: string | null): Promise<string> {
  const base = `./cars/${car}/body-p1.svg`;
  if (!color) return Promise.resolve(base);
  const k = car + color;
  if (!bodyUrls.has(k)) bodyUrls.set(k, fetch(base).then((r) => r.text())
    .then((t) => URL.createObjectURL(new Blob([recolorBody(t, 0, color)], { type: 'image/svg+xml' }))));
  return bodyUrls.get(k)!;
}

async function drawPreview(el: HTMLElement, c: Choice) {
  const p = PARTS[c.car], dir = `./cars/${c.car}`;
  const W = el.clientWidth, H = el.clientHeight;
  // Масштаб: машинка целиком (от верха шлема до низа колёс) помещается над подписью превью.
  const top = p.head.center[1] - p.head.viewBox[3] / 2;
  const bottom = Math.max(...p.wheel.hubs.map((h) => h[1])) + p.wheel.viewBox[3] / 2;
  const u = Math.min((W - 30) / p.body.viewBox[2], (H - 34) / (bottom - top));
  const ox = W / 2, oy = 8 - top * u; // центр кузова
  const imgs: HTMLImageElement[] = [];
  // Картинка с точкой привязки anchor в (x, y) единиц физики (y вниз), повёрнутая на a и растянутая по x на sx.
  const put = (src: string, info: PartInfo, x: number, y: number, a = 0, sx = 1) => {
    const im = new Image();
    im.src = src;
    const w = info.viewBox[2] * u, h = info.viewBox[3] * u, ax = info.anchor[0] * w, ay = info.anchor[1] * h;
    Object.assign(im.style, { width: `${w}px`, height: `${h}px`, left: `${ox + x * u - ax}px`, top: `${oy + y * u - ay}px`,
      transformOrigin: `${ax}px ${ay}px`, transform: `rotate(${a}rad) scaleX(${sx})` });
    imgs.push(im);
  };
  const toward = (src: string, info: PartInfo, from: number[], to: number[], rest: number) =>
    put(src, info, from[0], from[1], Math.atan2(to[1] - from[1], to[0] - from[0]), Math.hypot(to[0] - from[0], to[1] - from[1]) / rest);
  // Порядок слоёв как в игре: кузов, раскраска, колёса, рычаги, амортизаторы, шлем.
  put(await bodyUrl(c.car, c.color), p.body, 0, 0);
  put(`${dir}/livery-${c.paint ?? CARS[c.car].livery}-p1.svg`, p.body, 0, 0);
  p.wheel.hubs.forEach((h) => put(`${dir}/wheel-p1.svg`, p.wheel, h[0], h[1]));
  p.arm.pivots.forEach((pv, i) => toward(`${dir}/arm.svg`, p.arm, pv, p.wheel.hubs[i], p.arm.length));
  p.shock?.mounts.forEach((m, i) => toward(`${dir}/shock.svg`, p.shock!, m, p.wheel.hubs[i], p.shock!.restLength));
  put(`${dir}/head-p1.svg`, p.head, p.head.center[0], p.head.center[1]);
  el.querySelectorAll('img').forEach((i) => i.remove());
  el.prepend(...imgs);
}

// ——— Окно ———
let tab: Tab = 'car';
let pick: Choice;
let focus: string; // вещь, на которую нажали последней: её и покупаем

export function openShop(startTab: Tab = 'car', item?: string) {
  if (!document.getElementById('shop-css')) {
    const st = document.createElement('style');
    st.id = 'shop-css';
    st.textContent = css;
    document.head.append(st);
  }
  openOverlay();
  const s = account.state;
  pick = { car: s.car as CarId, color: s.color, paint: s.paint as Livery | null };
  tab = startTab;
  focus = s.car;
  if (item) choose(item);
  render();
}

const owned = (item: string | null) => item === null || account.state.owned.includes(item);

// Примерить вещь. Непокупленными в превью остаётся только она: остальное возвращается к надетому.
function choose(item: string) {
  const s = account.state;
  const next: Choice = { car: owned(pick.car) ? pick.car : (s.car as CarId), color: owned(pick.color) ? pick.color : s.color, paint: owned(pick.paint) ? pick.paint : (s.paint as Livery | null) };
  if (tab === 'car') next.car = item as CarId;
  if (tab === 'color') next.color = item === 'team' ? null : item;
  if (tab === 'paint') next.paint = item === 'native' ? null : (item as Livery);
  pick = next;
  focus = item;
}

function itemName(item: string): string {
  return (CARS as Record<string, { name: string }>)[item]?.name ?? colorById(item)?.name ?? PAINTS.find((p) => p.id === item)?.name ?? item;
}

function render() {
  const root = document.getElementById('acc');
  if (!root) return;
  const s = account.state;
  const box = document.createElement('div');
  box.className = 'box shop';
  box.innerHTML = `<button class="x" aria-label="Закрыть">×</button>
    <h2>Магазин <small>${coinsText(s.coins)}</small></h2>
    <div class="cols"><div>
    <div class="pv"><span class="cap"></span></div>
    <button class="act"></button><div class="err" role="alert"></div>
    </div><div>
    <div class="tabs"><button data-t="car">Машинки</button><button data-t="color">Цвет кузова</button><button data-t="paint">Раскраска</button></div>
    <div class="grid"></div>
    </div></div>`;
  box.querySelector('.cap')!.textContent = `${CARS[pick.car].name} · ${pick.color ? itemName(pick.color) : 'цвет команды'} · ${pick.paint ? itemName(pick.paint) : 'родная раскраска'}`;
  box.querySelector<HTMLButtonElement>('.x')!.onclick = closeAccount;
  box.querySelectorAll<HTMLButtonElement>('.tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === tab);
    b.onclick = () => { tab = b.dataset.t as Tab; render(); };
  });

  // Кнопка под превью: купить примеряемое, надеть его или «уже надето».
  const act = box.querySelector<HTMLButtonElement>('.act')!, err = box.querySelector<HTMLDivElement>('.err')!;
  const trophyAt = TROPHIES.findIndex((t) => t.id === focus);
  const buyable = focus !== 'team' && focus !== 'native' && !owned(focus);
  const worn = pick.car === s.car && pick.color === s.color && pick.paint === s.paint;
  if (buyable && trophyAt >= 0) {
    // Цвет-трофей не продаётся: его даёт первая победа над гонщиком лестницы.
    act.textContent = `Трофей: победите гонщика «${RACERS[trophyAt].name}» на лестнице`;
    act.disabled = true;
  } else if (buyable) {
    const price = priceOf(focus);
    act.textContent = s.coins >= price ? `Купить «${itemName(focus)}» за ${coinsText(price)}` : `Не хватает ${coinsText(price - s.coins)}`;
    act.disabled = s.coins < price;
    act.onclick = async () => {
      act.disabled = true;
      const problem = await account.buy(focus);
      if (problem) { err.textContent = problem; act.disabled = false; return; }
      await account.equip(pick.car, pick.color, pick.paint);
      render();
    };
  } else {
    act.className = 'act own';
    act.textContent = worn ? 'Надето' : 'Надеть';
    act.disabled = worn;
    act.onclick = async () => {
      act.disabled = true;
      const problem = await account.equip(pick.car, pick.color, pick.paint);
      if (problem) err.textContent = problem;
      render();
    };
  }

  // Вещи вкладки: картинка, название и цена / «куплено» / «надето».
  const grid = box.querySelector('.grid')!;
  const cell = (item: string, pic: string, price: number, on: boolean) => {
    const d = document.createElement('div');
    d.className = 'it' + (item === focus ? ' focus' : '');
    const tag = on ? '<span class="tag on">надето</span>' : owned(item) || price === 0 ? '<span class="tag got">есть</span>'
      : price === Infinity ? '<span class="tag">трофей</span>' : `<span class="tag">${price}</span>`;
    d.innerHTML = `${pic}<span class="nm"></span>${tag}`;
    d.querySelector('.nm')!.textContent = item === 'team' ? 'Цвет команды' : item === 'native' ? 'Родная' : itemName(item);
    d.onclick = () => { choose(item); render(); };
    grid.append(d);
  };
  if (tab === 'car') CAR_IDS.forEach((id) => cell(id, `<img src="./cars/${id}/preview-p1.svg" alt="">`, CAR_PRICE[id], s.car === id));
  if (tab === 'color') {
    cell('team', '<div class="sw" style="background: linear-gradient(90deg, #ff4b3e 50%, #2e86ff 50%)"></div>', 0, s.color === null);
    COLORS.forEach((c) => cell(c.id, `<div class="sw" style="background:${c.hex}"></div>`, priceOf(c.id), s.color === c.id));
    TROPHIES.forEach((c) => cell(c.id, `<div class="sw" style="background:${c.hex}"></div>`, Infinity, s.color === c.id));
  }
  if (tab === 'paint') {
    cell('native', `<img src="./cars/${pick.car}/livery-${CARS[pick.car].livery}-p1.svg" alt="">`, 0, s.paint === null);
    PAINTS.forEach((p) => cell(p.id, `<img src="./cars/${pick.car}/livery-${p.id}-p1.svg" alt="">`, p.price, s.paint === p.id));
  }

  root.replaceChildren(box);
  void drawPreview(box.querySelector<HTMLElement>('.pv')!, pick);
}
