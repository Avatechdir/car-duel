// Лестница гонщиков: 10 ботов с именами, машинками и характерами, сложность растёт сверху вниз
// (порядок и power подобраны прогоном против модели новичка: от ~15% до ~70% побед бота).
// Это данные: монеты, призы и сохранение прогресса подключаются снаружи (см. src/game/ladder.ts).
import type { BotLevel } from './config';
import type { CarId, CarSpec } from './cars';

// Характер — как бот ведёт бой (см. Bot.think):
//  normal  — обычный: едет на соперника, встаёт на дыбы вблизи;
//  sleepy  — медленно реагирует и часто медлит;
//  coward  — держится повыше и подальше, атакует, только когда соперник опрокинулся или ниже;
//  ram     — всегда в лоб, не отступает, долго давит;
//  acrobat — отъезжает к стене и разгоняется по изгибу, чтобы прилететь сверху;
//  trickster — ложные атаки: подъехал, отскочил, ударил, когда соперник встал на дыбы;
//  king    — сразу занимает самое высокое место арены и сбивает тех, кто лезет к нему.
export type Temper = 'normal' | 'sleepy' | 'coward' | 'ram' | 'acrobat' | 'trickster' | 'king';

export interface Racer {
  id: string;
  name: string;
  phrase: string; // фраза на карточке перед матчем
  car: CarId;
  livery: CarSpec['livery'];
  level: BotLevel;
  temper: Temper;
  power?: number; // множитель мотора, подстраивает силу ступени (по умолчанию 1) [подобрано симуляцией]
}

export const RACERS: Racer[] = [
  { id: 'timokha', name: 'Трус Тимоха', phrase: 'Я лучше тут, наверху, постою.', car: 'blokha', livery: 'bolt', level: 'easy', temper: 'coward' },
  { id: 'ponchik', name: 'Пончик', phrase: 'Я только вчера получил права!', car: 'zhuk', livery: 'stripes', level: 'easy', temper: 'normal', power: 0.8 },
  { id: 'sonya', name: 'Соня', phrase: 'Разбудите, когда начнётся…', car: 'taksa', livery: 'check', level: 'easy', temper: 'sleepy', power: 0.7 },
  { id: 'bychok', name: 'Бычок', phrase: 'Тормоза? Не слышал.', car: 'utyug', livery: 'fire', level: 'medium', temper: 'ram', power: 1.1 },
  { id: 'lisa', name: 'Хитрая Лиса', phrase: 'Ой, кажется, я передумала… или нет?', car: 'taksa', livery: 'fire', level: 'medium', temper: 'trickster' },
  { id: 'prygun', name: 'Прыгун', phrase: 'Смотри наверх!', car: 'blokha', livery: 'stripes', level: 'medium', temper: 'acrobat', power: 1.4 },
  { id: 'skala', name: 'Скала', phrase: 'Я не сдвинусь. А ты — да.', car: 'utyug', livery: 'check', level: 'hard', temper: 'ram', power: 1.35 },
  { id: 'tsar', name: 'Царь Горы', phrase: 'Это моя полка. Попробуй забери.', car: 'bizon', livery: 'check', level: 'hard', temper: 'king' },
  { id: 'molniya', name: 'Молния', phrase: 'Моргнёшь — проиграешь.', car: 'zhuk', livery: 'bolt', level: 'hard', temper: 'normal' },
  { id: 'chempion', name: 'Чемпион', phrase: 'Последняя ступень. Удачи.', car: 'bizon', livery: 'fire', level: 'hard', temper: 'acrobat', power: 1.2 },
];

export const racerById = (id: string) => RACERS.find((r) => r.id === id);
