// Машинки на выбор. Числа — с карточек design/cars.html и точек крепления design/sprites/parts.json
// (там ось y вниз; здесь вверх). Жук — эталон Crash IT, остальные считаются от него.
import { CAR } from './config';

export type CarId = 'zhuk' | 'taksa' | 'utyug' | 'bizon' | 'blokha';

export interface CarSpec {
  id: CarId;
  name: string;
  bodyW: number;
  bodyH: number;
  bodyMass: number;
  wheelR: number;
  wheelX: [number, number]; // ось заднего и переднего колеса по x (машинка смотрит вправо)
  axleY: number; // оси ниже центра кузова (отрицательное)
  wheelMass: [number, number]; // заднее, переднее
  headW: number;
  headH: number;
  headX: number;
  headY: number; // центр шлема над центром кузова
  neckY: number; // шарнир шеи
  suspHz: number;
  suspDamping: number;
  wheelTorqueK: number; // множитель силы колёс
  vehicleTorqueK: number; // множитель вращения кузова (подстроены прогонами баланса, см. отчёт тестировщика)
  livery: 'fire' | 'bolt' | 'stripes' | 'check';
}

export const CARS: Record<CarId, CarSpec> = {
  zhuk: {
    id: 'zhuk', name: 'Жук', bodyW: 3.0, bodyH: 0.8, bodyMass: CAR.bodyMass, wheelR: CAR.wheelRadius, wheelX: [-1.0, 1.0], axleY: -0.54,
    wheelMass: [CAR.rearWheelMass, CAR.frontWheelMass], headW: CAR.headW, headH: CAR.headH, headX: -0.2, headY: 0.8, neckY: 0.41,
    suspHz: CAR.suspensionHz, suspDamping: CAR.suspensionDamping, wheelTorqueK: 1, vehicleTorqueK: 1, livery: 'stripes',
  },
  taksa: {
    id: 'taksa', name: 'Такса', bodyW: 4.2, bodyH: 0.6, bodyMass: 1.4, wheelR: 0.45, wheelX: [-1.6, 1.6], axleY: -0.52,
    wheelMass: [1.0, 1.4], headW: 0.7, headH: 0.62, headX: -0.55, headY: 0.78, neckY: 0.39,
    suspHz: 8, suspDamping: 0.9, wheelTorqueK: 1, vehicleTorqueK: 1.7, livery: 'check',
  },
  utyug: {
    id: 'utyug', name: 'Утюг', bodyW: 3.6, bodyH: 0.7, bodyMass: 2.0, wheelR: 0.42, wheelX: [-1.2, 1.1], axleY: -0.55,
    wheelMass: [1.2, 1.8], headW: 0.62, headH: 0.55, headX: -0.35, headY: 0.72, neckY: 0.365,
    suspHz: 8, suspDamping: 0.9, wheelTorqueK: 1.2, vehicleTorqueK: 1.7, livery: 'bolt',
  },
  bizon: {
    // «Длинный ход подвески» — мягче пружины (5 Гц вместо 8) [на глаз].
    id: 'bizon', name: 'Бизон', bodyW: 3.3, bodyH: 0.75, bodyMass: 1.4, wheelR: 0.58, wheelX: [-1.05, 1.05], axleY: -0.6,
    wheelMass: [1.1, 1.4], headW: 0.7, headH: 0.62, headX: -0.12, headY: 0.8, neckY: 0.41,
    suspHz: 5, suspDamping: 0.7, wheelTorqueK: 0.95, vehicleTorqueK: 0.9, livery: 'fire',
  },
  blokha: {
    // «Мягкие пружины» — 6 Гц. Чтобы не кувыркалась от газа: база шире (1.8 вместо 1.6), колёса тяжелее —
    // центр масс ниже; кузов 0.8. Переворот с места 1.4 с (как у Жука), вращение в воздухе ~350°/с, вёрткость — в разгоне (13 м/с) [подобрано прогоном].
    id: 'blokha', name: 'Блоха', bodyW: 2.2, bodyH: 0.7, bodyMass: 0.8, wheelR: 0.62, wheelX: [-0.9, 0.9], axleY: -0.5,
    wheelMass: [0.9, 1.2], headW: 0.76, headH: 0.68, headX: -0.3, headY: 0.75, neckY: 0.33,
    suspHz: 6, suspDamping: 0.85, wheelTorqueK: 1.1, vehicleTorqueK: 0.55, livery: 'bolt',
  },
};

export const CAR_IDS = Object.keys(CARS) as CarId[];
