// Бот против бота на каждой арене: метрики интересности игры.
// Обе машинки ведут экземпляры Bot в режиме pvp, мотор каждой — по её уровню (как у бота в игре), Сложному — усиление.
// Запуск: qa/run.sh sim/botduel.ts [раундов на пару] → таблица в консоль и qa/out/botduel/data.json для тепловых карт.
import { mkdirSync, writeFileSync } from 'node:fs';
import { Contact } from 'planck';
import { Match } from '../../src/sim/match';
import { Bot } from '../../src/sim/bot';
import type { Tag } from '../../src/sim/car';
import { BOT_LEVELS, BotLevel, DEG, WORLD } from '../../src/sim/config';
import { arenaNames, fmt, newMatch, place, seed, skipCountdown } from './lib';

seed(7);
const N = Number(process.argv[2] ?? 100);
const PAIRS: [BotLevel, BotLevel][] = [['easy', 'easy'], ['medium', 'medium'], ['hard', 'hard'], ['medium', 'hard'], ['hard', 'medium'], ['easy', 'hard'], ['hard', 'easy']];
const CELL = 0.5, LIMIT = 90;

type End = 'удар шлемом о соперника' | 'перевернул соперник' | 'сам перевернулся' | 'вода' | 'за экраном' | 'ничья';
interface Round {
  pair: string; levels: [BotLevel, BotLevel]; len: number; end: End; loser: number; winnerSide: 'left' | 'right' | 'none';
  highStart: number; // у «Двух площадок»: кто стартовал наверху (0/1), иначе -1
  contacts: number; firstContact: number; water: boolean;
  death?: { x: number; y: number; end: End };
  upTime: number; wallTime: number; seesawTime: number; maxUp: number; // секунды на обе машинки
}

const out: Record<string, { view: Match['arena']['view']; chains: { x: number; y: number }[][]; floorY: number; grid: Record<string, number>; rounds: Round[] }> = {};

for (const name of arenaNames()) {
  const A = { view: { x0: 0, y0: 0, x1: 0, y1: 0 }, chains: [] as { x: number; y: number }[][], floorY: 0, grid: {} as Record<string, number>, rounds: [] as Round[] };
  out[name] = A;
  for (const levels of PAIRS) for (let r = 0; r < N; r++) {
    const m = newMatch('pvp', name);
    // «Две площадки» строятся то так, то зеркально: для карты приводим к виду «верхняя площадка слева».
    const mir = m.arena.spawns[0].y < m.arena.spawns[1].y - 0.5 ? -1 : 1;
    if (A.chains.length === 0 && mir === 1) { A.view = m.arena.view; A.chains = m.arena.chains; A.floorY = m.arena.floorY; }
    m.motors = levels.map((l) => BOT_LEVELS[l].motor);
    m.boosts = levels.map((l) => BOT_LEVELS[l].boost);
    const bots = levels.map((l) => new Bot(l));
    bots.forEach((b) => b.reset());
    // Разброс, чтобы раунды не повторялись один в один (боты почти детерминированы): старт ±0.4 м, реакция на старте 0–0.5 с,
    // и в 3% решений бот «промахивается» (кнопка отпущена на шаг).
    for (const c of m.cars) { const p = c.body.getPosition(); place(c, p.x + (Math.random() - 0.5) * 0.8, p.y, c.body.getAngle()); }
    const delay = [Math.random() * 0.5, Math.random() * 0.5];
    skipCountdown(m);

    // Касания: последний контакт машинок и первое касание шлема каждой машинки.
    let lastCarCar = -99, contacts = 0, firstContact = -1;
    const headHit: ({ t: number; other: string } | null)[] = [null, null];
    m.world.on('begin-contact', (c: Contact) => {
      const a = c.getFixtureA().getUserData() as Tag, b = c.getFixtureB().getUserData() as Tag;
      if (!a || !b) return;
      const carOf = (t: Tag) => (t.kind === 'car' || t.kind === 'head' ? t.car! : -1);
      if (carOf(a) >= 0 && carOf(b) >= 0 && carOf(a) !== carOf(b)) {
        if (m.roundTime - lastCarCar > 0.3) contacts++;
        if (firstContact < 0) firstContact = m.roundTime;
        lastCarCar = m.roundTime;
      }
      for (const [h, o] of [[a, b], [b, a]] as const) {
        if (h.kind === 'head' && !headHit[h.car!]) headHit[h.car!] = { t: m.roundTime, other: o.kind === 'arena' || o.kind === 'seesaw' ? 'env' : 'opp' };
      }
    });

    let upTime = 0, wallTime = 0, seesawTime = 0, maxUp = 0, step = 0;
    while (!m.result && m.roundTime < LIMIT) {
      const inp = bots.map((b, i) => { const d = b.decide(m, i, WORLD.dt); return m.roundTime < delay[i] || Math.random() < 0.03 ? 0 : d; });
      m.update(WORLD.dt, inp);
      if (++step % 5) continue;
      const dt5 = WORLD.dt * 5;
      for (const c of m.cars) {
        const p = c.body.getPosition();
        const key = `${Math.floor((mir * p.x) / CELL)},${Math.floor(p.y / CELL)}`;
        A.grid[key] = (A.grid[key] ?? 0) + 1;
        const up = p.y - m.arena.floorY;
        maxUp = Math.max(maxUp, up);
        if (up > 5) upTime += dt5;
        if (c.grounded && Math.abs(c.tilt()) > 50 * DEG) wallTime += dt5;
        for (const w of c.wheels) for (let ce = w.getContactList(); ce; ce = ce.next) {
          const t = (ce.contact.getFixtureA().getBody() === w ? ce.contact.getFixtureB() : ce.contact.getFixtureA()).getUserData() as Tag;
          if (ce.contact.isTouching() && t?.kind === 'seesaw') { seesawTime += dt5 / 2; break; }
        }
      }
    }
    const res = m.result;
    let end: End = 'ничья', loser = -1;
    if (res) {
      loser = res.loser;
      if (res.loser === -1) end = 'ничья';
      else if (res.reason === 'вода') end = 'вода';
      else if (res.reason === 'за экраном') end = 'за экраном';
      else {
        const h = headHit[res.loser];
        end = h?.other === 'opp' ? 'удар шлемом о соперника' : h && h.t - lastCarCar < 2 ? 'перевернул соперник' : 'сам перевернулся';
      }
    }
    const sp = m.arena.spawns;
    const highStart = name === 'Две площадки' ? (sp[0].y > sp[1].y ? 0 : 1) : -1;
    const dead = loser >= 0 ? m.cars[loser].head.getPosition() : null;
    A.rounds.push({
      pair: levels.join('-'), levels, len: m.roundTime, end, loser, winnerSide: loser === 0 ? 'right' : loser === 1 ? 'left' : 'none', highStart,
      contacts, firstContact, water: m.roundTime > 15, death: dead ? { x: mir * dead.x, y: dead.y, end } : undefined,
      upTime, wallTime, seesawTime, maxUp,
    });
  }

  // Сводка по арене.
  const R = A.rounds, pct = (n: number) => `${Math.round((100 * n) / R.length)}%`;
  const lens = R.map((r) => r.len).sort((a, b) => a - b);
  const by = (k: End) => R.filter((r) => r.end === k).length;
  const same = R.filter((r) => r.levels[0] === r.levels[1]);
  const leftWins = same.filter((r) => r.winnerSide === 'left').length, rightWins = same.filter((r) => r.winnerSide === 'right').length;
  console.log(`\n== ${name} (${R.length} раундов)`);
  console.log(`  длина: медиана ${fmt(lens[lens.length >> 1], 1)} с, 10% ${fmt(lens[Math.floor(lens.length * 0.1)], 1)} с, 90% ${fmt(lens[Math.floor(lens.length * 0.9)], 1)} с; дошли до воды (>15 с) ${pct(R.filter((r) => r.water).length)}`);
  console.log(`  исход: ${(['удар шлемом о соперника', 'перевернул соперник', 'сам перевернулся', 'вода', 'за экраном', 'ничья'] as End[]).map((k) => `${k} ${pct(by(k))}`).join(', ')}`);
  console.log(`  стороны при равных уровнях: левый ${leftWins}, правый ${rightWins}, ничьих ${same.length - leftWins - rightWins}`);
  if (name === 'Две площадки') {
    const decided = same.filter((r) => r.loser >= 0);
    const highWins = decided.filter((r) => r.loser !== r.highStart).length;
    console.log(`  старт наверху выигрывает ${highWins} из ${decided.length} решённых раундов при равных уровнях`);
  }
  const ct = R.filter((r) => r.firstContact >= 0);
  console.log(`  дуэль: касались друг друга в ${pct(ct.length)} раундов, первое касание медиана ${fmt(ct.map((r) => r.firstContact).sort((a, b) => a - b)[ct.length >> 1] ?? NaN, 1)} с, касаний за раунд в среднем ${fmt(R.reduce((s, r) => s + r.contacts, 0) / R.length, 1)}`);
  const tot = R.reduce((s, r) => s + 2 * r.len, 0);
  console.log(`  элементы: выше пола на 5 м ${fmt((100 * R.reduce((s, r) => s + r.upTime, 0)) / tot, 1)}% времени (были там в ${pct(R.filter((r) => r.maxUp > 5).length)} раундов), на стене/изгибе >50° ${fmt((100 * R.reduce((s, r) => s + r.wallTime, 0)) / tot, 1)}%` +
    (R.some((r) => r.seesawTime > 0) ? `, на качелях ${fmt((100 * R.reduce((s, r) => s + r.seesawTime, 0)) / tot, 1)}% времени, заезжали в ${pct(R.filter((r) => r.seesawTime > 0).length)} раундов` : ''));
  for (const [a, b] of PAIRS.filter(([a, b]) => a !== b)) {
    const rr = R.filter((r) => r.pair === `${a}-${b}`);
    const aw = rr.filter((r) => r.loser === 1).length, bw = rr.filter((r) => r.loser === 0).length;
    process.stdout.write(`  ${a}(лев) vs ${b}(прав): ${aw}:${bw};`);
  }
  console.log('');
}

mkdirSync(new URL('../out/botduel/', import.meta.url), { recursive: true });
writeFileSync(new URL('../out/botduel/data.json', import.meta.url), JSON.stringify(out));
console.log('\nДанные: qa/out/botduel/data.json');
