// Место действия арены: фон, порода, цвета кромки, воды и пыли. У каждой арены своё постоянное место.
export interface Theme {
  bg: string;
  tile: 'rock' | 'concrete';
  rock: string; // цвет породы у поверхности
  deep: string; // цвет в глубине
  crust: string; // верхняя кромка, по которой ездят
  cover: 'grass' | 'stones' | 'none'; // что лежит на кромке
  water: number; // толща
  waterDeep: number;
  foam: number; // гребень
  dust: number; // пыль из-под колёс
  mote: number; // пылинки в воздухе
}

const THEMES: Record<string, Theme> = {
  desert: { bg: 'desert', tile: 'rock', rock: '#a8714c', deep: '#3d241d', crust: '#e2b57c', cover: 'stones', water: 0x3f7f86, waterDeep: 0x173b45, foam: 0xe9f4e4, dust: 0xd9b48a, mote: 0xffe2b0 },
  sunset: { bg: 'sunset', tile: 'rock', rock: '#806a78', deep: '#2a2036', crust: '#c79a78', cover: 'stones', water: 0x8a5a72, waterDeep: 0x33264a, foam: 0xffdcb8, dust: 0xc9a08e, mote: 0xffc890 },
  mountains: { bg: 'mountains', tile: 'rock', rock: '#7b8088', deep: '#262d39', crust: '#84a563', cover: 'grass', water: 0x3e7f98, waterDeep: 0x153a50, foam: 0xf0f8fa, dust: 0xb5ad98, mote: 0xffffff },
  forest: { bg: 'forest', tile: 'rock', rock: '#6f6a5c', deep: '#202924', crust: '#7d9a50', cover: 'grass', water: 0x3f7468, waterDeep: 0x16332f, foam: 0xe4f0dc, dust: 0x9a9078, mote: 0xf4ecb4 },
  port: { bg: 'port', tile: 'concrete', rock: '#858b92', deep: '#273040', crust: '#c4bba9', cover: 'none', water: 0x4a7890, waterDeep: 0x18364c, foam: 0xeef4f4, dust: 0xb4aca0, mote: 0xfff0d8 },
};

const PLACE: Record<string, keyof typeof THEMES> = {
  'Две площадки': 'mountains', 'Остров-чаша': 'sunset', 'Два острова': 'mountains', 'Мост': 'port', 'Большие качели': 'desert', 'Барабан': 'port',
  'Волны': 'sunset', 'Ступень': 'forest', 'Плот': 'port', 'Плато': 'desert', 'Перевал': 'mountains', 'Ярусы': 'port', 'Капсула': 'forest', 'Арка': 'desert',
  'Расщелина': 'mountains', 'Карусель': 'sunset', 'Барханы': 'desert', 'Чаши': 'sunset', 'Двое качелей': 'forest', 'Водопой': 'forest', 'Восьмёрка': 'sunset',
};

export function themeOf(arena: string): Theme {
  const all = Object.values(THEMES);
  return THEMES[PLACE[arena]] ?? all[[...arena].reduce((h, c) => h + c.charCodeAt(0), 0) % all.length];
}

const images = new Map<string, HTMLImageElement>();
let ready: Promise<void> | null = null;
export function loadArenaImages(): Promise<void> {
  ready ??= Promise.all([...Object.keys(THEMES), 'rock', 'concrete'].map(async (n) => {
    const im = new Image();
    im.src = `./gfx/bg/${n}.webp`;
    await im.decode();
    images.set(n, im);
  })).then(() => undefined).catch((e) => { ready = null; throw e; });
  return ready;
}
export const arenaImage = (name: string) => images.get(name)!;
