// Бот против бота: прогон раундов на списке арен и метрики интересности игры, плюс геометрия арены.
// Используется sim/botduel.ts (наши арены) и локальным эталоном вне git.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Contact } from 'planck';
import { Match } from '../../src/sim/match';
import { Bot } from '../../src/sim/bot';
import type { Tag } from '../../src/sim/car';
import { BOT_LEVELS, BotLevel, CAR, DEG, RULES, WORLD } from '../../src/sim/config';
import { fmt, inside, place, skipCountdown } from './lib';

export interface DuelArena { name: string; make: () => Match; mirror?: boolean }
type Pt = { x: number; y: number };

const PAIRS: [BotLevel, BotLevel][] = [['easy', 'easy'], ['medium', 'medium'], ['hard', 'hard'], ['medium', 'hard'], ['hard', 'medium'], ['easy', 'hard'], ['hard', 'easy']];
const CELL = 0.5, LIMIT = 90;
const CARLEN = CAR.bodyW;

type End = 'удар шлемом о соперника' | 'перевернул соперник' | 'сам перевернулся' | 'вода' | 'за экраном' | 'ничья';
interface Round {
  pair: string; levels: [BotLevel, BotLevel]; len: number; end: End; loser: number; winnerSide: 'left' | 'right' | 'none';
  highStart: number; // у «Двух площадок»: кто стартовал наверху (0/1), иначе -1
  contacts: number; firstContact: number; water: boolean;
  death?: { x: number; y: number; end: End };
  upTime: number; wallTime: number; seesawTime: number; maxUp: number; // секунды на обе машинки
}

// Геометрия по вертикальным столбцам через 0.25 м: все «верхние» поверхности (твёрдое снизу, воздух сверху) выше начальной воды.
// Ровным считаем участок с уклоном до 25°. Дно — самая низкая поверхность столбца; площадка — ровная поверхность на 2.5 м и выше над дном.
export function geometry(m: Match) {
  const a = m.arena, solids = [...a.walls, ...a.props], water0 = a.floorY - RULES.waterStartBelowFloor, D = 0.25;
  // Достижимый воздух: заливка от точек старта по сетке 0.25 м внутри обзора; поверхности вне неё (верх внешних стен) не считаются.
  const G = 0.25, gx0 = a.view.x0, gy0 = Math.max(a.view.y0, water0 - 1), nx = Math.ceil((a.view.x1 - gx0) / G), ny = Math.ceil((a.view.y1 - gy0) / G);
  const reach = new Uint8Array(nx * ny), solid = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const p = { x: gx0 + (i + 0.5) * G, y: gy0 + (j + 0.5) * G };
    if (solids.some((s) => inside(p, s))) solid[j * nx + i] = 1;
  }
  const q: number[] = [];
  for (const sp of a.spawns) { const i = Math.floor((sp.x - gx0) / G), j = Math.floor((sp.y - gy0) / G); if (i >= 0 && j >= 0 && i < nx && j < ny && !solid[j * nx + i]) { reach[j * nx + i] = 1; q.push(j * nx + i); } }
  while (q.length) {
    const c = q.pop()!, i = c % nx, j = (c - i) / nx;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const k = jj * nx + ii;
      if (!reach[k] && !solid[k]) { reach[k] = 1; q.push(k); }
    }
  }
  const reachable = (x: number, y: number) => { const i = Math.floor((x - gx0) / G), j = Math.floor((y + 0.15 - gy0) / G); return i >= 0 && j >= 0 && i < nx && j < ny && reach[j * nx + i] === 1; };
  const xs: number[] = [], col: number[][] = [];
  const lo = Math.min(a.spawns[0].x, a.spawns[1].x) - 30, hi = Math.max(a.spawns[0].x, a.spawns[1].x) + 30;
  for (let x = Math.max(a.view.x0, lo); x <= Math.min(a.view.x1, hi); x += D) {
    const ys: number[] = [];
    for (const poly of solids) for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      if ((p.x - x) * (q.x - x) > 0 || p.x === q.x) continue;
      const y = p.y + ((x - p.x) / (q.x - p.x)) * (q.y - p.y);
      if (y < water0 || y > a.view.y1) continue;
      if (!solids.some((s) => inside({ x, y: y + 0.05 }, s)) && solids.some((s) => inside({ x, y: y - 0.05 }, s)) && reachable(x, y)) ys.push(y);
    }
    xs.push(x); col.push([...new Set(ys.map((y) => Math.round(y * 100) / 100))].sort((u, v) => u - v));
  }
  const flat = (i: number, y: number) => {
    const nb = [col[i - 1], col[i + 1]].filter(Boolean).map((c) => c!.reduce((b, v) => (Math.abs(v - y) < Math.abs(b - y) ? v : b), Infinity));
    return nb.length > 0 && nb.every((v) => Math.abs(v - y) / D < Math.tan(25 * DEG));
  };
  let flatFloor = 0, shelf = 0, ceil = 0;
  const flatYs: number[] = [];
  const has = col.map((c) => c.length > 0);
  col.forEach((c, i) => {
    if (!c.length) return;
    if (flat(i, c[0])) { flatFloor += D; flatYs.push(c[0]); }
    if (c.slice(1).some((y) => y - c[0] >= 2.5 && flat(i, y))) { shelf += D; flatYs.push(...c.slice(1).filter((y) => flat(i, y))); }
    if (solids.some((s) => inside({ x: xs[i], y: c[c.length - 1] + 9 }, s))) ceil++;
  });
  let gap = 0, maxGap = 0, cur = 0;
  const f = has.indexOf(true), l = has.lastIndexOf(true);
  for (let i = f; i <= l; i++) { if (has[i]) cur = 0; else { cur += D; gap += D; maxGap = Math.max(maxGap, cur); } }
  const minX = xs[f], maxX = xs[l];
  return {
    widthCars: (maxX - minX) / CARLEN, // от края до края арены
    flatFloorCars: flatFloor / CARLEN, // ровное дно
    shelfCars: shelf / CARLEN, // ровные площадки над дном (2.5 м и выше)
    levelRange: flatYs.length ? Math.max(...flatYs) - Math.min(...flatYs) : 0, // перепад между самым низким и самым высоким ровным местом, м
    spawnDistCars: Math.abs(a.spawns[1].x - a.spawns[0].x) / CARLEN,
    spawnDy: Math.abs(a.spawns[1].y - a.spawns[0].y),
    gapCars: gap / CARLEN, maxGapCars: maxGap / CARLEN,
    pitCars: a.pits.reduce((s, p) => s + Math.max(0, Math.min(p.x1, maxX) - Math.max(p.x0, minX)), 0) / CARLEN,
    closedShare: ceil / Math.max(1, has.filter(Boolean).length), // доля столбцов, где над верхней поверхностью в 9 м есть потолок
    waterToSpawn: (Math.min(a.spawns[0].y, a.spawns[1].y) - CAR.bodyH - water0) / RULES.waterSpeed + RULES.waterDelay,
    seesaws: a.seesaws.length,
  };
}

export function runDuels(arenas: DuelArena[], N: number, outFile: string) {
  const out: Record<string, any> = {};
  for (const { name, make, mirror } of arenas) {
    const A = { view: { x0: 0, y0: 0, x1: 0, y1: 0 }, chains: [] as Pt[][], floorY: 0, grid: {} as Record<string, number>, rounds: [] as Round[], geo: {} as ReturnType<typeof geometry>, summary: {} as Record<string, number> };
    out[name] = A;
    for (const levels of PAIRS) for (let r = 0; r < N; r++) {
      if (process.env.DUEL_TRACE) process.stderr.write(`${name} ${levels.join('-')} ${r}\n`);
      const m = make();
      // «Две площадки» строятся то так, то зеркально: для карты приводим к виду «верхняя площадка слева».
      const mir = mirror && m.arena.spawns[0].y < m.arena.spawns[1].y - 0.5 ? -1 : 1;
      if (A.chains.length === 0 && mir === 1) { A.view = m.arena.view; A.chains = [...m.arena.chains, ...m.seesaws.map((s) => s.body.getFixtureList()!.getShape() && seesawOutline(s.body))]; A.floorY = m.arena.floorY; A.geo = geometry(m); }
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
      const wall0 = Date.now(); // страховка от зависания физики: раунд дольше 20 с реального времени прерывается и отмечается
      while (!m.result && m.roundTime < LIMIT) {
        if (step % 500 === 0 && Date.now() - wall0 > 20000) { console.log(`  !! ${name} ${levels.join('-')} раунд ${r}: завис на ${fmt(m.roundTime, 2)} с, машинки ${m.cars.map((c) => `${fmt(c.body.getPosition().x)},${fmt(c.body.getPosition().y)}`).join(' ')}`); break; }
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
      const highStart = mirror ? (sp[0].y > sp[1].y ? 0 : 1) : -1;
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
    if (mirror) {
      const decided = same.filter((r) => r.loser >= 0);
      const highWins = decided.filter((r) => r.loser !== r.highStart).length;
      console.log(`  старт наверху выигрывает ${highWins} из ${decided.length} решённых раундов при равных уровнях`);
    }
    const ct = R.filter((r) => r.firstContact >= 0);
    console.log(`  дуэль: касались друг друга в ${pct(ct.length)} раундов, первое касание медиана ${fmt(ct.map((r) => r.firstContact).sort((a, b) => a - b)[ct.length >> 1] ?? NaN, 1)} с, касаний за раунд в среднем ${fmt(R.reduce((s, r) => s + r.contacts, 0) / R.length, 1)}`);
    const tot = R.reduce((s, r) => s + 2 * r.len, 0);
    console.log(`  элементы: выше пола на 5 м ${fmt((100 * R.reduce((s, r) => s + r.upTime, 0)) / tot, 1)}% времени (были там в ${pct(R.filter((r) => r.maxUp > 5).length)} раундов), на стене/изгибе >50° ${fmt((100 * R.reduce((s, r) => s + r.wallTime, 0)) / tot, 1)}%` +
      (R.some((r) => r.seesawTime > 0) ? `, на качелях ${fmt((100 * R.reduce((s, r) => s + r.seesawTime, 0)) / tot, 1)}% времени, заезжали в ${pct(R.filter((r) => r.seesawTime > 0).length)} раундов` : ''));
    const share = (k: End) => by(k) / R.length;
    A.summary = {
      median: lens[lens.length >> 1], p90: lens[Math.floor(lens.length * 0.9)], waterReach: R.filter((r) => r.water).length / R.length,
      hit: share('удар шлемом о соперника'), push: share('перевернул соперник'), self: share('сам перевернулся'), water: share('вода'), off: share('за экраном'), draw: share('ничья'),
      contactRounds: ct.length / R.length, contacts: R.reduce((s, r) => s + r.contacts, 0) / R.length,
      sideBias: Math.abs(leftWins - rightWins) / Math.max(1, leftWins + rightWins),
      up: R.reduce((s, r) => s + r.upTime, 0) / tot, upRounds: R.filter((r) => r.maxUp > 5).length / R.length, wall: R.reduce((s, r) => s + r.wallTime, 0) / tot,
      seesaw: R.reduce((s, r) => s + r.seesawTime, 0) / tot,
      hardVsEasy: R.filter((r) => r.pair === 'hard-easy' && r.loser === 1).length / Math.max(1, R.filter((r) => r.pair === 'hard-easy').length),
    };
    console.log(`  геометрия (в длинах машинки): ширина ${fmt(A.geo.widthCars, 1)}, ровное дно ${fmt(A.geo.flatFloorCars, 1)}, площадки ${fmt(A.geo.shelfCars, 1)}, перепад ровных мест ${fmt(A.geo.levelRange, 1)} м, старт через ${fmt(A.geo.spawnDistCars, 1)}, разрывы ${fmt(A.geo.gapCars, 1)} (макс ${fmt(A.geo.maxGapCars, 1)}), ямы ${fmt(A.geo.pitCars, 1)} машинок, потолок ${fmt(100 * A.geo.closedShare, 0)}%, вода у старта на ${fmt(A.geo.waterToSpawn, 0)} с`);
    for (const [a, b] of PAIRS.filter(([a, b]) => a !== b)) {
      const rr = R.filter((r) => r.pair === `${a}-${b}`);
      const aw = rr.filter((r) => r.loser === 1).length, bw = rr.filter((r) => r.loser === 0).length;
      process.stdout.write(`  ${a}(лев) vs ${b}(прав): ${aw}:${bw};`);
    }
    console.log('');
  }
  mkdirSync(dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(out));
  console.log('\nДанные: ' + outFile);
}

function seesawOutline(b: import('planck').Body): Pt[] {
  const sh = b.getFixtureList()!.getShape() as import('planck').PolygonShape;
  return sh.m_vertices.map((v) => { const p = b.getWorldPoint(v); return { x: p.x, y: p.y }; });
}
