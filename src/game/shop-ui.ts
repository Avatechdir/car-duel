// Магазин: машинки, цвета кузова, раскраски. Экран HTML поверх меню (вид — ui/ui.css).
// Нажатие на вещь сразу примеряет её на машинку в превью; купить или надеть — кнопкой под превью.
import { lockedCar, unlockStage } from '../sim/career';
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import { account, coinsText } from './account';
import { closeAccount, openOverlay } from './account-ui';
import { COLORS, PAINTS, TROPHIES, colorById, priceOf, type Livery } from './shopCatalog';
import { RACERS } from '../sim/racers';
import { carPic, coins, h, icon, iconButton, swap } from './ui/dom';

type Tab = 'car' | 'color' | 'paint';
interface Choice { car: CarId; color: string | null; paint: Livery | null }
const TABS: [Tab, string][] = [['car', 'Машинки'], ['color', 'Цвет'], ['paint', 'Раскраска']];

let tab: Tab = 'car';
let pick: Choice;
let focus: string; // вещь, на которую нажали последней: её и покупаем
let root: HTMLElement;

export function openShop(startTab: Tab = 'car', item?: string) {
  root = openOverlay();
  root.className = 'ui screen shop';
  root.style.zIndex = '10';
  const s = account.state;
  pick = { car: s.car as CarId, color: s.color, paint: s.paint as Livery | null };
  tab = startTab;
  focus = startTab === 'color' ? s.color ?? 'team' : s.car;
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

function render(problem = '') {
  if (!root.isConnected) return;
  const s = account.state;

  // Кнопка под превью: купить примеряемое, надеть его или «уже надето».
  const trophyAt = TROPHIES.findIndex((t) => t.id === focus);
  const buyable = focus !== 'team' && focus !== 'native' && !owned(focus);
  const worn = pick.car === s.car && pick.color === s.color && pick.paint === s.paint;
  const act = (label: (Node | string)[], cls: string, run?: () => Promise<string | null>): HTMLButtonElement => {
    const b = h('button', { class: `btn ${cls}`, 'data-k': 'act', disabled: !run, onclick: async () => { b.disabled = true; render((await run!()) ?? ''); } }, ...label);
    return b;
  };
  const price = priceOf(focus);
  const action = buyable && focus in CARS ? act([icon('lock'), `О${lockedCar(focus as CarId).slice(1)}`], '') // машинки открываются в карьере
    : buyable && trophyAt >= 0
    ? act([icon('lock'), `Победите: ${RACERS[trophyAt].name}`], '') // цвет-трофей не продаётся, его даёт первая победа над гонщиком лестницы
    : buyable && s.coins < price ? act([`Не хватает ${coinsText(price - s.coins)}`], '')
    : buyable ? act(['Купить за ', coins(price)], 'go', async () => (await account.buy(focus)) ?? account.equip(pick.car, pick.color, pick.paint))
    : worn ? act([icon('check'), 'Надето'], '') : act(['Надеть'], 'go', () => account.equip(pick.car, pick.color, pick.paint));

  // Вещи вкладки: картинка, название и цена / «есть» / «надето».
  const cell = (item: string, pic: Node, price: number, on: boolean) => h('button', { class: `tile ${item === focus ? 'on' : ''}`, 'data-k': item, onclick: () => { choose(item); render(); } },
    h('span', { class: 'pic' }, pic),
    h('span', { class: 'nm' }, item === 'team' ? 'Командный' : item === 'native' ? 'Родная' : itemName(item)),
    on ? h('span', { class: 'st got' }, icon('check'), 'надето') : owned(item) || price === 0 ? h('span', { class: 'st' }, 'есть')
      : item in CARS ? h('span', { class: 'st' }, icon('lock'), `этап ${unlockStage(item as CarId) + 1}`) : price === Infinity ? h('span', { class: 'st' }, icon('lock'), 'трофей') : h('span', { class: 'st' }, coins(price)));
  const dot = (bg: string) => h('i', { class: 'sw', style: `background:${bg}` });
  const goods = tab === 'car' ? CAR_IDS.map((id) => cell(id, carPic(id, { color: null, paint: null }), 1, s.car === id))
    : tab === 'color' ? [cell('team', dot('linear-gradient(90deg, var(--red) 50%, var(--blue) 50%)'), 0, s.color === null),
      ...COLORS.map((c) => cell(c.id, dot(c.hex), priceOf(c.id), s.color === c.id)), ...TROPHIES.map((c) => cell(c.id, dot(c.hex), Infinity, s.color === c.id))]
    : [cell('native', carPic(pick.car, { ...pick, paint: null }), 0, s.paint === null), ...PAINTS.map((p) => cell(p.id, carPic(pick.car, { ...pick, paint: p.id }), p.price, s.paint === p.id))];

  swap(root,
    h('header', { class: 'top' }, iconButton('back', 'Закрыть магазин', closeAccount), h('h1', {}, 'Магазин'), h('span', { style: 'font-size: var(--t-l)', 'aria-label': coinsText(s.coins) }, coins(s.coins))),
    h('main', { class: 'split rev fill' },
      h('section', { class: 'panel' },
        h('div', { class: 'stage' }, carPic(pick.car, pick, 0, false, 900),
          h('div', { class: 'cap' }, h('b', {}, CARS[pick.car].name), h('span', {}, `${pick.color ? itemName(pick.color).toLowerCase() : 'цвет команды'}${pick.paint ? `, ${itemName(pick.paint).toLowerCase()}` : ''}`))),
        action, problem && h('div', { class: 'err', role: 'alert' }, problem)),
      h('section', { class: 'panel' },
        h('div', { class: 'tabs' }, ...TABS.map(([t, label]) => h('button', { class: t === tab ? 'on' : '', 'data-k': t, 'aria-pressed': String(t === tab), onclick: () => { tab = t; render(); } }, label))),
        h('div', { class: 'goods scroll fill', 'data-k': `goods-${tab}` }, ...goods))));
}
