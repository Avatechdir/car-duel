// Экран матча: табло, кнопки управления, пауза, итоги. Сцена каждый кадр передаёт состояние,
// элементы перерисовываются, только когда их часть состояния изменилась. Вид — ui.css, раздел 6.
import { CARS, type CarId } from '../../sim/cars';
import { TEAM_LOOK } from '../shopCatalog';
import { carPic, flag, h, icon, iconButton } from './dom';
import { soundRows } from './settings';

export interface HudButton { label: string; action: () => void; primary?: boolean }
export interface Gain { label: string; value?: string; bad?: boolean; swatch?: string }
export interface HudState {
  score: [number, number];
  goal: number; // до скольких очков
  names: [string, string];
  flags?: [string | null, string | null]; // страны игроков
  water: number | null; // секунд до воды, null — уже поднимается
  under: string; // строка под табло: арена, связь
  count: string; // отсчёт по центру
  call: { team: number; title: string; note: string } | null; // чьё очко
  cover: null | { kind: 'pause' | 'over' | 'turn'; title: string; gains: Gain[]; note: string; buttons: HudButton[]; say?: string; car?: CarId };
  pads: { player: number; dir: number; x: number; y: number; w: number; h: number; on: boolean }[];
}

export class Hud {
  private root = h('div', { class: 'ui hud' });
  private parts: Record<string, { key: string; el: HTMLElement | null }> = {};

  constructor(private onPause: () => void) {
    document.body.append(this.root);
  }

  destroy() {
    this.root.remove();
  }

  private part(name: string, state: unknown, make: () => HTMLElement | null) {
    const key = JSON.stringify(state), old = this.parts[name];
    if (old?.key === key) return;
    const el = make();
    if (old?.el && el) old.el.replaceWith(el);
    else if (el) this.root.append(el);
    else old?.el?.remove();
    this.parts[name] = { key, el };
  }

  set(s: HudState) {
    const over = s.cover?.kind === 'over';
    this.part('bug', over || s.cover?.kind === 'turn' ? null : [s.score, s.names, s.flags, s.water], () => (over || s.cover?.kind === 'turn' ? null : bug(s, true)));
    this.part('under', s.cover ? '' : s.under, () => (s.under && !s.cover ? h('div', { class: 'under' }, s.under) : null));
    this.part('count', s.cover ? '' : s.count, () => (s.count && !s.cover ? h('div', { class: 'count' }, h('b', {}, s.count)) : null));
    this.part('call', s.cover ? null : s.call, () => (s.call && !s.cover
      ? h('div', { class: `call ${s.call.team < 0 ? '' : `p${s.call.team + 1}`}`, role: 'status' }, h('b', {}, s.call.title), s.call.note) : null));
    const pads = s.cover ? [] : s.pads;
    this.part('pads', pads, () => h('div', {}, ...pads.map((p) => h('div', { class: `pad p${p.player + 1} ${p.on ? 'on' : ''}`, style: `left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px` }, icon(p.dir < 0 ? 'left' : 'right')))));
    this.part('pause', !!s.cover, () => (s.cover ? null : iconButton('pause', 'Пауза', this.onPause, 'pause')));
    this.part('cover', s.cover && { ...s.cover, score: s.score, names: s.names, flags: s.flags }, () => (s.cover ? cover(s, s.cover) : null));
  }
}

function bug(s: HudState, timer: boolean): HTMLElement {
  const team = (i: 0 | 1) => h('div', { class: `t p${i + 1}` }, s.flags?.[i] && flag(s.flags[i]), h('span', { class: 'nm' }, s.names[i]), h('span', { class: 'n' }, String(s.score[i])),
    h('span', { class: 'pips' }, ...Array.from({ length: s.goal }, (_, k) => h('i', { class: k < s.score[i] ? 'on' : '' }))));
  const water = s.water === null ? 'Вода' : String(s.water);
  return h('div', { class: 'bug', 'aria-label': `${s.names[0]} ${s.score[0]}, ${s.names[1]} ${s.score[1]}` }, team(0),
    h('div', { class: `mid ${s.water === null && timer ? 'wet' : ''}` }, timer && icon('drop'), timer ? water : ''), team(1));
}

function cover(s: HudState, c: NonNullable<HudState['cover']>): HTMLElement {
  if (c.kind === 'turn') return h('div', { class: 'cover turn' }, icon('turn'), h('h1', {}, c.title));
  return h('div', { class: 'cover' },
    h('h1', {}, c.title),
    c.kind === 'over' && bug(s, false),
    c.kind === 'pause' && soundRows(),
    h('div', { class: 'haul' }, c.car && h('div', { class: 'won' }, carPic(c.car, TEAM_LOOK), h('b', {}, `Открыта: ${CARS[c.car].name}`)), (c.gains.length > 0 || !!c.note) && h('div', { class: 'gain', role: 'status' },
      ...c.gains.flatMap((g) => [h('span', {}, g.label), h('b', { class: g.bad ? 'bad' : '' }, g.swatch ? h('i', { class: 'sw', style: `background:${g.swatch}` }) : h('span', { class: 'sum' }, icon('coin'), g.value ?? ''))]),
      !!c.note && h('p', {}, c.note))),
    c.say && h('p', { class: 'say' }, `«${c.say}»`),
    h('div', { class: 'btns' }, ...c.buttons.map((b) => h('button', { class: `btn ${b.primary ? 'go' : ''}`, onclick: b.action }, b.label))));
}
