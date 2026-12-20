// Бот против разных игроков по всем аренам. Запуск: qa/run.sh sim/bot.ts [раундов на арену]
import { Match } from '../../src/sim/match';
import { Bot } from '../../src/sim/bot';
import { WORLD } from '../../src/sim/config';
import type { BotLevel } from '../../src/sim/config';
import { arenaNames, fmt, newMatch, seed, skipCountdown } from './lib';

seed(3);
const N = Number(process.argv[2] ?? 30);
const LEVELS = (process.argv[3] ?? 'easy,medium,hard').split(',') as BotLevel[];

type P = (m: Match) => number;
function players(): Record<string, () => P> {
  return {
    'стоит': () => () => 0,
    'газ на бота': () => (m) => Math.sign(m.cars[1].body.getPosition().x - m.cars[0].body.getPosition().x),
    'случайно': () => {
      let d = 0, t = 0;
      return () => { t -= WORLD.dt; if (t <= 0) { d = [-1, 0, 1][Math.floor(Math.random() * 3)]; t = 0.2 + Math.random(); } return d; };
    },
    'бот medium за красного': () => { const b = new Bot('medium'); return (m) => b.decide(m, 0, WORLD.dt); },
  };
}

for (const level of LEVELS) for (const [pname, mk] of Object.entries(players())) {
  console.log(`\n== Бот ${level}, игрок: ${pname}`);
  for (const arena of arenaNames()) {
    const res = { bot: 0, player: 0, draw: 0, long: 0 };
    const reasons: Record<string, number> = {};
    const len: number[] = [];
    for (let r = 0; r < N; r++) {
      const m = newMatch('bot', arena, level);
      skipCountdown(m);
      const p = mk();
      let t = 0;
      while (!m.result && t < 120) { m.update(WORLD.dt, [p(m), 0]); t += WORLD.dt; }
      len.push(m.roundTime);
      if (!m.result) { res.long++; continue; }
      const who = m.result.loser === -1 ? 'draw' : m.result.loser === 1 ? 'player' : 'bot';
      res[who]++;
      const k = `${m.result.loser === 1 ? 'бот' : m.result.loser === 0 ? 'игрок' : 'оба'}:${m.result.reason}`;
      reasons[k] = (reasons[k] ?? 0) + 1;
    }
    len.sort((a, b) => a - b);
    console.log(`${arena.padEnd(16)} бот выиграл ${String(res.bot).padStart(2)}/${N}, игрок ${String(res.player).padStart(2)}, ничьих ${String(res.draw).padStart(2)}, >120 с ${res.long}; ` +
      `раунд медиана ${fmt(len[len.length >> 1], 1)} с, макс ${fmt(len[len.length - 1], 1)} с; погибли: ${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  }
}
