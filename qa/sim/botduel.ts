// Бот против бота на наших аренах: метрики интересности игры и данные для тепловых карт.
// Обе машинки ведут экземпляры Bot в режиме pvp, мотор каждой — по её уровню (как у бота в игре), Сложному — усиление.
// Запуск: qa/run.sh sim/botduel.ts [раундов на пару] → таблица в консоль и qa/out/botduel/data.json.
import { fileURLToPath } from 'node:url';
import { arenaNames, newMatch, seed } from './lib';
import { runDuels } from './duel-lib';

seed(7);
const N = Number(process.argv[2] ?? 100);
runDuels(arenaNames().map((name) => ({ name, make: () => newMatch('pvp', name), mirror: ['Две площадки', 'Ступень', 'Ярусы'].includes(name) })), N,
  fileURLToPath(new URL('../out/botduel/data.json', import.meta.url)));
