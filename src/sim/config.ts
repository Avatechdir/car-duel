// Все параметры физики и правил в одном месте.
// Пометки источника:
//   [разбор]  — значение взято из docs/crash-it-physics.md (прочитано из файлов референса);
//   [на глаз] — подобрано вручную, в разборе такого числа нет.
// Единицы: метры, секунды, радианы (градусы помечены явно). Ось Y вверх.

export const DEG = Math.PI / 180;

export const WORLD = {
  gravity: -9.81, // [разбор]
  dt: 0.02, // шаг физики 50 Гц [разбор]
  velocityIterations: 8, // [разбор]
  positionIterations: 3, // [разбор]
  defaultFriction: 0.4, // трение арены: материал не задан, у Unity по умолчанию 0.4 [разбор]
};

export const CAR = {
  // Кузов
  bodyMass: 1.0, // [разбор]
  bodyW: 3.2, // [разбор] ~3.2 × 0.83
  bodyH: 0.83, // [разбор]
  bodyAngularDamping: 0.05, // [разбор]
  // Колёса
  wheelRadius: 0.49, // [разбор]
  rearWheelMass: 1.0, // [разбор]
  frontWheelMass: 1.5, // [разбор] переднее тяжелее
  wheelFriction: 5, // материал «Wheels» [разбор]
  wheelBase: 1.96, // [разбор]
  axleY: -0.54, // оси ниже центра кузова [разбор]
  suspensionHz: 8, // [разбор]
  suspensionDamping: 0.9, // [разбор]
  // Голова в шлеме
  headMass: 0.5, // [разбор]
  headGravityScale: -0.1, // голову чуть тянет вверх [разбор]
  headW: 0.7, // [разбор] ~0.70 × 0.62
  headH: 0.62, // [разбор]
  headLimit: 10 * DEG, // шарнир ±10° [разбор]
  headX: -0.2, // положение головы над кузовом [на глаз]
  headY: 0.9, // гонщик сидит низко: шлем выступает над кузовом примерно на свою высоту [на глаз]
  neckY: 0.62, // точка шарнира шеи [на глаз]
  torsoW: 0.5, // туловище гонщика, часть кузова [на глаз]
  torsoH: 0.3, // [на глаз]
};

// Мотор. Эффективный момент за шаг = число × dt, как в референсе (см. разбор, раздел 3).
export interface Motor {
  wheelTorque: number;
  vehicleTorque: number;
  vehicleMaxAngVelDeg: number;
  wheelMaxAngVelDeg: number;
}

export const PLAYER_MOTOR: Motor = {
  wheelTorque: 1000, // [разбор]
  vehicleTorque: 2000, // [разбор]
  vehicleMaxAngVelDeg: 50, // [разбор]
  wheelMaxAngVelDeg: 1500, // [разбор]
};

// Бот, уровень Medium из разбора.
export type BotLevel = 'easy' | 'medium' | 'hard';

// Общие для всех уровней числа поведения бота.
export const BOT = {
  nearDist: 4, // ближе этого — атака на дыбах [на глаз]
  stuckSpeed: 1, // [на глаз; в разборе 0.5]
  stuckTime: 1, // упёрлись: отъезжаем и разгоняемся снова [на глаз; в разборе 2]
  unstickTime: 1.5, // [на глаз]
  pitLookahead: 3, // радиус поиска ям: 2 в разборе, плюс половина машинки [на глаз]
  retreatDist: 8, // [разбор]
  retreatTiltDeg: 15, // [разбор]
  jumpSpeed: 7, // с какой скорости бот прыгает через узкую яму, м/с [на глаз]
};

// Уровни сложности. Мотор — из разбора (Easy / Medium / Hard). Допуски наклона: в воздухе из разбора,
// на земле вдали — из разбора (45/40/35), вблизи — подобраны симуляцией: бот встаёт на дыбы и накрывает шлем [на глаз].
// reaction — как часто бот меняет решение, с; climbFrom — с какой секунды раунда лезет повыше (Infinity — только когда
// вода уже поднимается, и то не всегда) [на глаз].
export interface BotParams {
  motor: Motor;
  airTiltTolDeg: number;
  farTiltTolDeg: number;
  nearTiltTolDeg: number;
  reaction: number;
  climbFrom: number;
  climbChance: number;
  hesitate: number; // доля решений «ничего не делать» — неуверенность новичка [на глаз]
  boost: boolean; // усиление мотора по скорости, как у Hard в разборе
  retreatChance: number; // вероятность отступить от атакующего соперника [разбор: 0.5]
}
// Приёмы сильного гонщика поверх уровня Сложный — подобраны перебором против модели сильного игрока:
// встаёт на дыбы вблизи и держит машинку наклонённой, в воздухе не дёргается, рано уходит на высоту.
export const BOT_PRO: Partial<BotParams> = { reaction: 0.1, nearTiltTolDeg: 70, farTiltTolDeg: 45, airTiltTolDeg: 28, retreatChance: 0.5, climbFrom: 5 };

export const BOT_LEVELS: Record<BotLevel, BotParams> = {
  easy: {
    motor: { wheelTorque: 500, vehicleTorque: 500, vehicleMaxAngVelDeg: 40, wheelMaxAngVelDeg: 500 }, // [разбор]
    airTiltTolDeg: 20, farTiltTolDeg: 45, nearTiltTolDeg: 25, reaction: 1, climbFrom: Infinity, climbChance: 0.3, hesitate: 0.5, boost: false, retreatChance: 0.5,
  },
  medium: {
    motor: { wheelTorque: 900, vehicleTorque: 1500, vehicleMaxAngVelDeg: 40, wheelMaxAngVelDeg: 1050 }, // [разбор]
    airTiltTolDeg: 16, farTiltTolDeg: 40, nearTiltTolDeg: 70, reaction: 0.25, climbFrom: Infinity, climbChance: 1, hesitate: 0, boost: false, retreatChance: 0.5,
  },
  hard: {
    motor: { wheelTorque: 1100, vehicleTorque: 2500, vehicleMaxAngVelDeg: 40, wheelMaxAngVelDeg: 1200 }, // [разбор]
    airTiltTolDeg: 14, farTiltTolDeg: 30, nearTiltTolDeg: 70, reaction: 0, climbFrom: 9, climbChance: 1, hesitate: 0, boost: true, retreatChance: 1,
  },
};

export const DECEL_FACTOR = 0.1; // гашение вращения кузова в воздухе [разбор]
export const GROUND_PROBE = 0.05; // запас проверки «колесо на земле» [разбор]
export const IDLE_ANGULAR_DAMPING = 1; // сопротивление, когда кнопка отпущена [разбор]

export const RULES = {
  scoreToWin: 5, // [разбор]
  waterDelay: 15, // с [разбор]
  waterSpeed: 0.45, // м/с [разбор]
  waterStartBelowFloor: 2.2, // насколько ниже пола арены вода в начале [на глаз, по пропорциям из разбора]
  deathTimeScale: 0.2, // замедление после очка [разбор]
  deathSlowmo: 1.0, // сколько реальных секунд длится замедление [на глаз]
  fade: 0.8, // затемнение, реальные секунды [разбор]
  countdown: 1.5, // отсчёт 3-2-1 [на глаз]
  hitStop: 0.12, // стоп-кадр при ударе по шлему, реальные секунды [на глаз]
};
