// Пять машинок: параметры собранных тел против карточек, газ с места, вращение в воздухе,
// «на крыше без шлема» (перевёрнутая машинка обязана погибнуть), дуэли машинок между собой.
// Запуск: qa/run.sh sim/cars.ts [раундов на пару в дуэлях]
import { Match } from '../../src/sim/match';
import { Bot } from '../../src/sim/bot';
import { CAR_IDS, CARS, CarId } from '../../src/sim/cars';
import { DEG, WORLD } from '../../src/sim/config';
import { fmt, idle, newMatch, place, REF_ARENA, runUntil, seed, skipCountdown } from './lib';

seed(11);
const N = Number(process.argv[2] ?? 20);
let fails = 0;
const check = (n: string, ok: boolean, info = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}${info ? ' — ' + info : ''}`); };
const near = (a: number, b: number, t = 0.03) => Math.abs(a - b) <= t * Math.max(1, Math.abs(b));
const decided = (m: Match) => m.result !== null;
const solo = (id: CarId) => newMatch('pvp', REF_ARENA, undefined, [id, id]);

for (const id of CAR_IDS) {
  const S = CARS[id];
  console.log(`\n== ${S.name} (${id})`);
  // 1. Тела собраны по карточке.
  {
    const m = solo(id), c = m.cars[0];
    const r = (c.wheels[0].getFixtureList()!.getShape() as any).getRadius();
    check('масса кузова, колёс, радиус колеса по карточке',
      near(c.wheels[0].getMass(), S.wheelMass[0]) && near(c.wheels[1].getMass(), S.wheelMass[1]) && near(r, S.wheelR),
      `кузов ${fmt(c.body.getMass())} (карточка ${S.bodyMass}), колёса ${fmt(c.wheels[0].getMass())}/${fmt(c.wheels[1].getMass())}, радиус ${fmt(r)}`);
  }
  // 2. Газ с места на ровном дне опорной арены.
  {
    const m = solo(id), c = m.cars[0];
    skipCountdown(m);
    place(m.cars[1], 9, m.arena.floorY + 2, 0);
    place(c, -3, m.arena.floorY + 1.3, 0);
    runUntil(m, idle, () => false, 1);
    let t = 0, vmax = 0, flipT = -1, airT = 0;
    while (t < 3 && !decided(m)) {
      m.update(WORLD.dt, [1, 0]); t += WORLD.dt;
      vmax = Math.max(vmax, c.body.getLinearVelocity().x);
      if (flipT < 0 && Math.abs(c.tilt()) > 90 * DEG) flipT = t;
      if (!c.grounded) airT += WORLD.dt;
    }
    console.log(`  ·  газ с места 3 с: макс. скорость ${fmt(vmax, 1)} м/с, перевернулась (>90°) ${flipT < 0 ? 'нет' : 'на ' + fmt(flipT, 2) + ' с'}, в воздухе ${fmt(airT, 1)} с, ${decided(m) ? 'погибла на ' + fmt(t, 2) + ' с' : 'жива'}`);
  }
  // 3. Вращение в воздухе.
  {
    const m = solo(id), c = m.cars[0];
    skipCountdown(m);
    place(c, -2, 3, 0);
    let t = 0;
    while (t < 0.5 && !decided(m)) { m.update(WORLD.dt, [1, 0]); t += WORLD.dt; }
    console.log(`  ·  в воздухе с кнопкой: ${fmt(c.body.getAngularVelocity() / DEG, 0)}°/с через 0.5 с`);
  }
  // 4. Перевёрнутую машинку опускаем на ровный пол с 0.3 м: шлем обязан коснуться пола.
  {
    let alive = 0;
    const tilts = [180, 160, 200, 140, 220];
    for (const deg of tilts) {
      const m = solo(id), c = m.cars[0];
      skipCountdown(m);
      place(m.cars[1], 9, m.arena.floorY + 2, 0);
      place(c, -1, m.arena.floorY + 1.4, deg * DEG);
      runUntil(m, idle, decided, 4);
      if (!(m.result?.loser === 0)) alive++;
    }
    check('перевёрнутая на крышу (140–220°) погибает', alive === 0, `${alive} из ${tilts.length} остались живы`);
  }
}

// 5. Дуэли машинок: каждая пара, обе стороны, средние боты, моторы игрока, разные арены.
console.log(`\n== Дуэли машинок (средний бот за обе, ${N} раундов на пару и сторону, арены по кругу)`);
const ARENAS = ['Капсула', 'Мост', 'Большие качели', 'Плато', 'Ярусы', 'Два острова'];
const wins: Record<string, number> = {}, games: Record<string, number> = {};
const pairRes: string[] = [];
for (const a of CAR_IDS) for (const b of CAR_IDS) {
  if (a === b) continue;
  let aw = 0, bw = 0;
  for (let r = 0; r < N; r++) {
    const m = newMatch('pvp', ARENAS[r % ARENAS.length], undefined, [a, b]);
    const bots = [new Bot('medium'), new Bot('medium')];
    bots.forEach((x) => x.reset());
    skipCountdown(m);
    while (!m.result && m.roundTime < 60) m.update(WORLD.dt, bots.map((x, i) => (Math.random() < 0.03 ? 0 : x.decide(m, i, WORLD.dt))));
    if (m.result?.loser === 1) aw++;
    if (m.result?.loser === 0) bw++;
  }
  wins[a] = (wins[a] ?? 0) + aw; wins[b] = (wins[b] ?? 0) + bw;
  games[a] = (games[a] ?? 0) + aw + bw; games[b] = (games[b] ?? 0) + aw + bw;
  pairRes.push(`${CARS[a].name}(лев) – ${CARS[b].name}(прав) ${aw}:${bw}`);
}
console.log('  ' + pairRes.join('; '));
for (const id of CAR_IDS) console.log(`  ${CARS[id].name.padEnd(6)} выигрывает ${fmt((100 * wins[id]) / Math.max(1, games[id]), 0)}% решённых раундов`);
console.log(fails ? `\nПровалов: ${fails}` : '\nВсе проверки прошли');
