// Что продаётся: машинки, цвета кузова, раскраски. Цены те же, что в таблице items на сервере
// (supabase/migrations) — сервер проверяет цену сам, здесь они для показа и для гостя.
import type { CarId } from '../sim/cars';

export type Livery = 'fire' | 'bolt' | 'stripes' | 'check';

export const CAR_PRICE: Record<CarId, number> = { zhuk: 0, utyug: 300, blokha: 300, taksa: 500, bizon: 800 };

// Цвета кузова. Красный и синий — цвета команд, они бесплатны и не продаются (null = цвет команды).
export const COLORS: { id: string; name: string; hex: string }[] = [
  { id: 'green', name: 'Зелёный', hex: '#3fbf4f' },
  { id: 'yellow', name: 'Жёлтый', hex: '#f2c230' },
  { id: 'orange', name: 'Оранжевый', hex: '#ff8a2a' },
  { id: 'purple', name: 'Фиолетовый', hex: '#9b5cf0' },
  { id: 'pink', name: 'Розовый', hex: '#ff6fb5' },
  { id: 'teal', name: 'Бирюзовый', hex: '#22c3b4' },
  { id: 'black', name: 'Чёрный', hex: '#3b3a44' },
  { id: 'white', name: 'Белый', hex: '#e9e7ef' },
];
export const COLOR_PRICE = 100;

// Цвета-трофеи лестницы: по одному за каждого гонщика (порядок как в src/sim/racers.ts), не продаются.
export const TROPHIES: { id: string; name: string; hex: string }[] = [
  { id: 't-mint', name: 'Мятный', hex: '#6fe3b0' },
  { id: 't-caramel', name: 'Карамель', hex: '#c98a4b' },
  { id: 't-lavender', name: 'Лаванда', hex: '#c3b1f5' },
  { id: 't-bordeaux', name: 'Бордо', hex: '#8e1f3a' },
  { id: 't-copper', name: 'Медь', hex: '#b5562a' },
  { id: 't-lime', name: 'Лайм', hex: '#a6e22e' },
  { id: 't-granite', name: 'Гранит', hex: '#6f7480' },
  { id: 't-gold', name: 'Золото', hex: '#d4a72c' },
  { id: 't-raspberry', name: 'Малина', hex: '#d81b60' },
  { id: 't-chrome', name: 'Хром', hex: '#b8c2cc' },
];
export const colorById = (id: string | null) => [...COLORS, ...TROPHIES].find((c) => c.id === id);

// Раскраски. null = родная раскраска машинки (у каждой своя, бесплатно).
export const PAINTS: { id: Livery; name: string; price: number }[] = [
  { id: 'stripes', name: 'Полосы', price: 150 },
  { id: 'check', name: 'Шахматка', price: 200 },
  { id: 'bolt', name: 'Молния', price: 300 },
  { id: 'fire', name: 'Огонь', price: 400 },
];

export function priceOf(item: string): number {
  if (item in CAR_PRICE) return CAR_PRICE[item as CarId];
  if (COLORS.some((c) => c.id === item)) return COLOR_PRICE;
  if (TROPHIES.some((c) => c.id === item)) return Infinity; // трофей не продаётся
  return PAINTS.find((p) => p.id === item)?.price ?? Infinity;
}

// Внешний вид машинки игрока в матче.
export interface Look { color: string | null; paint: Livery | null }
export const TEAM_LOOK: Look = { color: null, paint: null };

// Перекраска кузова: цвета команды в SVG (красная или синяя гамма) заменяются гаммой выбранного цвета
// с тем же сдвигом светлоты, чтобы тени и блики сохранились. Шлем — отдельная картинка, он остаётся цветом команды.
const TEAM_SHADES = [
  { main: '#ff4b3e', all: ['#932018', '#b8281e', '#c54f47', '#c73b30', '#ff4b3e', '#ff8178'] },
  { main: '#2e86ff', all: ['#154590', '#1a56b4', '#4374c2', '#2469c7', '#2e86ff', '#6daaff'] },
];

type HSL = [number, number, number];
function toHsl(hex: string): HSL {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function toHex([h, s, l]: HSL): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function recolorBody(svg: string, player: number, colorId: string): string {
  const target = colorById(colorId);
  if (!target) return svg;
  const shades = TEAM_SHADES[player];
  const [, ms, ml] = toHsl(shades.main), [th, ts, tl] = toHsl(target.hex);
  let out = svg;
  for (const hex of shades.all) {
    const [, s, l] = toHsl(hex);
    out = out.split(hex).join(toHex([th, clamp(ts * (ms ? s / ms : 1)), clamp(tl + (l - ml))]));
  }
  return out;
}
