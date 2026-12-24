// Витрина: все элементы интерфейса во всех состояниях. Открывается с сервера разработки: /kit.html.
// В сборку игры не входит.
import { buildArenas } from '../../sim/arenas';
import { RACERS } from '../../sim/racers';
import { TEAM_LOOK } from '../shopCatalog';
import { arenaPic, carPic, coins, h, icon, iconButton } from './dom';
import { Hud, type HudState } from './hud';
import { tourMap } from './map';
import { soundRows } from './settings';
import './ui.css';

const none = () => {};
const css = document.createElement('style');
css.textContent = `body{margin:0;background:var(--ink)} .kit{max-width:1120px;margin:auto;padding:24px 16px 60px;display:grid;gap:36px} .kit section{display:grid;gap:12px;min-width:0}
.kit h1{font:800 italic 40px/1 var(--display)} .kit h2{font:800 italic 24px/1 var(--display)} .row{display:flex;flex-wrap:wrap;gap:16px;align-items:center}
.col{display:grid;gap:6px;justify-items:start;font-size:14px;color:var(--dim)} .col>.box0{width:92px;height:56px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--line)}
.tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));grid-auto-rows:112px;gap:8px} .duo{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(500px,100%),1fr));gap:16px;align-items:center} .duo>*{min-width:0}
.demo{position:relative;height:440px;transform:translateZ(0);overflow:hidden;border-radius:4px;background:url(/gfx/bg/desert.webp) center/cover} .demo .hud{position:absolute}`;
document.head.append(css);

const sec = (title: string, note: string, ...kids: Node[]) => h('section', {}, h('h2', {}, title), h('p', { class: 'dim' }, note), ...kids);
const row = (...kids: Node[]) => h('div', { class: 'row' }, ...kids);
const col = (name: string, el: Node) => h('div', { class: 'col' }, el, name);
const paint = (v: string, name: string) => col(name, h('div', { class: 'box0', style: `background:var(--${v})` }));
const tile = (cls: string, pic: Node, name: string, st: Node) => h('button', { class: `tile ${cls}`, onclick: none }, h('span', { class: 'pic' }, pic), h('span', { class: 'nm' }, name), st);
const st = (cls: string, ...k: (Node | string)[]) => h('span', { class: `st ${cls}` }, ...k);
const car = (id: 'zhuk' | 'taksa' | 'bizon') => carPic(id, TEAM_LOOK);

const base: HudState = { score: [3, 2], goal: 5, names: ['Вы', 'fjellkongen'], flags: [null, 'NO'], water: 9, under: '', count: '', call: null, cover: null, pads: [] };
const hud = (name: string, s: Partial<HudState>) => {
  const box = h('div', { class: 'demo' });
  const x = new Hud(none);
  x.set({ ...base, ...s });
  box.append(document.body.lastElementChild!); // экран матча сам ложится на страницу, переносим в рамку
  return h('div', { class: 'col', style: 'justify-items:stretch' }, box, name);
};
const btn = (label: string, primary = false) => ({ label, primary, action: none });
const map = (passed: number | null, shown: number) => h('div', { style: 'min-width:0' }, tourMap(passed, shown, none));

document.body.append(h('main', { class: 'ui kit' },
  h('h1', {}, 'Элементы интерфейса'),
  sec('Цвета', 'Жёлтый — одно главное действие на экране. Светлый — выбранное. Красный и синий — только игроки.',
    row(paint('ink', 'фон'), paint('panel', 'панель'), paint('raise', 'кнопка'), paint('bone', 'выбрано, текст'), paint('dim', 'второй текст'), paint('go', 'главное'), paint('red', 'игрок 1'), paint('blue', 'игрок 2'), paint('ok', 'удача'), paint('bad', 'ошибка'))),
  sec('Кнопки', 'Не ниже 44 пикселей.',
    row(h('button', { class: 'btn go' }, 'Старт'), h('button', { class: 'btn' }, 'В меню'), h('button', { class: 'btn', disabled: true }, icon('lock'), 'Победите: yuzu_88'), h('button', { class: 'btn chip' }, icon('shop'), 'Магазин', coins(300)), iconButton('back', 'Назад', none), iconButton('gear', 'Настройки', none))),
  sec('Вкладки и переключатели', 'Выбранная вкладка светлая.',
    h('div', { class: 'duo' }, h('div', { class: 'tabs' }, h('button', { class: 'on' }, 'Цвет'), h('button', {}, 'Раскраска')), soundRows())),
  sec('Карточки', 'Обычная, выбранная, закрытая, надетая, выбранная и надетая.',
    h('div', { class: 'tiles' }, tile('', car('zhuk'), 'Жук', st('', 'есть')), tile('on', car('zhuk'), 'Жук', st('', coins(500))), tile('off', car('bizon'), 'Бизон', st('', icon('lock'), 'этап 8')),
      tile('', car('taksa'), 'Такса', st('got', icon('check'), 'надето')), tile('on', car('taksa'), 'Такса', st('got', icon('check'), 'надето')))),
  sec('Список с местами', 'Для рейтинга: место, машинка, ник, очки. Своя строка светлая.',
    h('div', { class: 'ladder' }, ...RACERS.slice(0, 4).map((r, i) => h('button', { class: `tile ${i === 2 ? 'on' : ''}` }, h('span', { class: 'num' }, String(i + 1)), h('span', { class: 'pic' }, carPic(r.car, TEAM_LOOK)), h('span', { class: 'nm' }, r.name), st('', String(1840 - i * 65)))))),
  sec('Арены', 'Миниатюра рисуется тем же кодом, что и матч.',
    h('div', { class: 'arenas' }, ...buildArenas().slice(0, 4).map((a, i) => h('button', { class: `tile ${i ? '' : 'on'}` }, h('span', { class: 'thumb' }, arenaPic(a)), h('span', { class: 'nm' }, a.name))))),
  sec('Карта мирового тура', 'Пройден — цвет трофея и галочка, текущий — крупный, жёлтый и с флагом, закрыт — серый с номером, финал — кубок.', h('div', { class: 'duo' }, map(0, 0), map(3, 5)), map(10, 9)),
  sec('Матч', 'Всё в одной полосе сверху, центр свободен.',
    h('div', { class: 'duo' }, hud('Бой', { pads: [{ player: 0, dir: -1, x: 16, y: 240, w: 74, h: 74, on: false }, { player: 0, dir: 1, x: 104, y: 240, w: 74, h: 74, on: true }] }), hud('Вода поднимается', { water: null, under: 'Нет связи с соперником' }),
      hud('Отсчёт', { count: '3', under: 'Перевал', score: [0, 0] }), hud('Очко', { call: { team: 1, title: 'fjellkongen берёт очко', note: 'вода' } }), hud('Ничья', { call: { team: -1, title: 'Ничья', note: 'оба коснулись' } }),
      hud('Поверните телефон', { cover: { kind: 'turn', title: 'Поверните телефон', gains: [], note: '', buttons: [] } }),
      hud('Пауза', { cover: { kind: 'pause', title: 'Пауза', gains: [], note: '', buttons: [btn('В меню'), btn('Продолжить', true)] } }),
      hud('Первая победа на этапе', { score: [5, 2], cover: { kind: 'over', title: 'Победа', gains: [{ label: 'Приз этапа', value: '+150' }, { label: 'Новый цвет «Карамель»', swatch: '#c68642' }], note: '', buttons: [btn('Ещё раз'), btn('Дальше по карте', true)], say: RACERS[1].win, car: 'blokha' } }),
      hud('Поражение', { score: [2, 5], cover: { kind: 'over', title: 'Поражение', gains: [{ label: 'За матч', value: '+10' }, { label: 'Банк серии сгорел', value: '−400', bad: true }], note: '', buttons: [btn('В меню'), btn('Ещё раз', true)] } })))));
