// Физика против docs/crash-it-physics.md: параметры тел и суставов, поведение на земле и в воздухе,
// проваливание сквозь стены, качели, цена шага. Запуск: qa/run.sh sim/physics.ts
import { Vec2, WheelJoint, RevoluteJoint } from 'planck';
import { Match } from '../../src/sim/match';
import { CAR, DEG, WORLD } from '../../src/sim/config';
import { arenaNames, fmt, idle, inside, newMatch, place, runUntil, seed, skipCountdown, REF_ARENA } from './lib';

let fails = 0;
function check(name: string, ok: boolean, info = '') {
  if (!ok) fails++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`);
}
const near = (a: number, b: number, tol = 0.02) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const decided = (m: Match) => m.result !== null;
seed(2);

// 1. Параметры собранной машинки (читаются из тел planck, а не из config).
{
  const m = newMatch('pvp', REF_ARENA);
  const c = m.cars[0];
  const g = m.world.getGravity();
  check('гравитация −9.81 [разбор]', near(g.y, -9.81) && g.x === 0, `${g.y}`);
  check('шаг 0.02, итерации 8/3 [разбор]', WORLD.dt === 0.02 && WORLD.velocityIterations === 8 && WORLD.positionIterations === 3);
  check('масса кузова 1.0', near(c.body.getMass(), 1), fmt(c.body.getMass(), 3));
  check('масса заднего колеса 1.0, переднего 1.5', near(c.wheels[0].getMass(), 1) && near(c.wheels[1].getMass(), 1.5), `${fmt(c.wheels[0].getMass(), 3)} / ${fmt(c.wheels[1].getMass(), 3)}`);
  check('масса головы 0.5, гравитация ×−0.1', near(c.head.getMass(), 0.5) && near(c.head.getGravityScale(), -0.1), `${fmt(c.head.getMass(), 3)}, ×${c.head.getGravityScale()}`);
  check('угловое сопротивление кузова 0.05', near(c.body.getAngularDamping(), 0.05), `${c.body.getAngularDamping()}`);
  const wr = (c.wheels[0].getFixtureList()!.getShape() as any).getRadius();
  check('радиус колеса 0.49', near(wr, 0.49), fmt(wr, 3));
  const wf = c.wheels[0].getFixtureList()!.getFriction();
  check('трение колеса 5', near(wf, 5), `${wf}`);
  const base = Math.abs(c.wheels[1].getPosition().x - c.wheels[0].getPosition().x);
  check('колёсная база ≈1.96', near(base, 1.96, 0.03), fmt(base));
  let wj = 0, rj = 0;
  for (let j = m.world.getJointList(); j; j = j.getNext()) {
    if (j instanceof WheelJoint && (j.getBodyA() === c.body || j.getBodyB() === c.body)) {
      wj++;
      check(`подвеска ${wj}: 8 Гц, 0.9, мотор сустава выключен`, near(j.getSpringFrequencyHz(), 8) && near(j.getSpringDampingRatio(), 0.9) && !j.isMotorEnabled(),
        `${j.getSpringFrequencyHz()} Гц, ${j.getSpringDampingRatio()}`);
    }
    if (j instanceof RevoluteJoint && (j.getBodyB() === c.head)) {
      rj++;
      check('шея: предел ±10°', j.isLimitEnabled() && near(j.getLowerLimit(), -10 * DEG) && near(j.getUpperLimit(), 10 * DEG), `${fmt(j.getLowerLimit() / DEG, 1)}…${fmt(j.getUpperLimit() / DEG, 1)}°`);
    }
  }
  check('у машинки 2 колеса на пружинах и шея', wj === 2 && rj === 1);
  // Синяя — зеркало красной.
  const b = m.cars[1];
  const dx0 = c.wheels[1].getPosition().x - c.body.getPosition().x, dx1 = b.wheels[1].getPosition().x - b.body.getPosition().x;
  check('синяя — зеркальная копия красной', near(dx0, -dx1, 0.01), `перёд красной ${fmt(dx0)}, синей ${fmt(dx1)}`);
}

// 2. Поведение на ровном полу купола (x≈0): газ с места.
{
  const m = newMatch('pvp', REF_ARENA);
  skipCountdown(m);
  const c = m.cars[0];
  place(c, -1, m.arena.floorY + 1.1, 0);
  runUntil(m, idle, () => false, 1);
  const x0 = c.body.getPosition().x;
  let vmax = 0, tFlip = -1, tilt45 = -1, t = 0;
  const log: string[] = [];
  while (t < 4 && !decided(m)) {
    m.update(WORLD.dt, [1, 0]);
    t += WORLD.dt;
    const v = c.body.getLinearVelocity().x;
    vmax = Math.max(vmax, v);
    const tl = Math.abs(c.tilt() / DEG);
    if (tilt45 < 0 && tl > 45) tilt45 = t;
    if (Math.round(t * 50) % 10 === 0) log.push(`${fmt(t, 1)}с v=${fmt(v, 1)} наклон=${fmt(c.tilt() / DEG, 0)}° ${c.grounded ? 'земля' : 'воздух'}`);
  }
  if (decided(m)) tFlip = t;
  console.log('  ·  газ с места на ровном: ' + log.join(' | '));
  console.log(`  ·  макс. скорость ${fmt(vmax, 1)} м/с, путь ${fmt(c.body.getPosition().x - x0, 1)} м, наклон >45° на ${fmt(tilt45, 2)} с, гибель ${tFlip < 0 ? 'нет за 4 с' : 'на ' + fmt(tFlip, 2) + ' с: ' + JSON.stringify(m.result)}`);
  check('газ с места на ровном не переворачивает сам за 2 с [наблюдение, сверить с оригиналом]', tFlip < 0 || tFlip > 2, `гибель на ${fmt(tFlip, 2)} с`);
}

// 3. Вращение в воздухе: машинка высоко, кнопка держится 1 с.
{
  const m = newMatch('pvp', REF_ARENA);
  skipCountdown(m);
  const c = m.cars[0];
  place(c, -10, 4, 0);
  let t = 0, w05 = 0;
  while (t < 0.6 && !decided(m)) { m.update(WORLD.dt, [1, 0]); t += WORLD.dt; if (t <= 0.5) w05 = c.body.getAngularVelocity() / DEG; }
  console.log(`  ·  в воздухе с кнопкой: угловая скорость кузова через 0.5 с ${fmt(w05, 0)}°/с, ограничения 50°/с в воздухе нет [разбор]`);
  check('в воздухе кнопка «вправо» крутит кузов против часовой', w05 > 50, `${fmt(w05, 0)}°/с`);
}

// 4. На земле вращение кузова мотором ограничено 50°/с: ставим машинку на задние колёса и смотрим.
// (Пропущено: на земле кузов крутят и колёса, чистый замер ограничения без отдельной сцены не выделить.)

// 5. Проваливание: случайные кнопки на каждой арене, на каждом шаге части машинок не должны оказаться внутри стен.
function solids(m: Match) {
  return [...m.arena.walls, ...m.arena.props];
}
function randomPolicy() {
  const st = [{ d: 0, t: 0 }, { d: 0, t: 0 }];
  return (_m: Match) => st.map((s) => {
    s.t -= WORLD.dt;
    if (s.t <= 0) { s.d = [-1, 0, 1, 1, -1][Math.floor(Math.random() * 5)]; s.t = 0.2 + Math.random() * 1.3; }
    return s.d;
  });
}
{
  let rounds = 0, steps = 0;
  const bad: string[] = [];
  const lengths: number[] = [];
  for (const name of arenaNames()) {
    for (let r = 0; r < 25; r++) {
      const m = newMatch('pvp', name);
      skipCountdown(m);
      const pol = randomPolicy();
      let t = 0;
      while (!decided(m) && t < 150) {
        m.update(WORLD.dt, pol(m));
        t += WORLD.dt; steps++;
        for (const c of m.cars) for (const [k, b] of [['кузов', c.body], ['колесо', c.wheels[0]], ['колесо', c.wheels[1]], ['шлем', c.head]] as const) {
          const p = b.getPosition();
          if (solids(m).some((poly) => inside(p, poly))) bad.push(`${name} раунд ${r}: ${k} машинки ${c.id} внутри стены в (${fmt(p.x)}, ${fmt(p.y)}) на ${fmt(m.roundTime, 1)} с`);
        }
        m.seesaws.forEach((s, i) => {
          if (!isFinite(m.arena.seesaws[i].limit)) return; // барабан утоплен в дно намеренно
          const p = s.body.getPosition();
          if (solids(m).some((poly) => inside(p, poly))) bad.push(`${name}: ось качелей внутри стены`);
        });
      }
      rounds++;
      lengths.push(decided(m) ? m.roundTime : 999);
    }
  }
  const uniq = [...new Set(bad.map((b) => b.replace(/ в \(.*$/, '')))];
  check(`проваливаний сквозь стены нет (${rounds} раундов, ${steps} шагов, случайные кнопки)`, bad.length === 0, uniq.slice(0, 8).join('; '));
  const hang = lengths.filter((l) => l > 120).length;
  lengths.sort((a, b) => a - b);
  console.log(`  ·  длина раунда при случайных кнопках: медиана ${fmt(lengths[lengths.length >> 1], 1)} с, 90% ${fmt(lengths[Math.floor(lengths.length * 0.9)], 1)} с, макс ${fmt(lengths[lengths.length - 1], 1)} с`);
  check('раунд не висит дольше 120 с', hang === 0, `${hang} раундов`);
}

// 6. Удар на большой скорости: машинку бросаем в боковую стену купола со скоростью 40 м/с.
for (const v of [20, 40, 60]) {
  const m = newMatch('pvp', REF_ARENA);
  skipCountdown(m);
  const c = m.cars[0];
  place(m.cars[1], 9, m.arena.floorY + 1.1, 0);
  place(c, 8, 1, 0);
  for (const b of [c.body, ...c.wheels, c.head]) b.setLinearVelocity(Vec2(v, 0));
  let out = false;
  for (let i = 0; i < 50; i++) {
    m.update(WORLD.dt, [0, 0]);
    for (const b of [c.body, ...c.wheels, c.head]) if (solids(m).some((p) => inside(b.getPosition(), p))) out = true;
  }
  check(`бросок в стену ${v} м/с: сквозь стену не прошла`, !out, JSON.stringify(m.result));
}

// 7. Качели: ось остаётся на месте, качели не проваливаются под пол.
for (const name of arenaNames()) {
  const m0 = newMatch('pvp', name);
  if (m0.seesaws.length === 0) continue;
  let maxShift = 0;
  for (let r = 0; r < 10; r++) {
    const m = newMatch('pvp', name);
    const p0 = m.seesaws.map((s) => s.body.getPosition().clone());
    skipCountdown(m);
    const pol = randomPolicy();
    runUntil(m, (mm) => { m.seesaws.forEach((s, i) => { maxShift = Math.max(maxShift, Vec2.distance(s.body.getPosition(), p0[i])); }); return pol(mm); }, decided, 60);
  }
  check(`${name}: ось качелей не уезжает`, maxShift < 0.05, `макс. сдвиг ${fmt(maxShift, 3)} м`);
}

// 8. Цена шага физики (Node, M1 Pro): чтобы оценить запас на слабом телефоне.
{
  const N = 5000;
  let m = newMatch('pvp', REF_ARENA), steps = 0, ms = 0;
  const pol = randomPolicy();
  while (steps < N) {
    if (m.phase !== 'play') { m = newMatch('pvp', REF_ARENA); skipCountdown(m); }
    const t0 = performance.now();
    m.update(WORLD.dt, pol(m));
    ms += performance.now() - t0;
    steps++;
  }
  ms /= N;
  console.log(`  ·  шаг физики (две машинки, арена): ${fmt(ms, 3)} мс на M1 Pro; бюджет кадра 16.7 мс`);
}

console.log(fails ? `\nПровалов: ${fails}` : '\nВсе проверки прошли');
void CAR; void skipCountdown;
