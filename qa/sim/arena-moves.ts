// Заезд на качели с обеих сторон и приземление после изгибов стен.
// Запуск: qa/run.sh sim/arena-moves.ts
import { Match } from '../../src/sim/match';
import { DEG, WORLD } from '../../src/sim/config';
import { arenaNames, fmt, newMatch, seed, skipCountdown } from './lib';

seed(4);
type Ctl = (m: Match, me: number, t: number) => number;
const levelInAir = (m: Match, me: number) => {
  const c = m.cars[me], tl = c.tilt() / DEG;
  if (!c.grounded && Math.abs(tl) > 8) return tl > 0 ? -1 : 1;
  return 0;
};

// 1. Качели: одна машинка едет через яму, другая стоит у себя на месте старта.
{
  const name = arenaNames().find((n) => /качел/i.test(n));
  if (!name) console.log('арены с качелями нет');
  else {
    console.log(`== ${name}: переезд через качели`);
    const ways: Record<string, (dir: number) => Ctl> = {
      'газ до упора': (dir) => () => dir,
      'газ, в воздухе выравнивать': (dir) => (m, me) => levelInAir(m, me) || dir,
      'газ 1 с, потом тихо (газ 0.3 с из 0.6)': (dir) => (_m, _me, t) => (t < 1 || t % 0.6 < 0.3 ? dir : 0),
    };
    for (const [wname, mk] of Object.entries(ways)) {
      for (const me of [0, 1]) for (const tilt of [0, 1, -1]) {
        const m = newMatch('pvp', name);
        const s = m.seesaws[0].body;
        if (tilt !== 0) s.setTransform(s.getPosition(), 0.32 * tilt); // 0 — как в игре на старте
        skipCountdown(m);
        const dir = me === 0 ? 1 : -1, ctl = mk(dir);
        const c = m.cars[me];
        let t = 0, maxProgress = -99, onSeesaw = false;
        const pit = m.arena.pits[0] ?? { x0: -6, x1: 6 };
        while (!m.result && t < 10) {
          const inp = [0, 0];
          inp[me] = ctl(m, me, t);
          m.update(WORLD.dt, inp);
          t += WORLD.dt;
          const x = c.body.getPosition().x * dir;
          maxProgress = Math.max(maxProgress, x);
          if (Math.abs(c.body.getPosition().x) < 4) onSeesaw = true;
          if (x > pit.x1 + 1.5 && c.grounded && Math.abs(c.tilt()) < 30 * DEG) break;
        }
        const x = c.body.getPosition().x * dir;
        const ok = x > pit.x1 + 1.5 && !m.result;
        const lowEnd = tilt === 0 ? 'качели как на старте' : (tilt > 0) === (me === 0) ? 'ближний конец внизу' : 'ближний конец вверху';
        console.log(`${ok ? 'OK  ' : 'FAIL'} ${me === 0 ? 'красный слева' : 'синий справа'}, ${lowEnd}, «${wname}»: ` +
          (ok ? `переехал за ${fmt(t, 1)} с` : m.result ? `погиб: ${JSON.stringify(m.result)} на ${fmt(m.roundTime, 1)} с, дальше всего x=${fmt(maxProgress, 1)}${onSeesaw ? ', был на качелях' : ', до качелей не доехал'}`
            : `не переехал за 10 с, стоит x=${fmt(x, 1)}, наклон ${fmt(c.tilt() / DEG, 0)}°`));
      }
    }
  }
}

// 2. Приземление после изгибов: едем от соперника к стене T секунд, потом отпускаем (или выравниваем в воздухе).
console.log('\n== Изгибы: разгон к своей стене, потом кнопку отпустили / выравниваем в воздухе');
for (const name of arenaNames()) {
  const row: string[] = [];
  for (const mode of ['отпустил', 'выравнивал'] as const) {
    let dead = 0, total = 0;
    const deaths: string[] = [];
    for (let T = 0.5; T <= 3.01; T += 0.25) {
      const m = newMatch('pvp', name);
      skipCountdown(m);
      let t = 0;
      while (!m.result && t < T + 5) {
        const d = t < T ? -1 : mode === 'выравнивал' ? levelInAir(m, 0) : 0;
        m.update(WORLD.dt, [d, 0]);
        t += WORLD.dt;
      }
      total++;
      if (m.result && m.result.loser === 0) { dead++; deaths.push(`${fmt(T, 2)}с→${m.result.reason}`); }
    }
    row.push(`${mode}: погиб ${dead}/${total}${deaths.length ? ' (' + deaths.slice(0, 4).join(', ') + ')' : ''}`);
  }
  console.log(`${name.padEnd(16)} ${row.join(' | ')}`);
}
