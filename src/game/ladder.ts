// Лестница: точки подключения для монет, призов и сохранения прогресса (их делает другая часть игры).
// Игра сама только показывает лестницу и сообщает об исходе матча.
import { RACERS, type Racer } from '../sim/racers';

export interface LadderHooks {
  // Открыт ли гонщик с этим номером (0 — первый). По умолчанию открыты все.
  isUnlocked(index: number): boolean;
  // Подпись под гонщиком в списке (например, приз). По умолчанию — нет.
  note?(racer: Racer, index: number): string | undefined;
}

let hooks: LadderHooks = { isUnlocked: () => true };

export function setLadderHooks(h: LadderHooks) {
  hooks = h;
}

export function ladderHooks(): LadderHooks {
  return hooks;
}

// Итог матча. Слушать: window.addEventListener('car-duel:match-end', (e) => e.detail …).
export interface MatchEndDetail {
  mode: 'pvp' | 'bot' | 'ladder';
  racerId?: string; // для лестницы
  racerIndex?: number;
  level?: string;
  won: boolean; // победил игрок (красный); в режиме вдвоём — победил красный
  score: [number, number];
  arena: string | null; // выбранная арена или null («все»)
  cars: [string, string];
}

export function emitMatchEnd(detail: MatchEndDetail) {
  window.dispatchEvent(new CustomEvent<MatchEndDetail>('car-duel:match-end', { detail }));
}

export { RACERS };
