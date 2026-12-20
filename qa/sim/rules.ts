// Правила: касание шлемом, шлем о шлем, первое касание решает, вода, счёт до 5, отсчёт, вылет за экран.
// Запуск: qa/run.sh sim/rules.ts
import { Vec2 } from 'planck';
import { Match } from '../../src/sim/match';
import { CAR, RULES, WORLD } from '../../src/sim/config';
import { arenaNames, fmt, idle, newMatch, onArena, place, runUntil, seed, skipCountdown, REF_ARENA } from './lib';

let fails = 0;
function check(name: string, ok: boolean, info = '') {
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
}
const decided = (m: Match) => m.result !== null;
const settle = (m: Match, s = 1) => runUntil(m, idle, () => false, s);

seed(1);
const DOME = REF_ARENA;

// 1. Шлем о пол: перевёрнутая машинка падает головой вниз.
{
  const m = newMatch('pvp', DOME);
  skipCountdown(m);
  const sp = m.arena.spawns[0];
  place(m.cars[0], sp.x, sp.y + 2.5, Math.PI);
  runUntil(m, idle, decided, 3);
  check('шлем о пол: очко сопернику', m.result?.loser === 0 && m.score[0] === 0 && m.score[1] === 1, JSON.stringify(m.result) + ' счёт ' + m.score);
}

// 2. Шлем о шлем: синяя перевёрнута над красной, головы на одной вертикали.
{
  const m = newMatch('pvp', DOME);
  skipCountdown(m);
  settle(m, 1);
  const red = m.cars[0], blue = m.cars[1];
  // Обе в воздухе слева от полки, синяя летит вниз головой на голову красной.
  place(red, -11, 1, 0);
  const rh = red.head.getPosition();
  place(blue, rh.x, rh.y + 3, Math.PI);
  const bh = blue.head.getPosition();
  place(blue, blue.body.getPosition().x + (rh.x - bh.x), blue.body.getPosition().y, Math.PI);
  for (const b of [blue.body, ...blue.wheels, blue.head]) b.setLinearVelocity(Vec2(0, -12));
  runUntil(m, idle, decided, 3);
  check('шлем о шлем: ничья, счёт 0:0', m.result?.loser === -1 && m.result.reason === 'шлем о шлем' && m.score.join() === '0,0', JSON.stringify(m.result) + ' счёт ' + m.score);
}

// 3. Шлем о кузов соперника: синяя повёрнута на 90° (шлем смотрит влево) и летит шлемом в бок красной.
{
  const m = newMatch('pvp', DOME);
  skipCountdown(m);
  const red = m.cars[0], blue = m.cars[1];
  place(red, -4, m.arena.floorY + 1.1, 0);
  runUntil(m, idle, () => false, 0.5);
  const rb = red.body.getPosition();
  place(blue, rb.x + 4, rb.y + 0.1, Math.PI / 2);
  for (const b of [blue.body, ...blue.wheels, blue.head]) b.setLinearVelocity(Vec2(-9, 1));
  runUntil(m, idle, decided, 3);
  check('шлем о кузов соперника: очко красному', m.result?.loser === 1 && m.score.join() === '1,0', JSON.stringify(m.result) + ' счёт ' + m.score);
}

// 4. Первое касание решает: после очка второе касание ничего не меняет.
{
  const m = newMatch('pvp', DOME);
  skipCountdown(m);
  const s0 = m.arena.spawns[0], s1 = m.arena.spawns[1];
  place(m.cars[0], s0.x, s0.y + 2.5, Math.PI);
  runUntil(m, idle, decided, 3);
  place(m.cars[1], s1.x, s1.y + 2.5, Math.PI);
  runUntil(m, idle, (mm) => mm.phase === 'countdown', 5);
  check('второе касание после очка не считается', m.score.join() === '0,1', 'счёт ' + m.score);
}

// 5. Отсчёт: кнопки не действуют (сравнение с прогоном без кнопок, тот же seed).
{
  const xs: number[] = [];
  for (const inp of [[0, 0], [1, -1]]) {
    seed(5);
    const m = newMatch('pvp', DOME);
    while (m.phase === 'countdown') m.update(WORLD.dt, inp);
    xs.push(m.cars[0].body.getPosition().x);
  }
  check('во время отсчёта кнопки не действуют', Math.abs(xs[0] - xs[1]) < 0.01, `разница ${fmt(xs[1] - xs[0], 4)} м (последний шаг отсчёта уже с газом)`);
}
// 5б. Машинки не должны сами съезжать со старта (наблюдение, не правило из разбора).
for (const name of arenaNames()) {
  const m = newMatch('pvp', name);
  const x0 = m.cars[0].body.getPosition().x;
  while (m.phase === 'countdown') m.update(WORLD.dt, [0, 0]);
  const dx = m.cars[0].body.getPosition().x - x0;
  check(`${name}: на отсчёте машинка стоит на месте без кнопок`, Math.abs(dx) < 0.3, `сдвиг ${fmt(dx)} м`);
}

// 6. Вода: стоит 15 с, потом 0.45 м/с.
{
  const m = newMatch('pvp', DOME);
  skipCountdown(m);
  const w0 = m.waterY;
  runUntil(m, idle, (mm) => mm.roundTime >= 14.9, 20);
  const w15 = m.waterY;
  runUntil(m, idle, (mm) => mm.roundTime >= 19.9 || decided(mm), 10);
  const rate = (m.waterY - w15) / (m.roundTime - 14.9);
  check('вода стоит первые 15 с', Math.abs(w15 - w0) < 1e-9, `сдвиг ${fmt(w15 - w0, 3)}`);
  check('вода поднимается 0.45 м/с', Math.abs(rate - RULES.waterSpeed) < 0.02, `${fmt(rate, 3)} м/с`);
}

// 7. Сколько ждать воду, если никто не жмёт: по каждой арене.
for (const name of arenaNames()) {
  const m = newMatch('pvp', name);
  skipCountdown(m);
  const t = runUntil(m, idle, decided, 200);
  const start = m.arena.floorY;
  console.log(`  ·  ${name.padEnd(18)} стоя на месте раунд кончился за ${t < 0 ? '>200' : fmt(m.roundTime, 1)} с: ${JSON.stringify(m.result)}; пол ${start}, вода в начале ниже пола на ${RULES.waterStartBelowFloor}`);
}

// 8. Счёт до 5, потом конец партии, лишних очков нет.
{
  const m = newMatch('pvp');
  for (let r = 0; r < 6 && m.phase !== 'matchover'; r++) {
    skipCountdown(m);
    const sp = m.arena.spawns[1];
    place(m.cars[1], sp.x, sp.y + 2.5, Math.PI);
    runUntil(m, idle, (mm) => mm.phase === 'countdown' || mm.phase === 'matchover', 10);
  }
  check('партия кончается на 5:0', m.phase === 'matchover' && m.score.join() === '5,0', `фаза ${m.phase}, счёт ${m.score}`);
  runUntil(m, idle, () => false, 5);
  check('после конца партии ничего не меняется', m.phase === 'matchover' && m.score.join() === '5,0');
}

// 9. Красный жмёт «влево» без остановки: раунд должен закончиться (вылет, вода или переворот), не зависнуть.
for (const name of arenaNames()) {
  const m = newMatch('pvp', name);
  skipCountdown(m);
  const t = runUntil(m, () => [-1, 0], decided, 90);
  check(`${name}: газ влево до упора — раунд кончается`, t >= 0, `${JSON.stringify(m.result)} через ${fmt(m.roundTime, 1)} с`);
}

// 10. Голова над кузовом в покое: ничего не касается (не умираем сами по себе).
for (const name of arenaNames()) {
  const m = newMatch('pvp', name);
  skipCountdown(m);
  runUntil(m, idle, decided, 10);
  check(`${name}: 10 с стоим, никто не погиб`, !decided(m), JSON.stringify(m.result));
}

console.log(fails ? `\nПровалов: ${fails}` : '\nВсе проверки прошли');
void CAR;
