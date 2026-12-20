// Общие помощники сценариев: воспроизводимый Math.random, выбор арены, перестановка машинки, прогон времени.
import { Vec2 } from 'planck';
import { Match, Mode } from '../../src/sim/match';
import type { Car } from '../../src/sim/car';
import { WORLD } from '../../src/sim/config';
import type { BotLevel } from '../../src/sim/config';
import type { CarId } from '../../src/sim/cars';
import { buildArenas } from '../../src/sim/arenas';

// Mulberry32: один и тот же seed даёт те же арены, мешок и броски монетки бота.
export function seed(s: number) {
  let a = s >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Any = any; // eslint-disable-line
// Новый раунд на арене с нужным именем (через внутренний мешок Match).
export function onArena(m: Match, name: string) {
  const idx = buildArenas().findIndex((a) => a.name === name);
  if (idx < 0) throw new Error('нет арены ' + name);
  // Чередуем «turn», как в партии (у «Двух площадок» верхний старт меняется каждый раз), иначе каждый новый Match стартует с turn 0.
  (m as Any).plays[idx] = turnCounter[name] = (turnCounter[name] ?? -1) + 1; // nextArena прибавит 1 и возьмёт turn = это число
  (m as Any).bag = [idx];
  (m as Any).newRound();
}
const turnCounter: Record<string, number> = {};

export function arenaNames(): string[] {
  return buildArenas().map((a) => a.name);
}

// Опорная арена для сценариев правил и физики: простая капсула без элементов. Сменят арены — поправить здесь.
export const REF_ARENA = 'Капсула';

export function newMatch(mode: Mode, arena?: string, level?: BotLevel, cars?: [CarId, CarId]): Match {
  const m = new Match(mode, level, null, cars);
  if (arena) onArena(m, arena);
  return m;
}

// Пропустить отсчёт: сразу фаза игры.
export function skipCountdown(m: Match) {
  while (m.phase === 'countdown') m.update(WORLD.dt, [0, 0]);
}

// Жёстко перенести машинку целиком: кузов в (x, y) с углом a, остальные тела — с той же жёсткой трансформацией.
export function place(car: Car, x: number, y: number, a: number) {
  const b0 = car.body.getPosition().clone(), a0 = car.body.getAngle();
  const da = a - a0, c = Math.cos(da), s = Math.sin(da);
  for (const b of [car.body, ...car.wheels, car.head]) {
    const p = b.getPosition();
    const rx = p.x - b0.x, ry = p.y - b0.y;
    b.setTransform(Vec2(x + rx * c - ry * s, y + rx * s + ry * c), b.getAngle() + da);
    b.setLinearVelocity(Vec2(0, 0));
    b.setAngularVelocity(0);
    b.setAwake(true);
  }
}

export type Policy = (m: Match, t: number) => number[];

// Шаг по 0.02 реальной секунды, пока не наступит условие или не кончится лимит (секунды реального времени).
export function runUntil(m: Match, policy: Policy, until: (m: Match) => boolean, limit: number): number {
  let t = 0;
  while (t < limit) {
    if (until(m)) return t;
    m.update(WORLD.dt, policy(m, t));
    t += WORLD.dt;
  }
  return -1;
}

export const idle: Policy = () => [0, 0];

// Точка внутри многоугольника (чётность пересечений).
export function inside(p: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

export const fmt = (n: number, d = 2) => n.toFixed(d);
