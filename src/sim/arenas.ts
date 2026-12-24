// Свои арены. Принципы взяты из разбора арен оригинала, координаты не копируются:
//  - замкнутая «капсула» ~28 × 16 м (≈ 9 длин машинки в ширину), концы почти круглые, радиус ~8 м;
//  - вода в начале на 1–2 м ниже самого низкого пола;
//  - в центре что-то, о что можно удариться шлемом: полка на середине высоты, горб, качели;
//  - открытые типы: долина без потолка, острова с приподнятыми краями, два острова с разрывом;
//  - качели 10–13 м, толщина 1.46, масса 30.

export type V = { x: number; y: number };

export interface Seesaw {
  x: number; // ось
  y: number;
  shape: V[]; // выпуклый контур балки относительно оси, в начале раунда балка горизонтальна
  limit: number; // ограничитель хода, радианы в каждую сторону; Infinity — крутится свободно
  kind?: 'plank' | 'drum'; // как рисовать: доска (по умолчанию) или каменный барабан
  damping?: number; // угловое сопротивление, по умолчанию SEESAW.angularDamping
}

export interface Arena {
  name: string;
  view: { x0: number; y0: number; x1: number; y1: number }; // гарантированно видимая область, за ней «вылет за экран»
  walls: V[][]; // массив стен-рамок (рисуются цветом стены)
  props: V[][]; // полки, горбы, острова (рисуются цветом камня)
  chains: V[][]; // замкнутые контуры для физики
  floorY: number; // самая низкая точка пола, от неё считается старт воды
  spawns: [V, V]; // красный слева, синий справа
  safePoints: V[]; // высокие места, куда бот уходит от воды
  seesaws: Seesaw[];
  tag?: string; // пометка в меню выбора арены (новые на проверке)
  variant?: number; // у арен, где стороны чередуются: 1 — зеркальная (пути бота наверх у неё свои)
  hardTilt?: { far: number; air: number }; // допуски наклона сложного бота на этой арене (подобраны прогоном)
  pits: { x0: number; x1: number; jumpable?: boolean; seesaw?: boolean }[]; // провалы в воду: бот к ним не едет, узкий перепрыгивает с разгона
}

// Масса 30 [разбор]. Демпфирование 2 вместо 0.05 из разбора: балка не болтается и стоит ровно, пока на неё не заехали [на глаз].
export const SEESAW = { mass: 30, angularDamping: 2 };

// Балка: сверху ровная, к концам сужается, чтобы на тонкий край можно было заехать колесом.
// Толщина посередине 1.46 [разбор], на концах 0.15 [на глаз]. Ось чуть ниже верха: центр масс под осью, балка сама встаёт ровно.
function plank(length: number, mid = 1.46, tip = 0.15, axisBelowTop = 0.2): V[] {
  const h = length / 2, top = axisBelowTop;
  return [
    { x: -h, y: top - tip }, { x: -h * 0.5, y: top - (tip + mid) / 2 - 0.15 }, { x: 0, y: top - mid },
    { x: h * 0.5, y: top - (tip + mid) / 2 - 0.15 }, { x: h, y: top - tip }, { x: h, y: top }, { x: -h, y: top },
  ];
}

// Опора под качелями: всё, что ниже нижнего края балки при любом её наклоне (с зазором gap), до пола floor.
// Под балку не подлезть, значит и шлемом снизу о неё не удариться.
function sweptBase(px: number, py: number, shape: V[], limit: number, floor: number, gap = 0.12): V[] {
  const xs: number[] = [], h = Math.max(...shape.map((p) => Math.abs(p.x)));
  for (let x = -h; x <= h + 1e-6; x += 0.25) xs.push(x);
  const top = xs.map((x) => {
    let y = Infinity;
    for (let a = -limit; a <= limit + 1e-9; a += limit / 12) {
      const pts = shape.map((p) => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) }));
      for (let i = 0; i < pts.length; i++) {
        const u = pts[i], v = pts[(i + 1) % pts.length];
        if ((u.x - x) * (v.x - x) > 0 || u.x === v.x) continue;
        y = Math.min(y, u.y + ((x - u.x) / (v.x - u.x)) * (v.y - u.y));
      }
    }
    return { x: px + x, y: py + y - gap };
  });
  // От оси к краям опора только понижается (у самых концов балку покрывают не все наклоны — без этого торчат шипы).
  const mid = top.findIndex((p) => p.x >= px);
  for (let i = mid + 1; i < top.length; i++) top[i].y = Math.min(top[i].y, top[i - 1].y);
  for (let i = mid - 1; i >= 0; i--) top[i].y = Math.min(top[i].y, top[i + 1].y);
  const keep = top.filter((p) => isFinite(p.y) && p.y > floor);
  return [{ x: keep[0].x, y: floor }, ...keep, { x: keep[keep.length - 1].x, y: floor }].reverse();
}

const F = 60; // рамка с запасом, чтобы при любом соотношении сторон экрана стены доходили до края

// Замкнутый сглаженный контур (Catmull-Rom) через контрольные точки.
function smooth(ctrl: V[], perSeg = 6): V[] {
  const n = ctrl.length, out: V[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = ctrl[(i - 1 + n) % n], p1 = ctrl[i], p2 = ctrl[(i + 1) % n], p3 = ctrl[(i + 2) % n];
    for (let s = 0; s < perSeg; s++) {
      const t = s / perSeg, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}

// Правая половина внутреннего контура (от середины пола против часовой до середины потолка) → полный контур.
function mirrorHalf(half: V[]): V[] {
  const left = half.slice(1, -1).reverse().map((p) => ({ x: -p.x, y: p.y }));
  return [...half, ...left];
}

// Стены вокруг внутреннего контура: две половины-рамки для отрисовки.
function frameAround(interior: V[], topIndex: number): V[][] {
  const right = interior.slice(0, topIndex + 1);
  const left = interior.slice(topIndex).concat([interior[0]]);
  return [
    [{ x: 0, y: F }, { x: F, y: F }, { x: F, y: -F }, { x: 0, y: -F }, ...right],
    [{ x: 0, y: F }, { x: -F, y: F }, { x: -F, y: -F }, { x: 0, y: -F }, ...left.reverse()],
  ];
}

function room(half: V[]) {
  const ctrl = mirrorHalf(half);
  const per = 6;
  const interior = smooth(ctrl, per);
  // Сглаживание проходит через контрольные точки, поэтому середина потолка — контрольная точка half.length-1.
  interior[0].x = 0;
  interior[(half.length - 1) * per].x = 0;
  return { interior, walls: frameAround(interior, (half.length - 1) * per) };
}

function roundedBox(cx: number, cy: number, w: number, h: number, r = 0.35): V[] {
  const pts: V[] = [];
  const corners = [[cx + w / 2 - r, cy - h / 2 + r, -Math.PI / 2], [cx + w / 2 - r, cy + h / 2 - r, 0], [cx - w / 2 + r, cy + h / 2 - r, Math.PI / 2], [cx - w / 2 + r, cy - h / 2 + r, Math.PI]];
  for (const [x, y, a0] of corners) for (let i = 0; i <= 4; i++) {
    const a = a0 + (i / 4) * (Math.PI / 2);
    pts.push({ x: x + r * Math.cos(a), y: y + r * Math.sin(a) });
  }
  return pts;
}

function circle(cx: number, cy: number, r: number, n = 28): V[] {
  return Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos((i / n) * 2 * Math.PI), y: cy + r * Math.sin((i / n) * 2 * Math.PI) }));
}

// Высота твёрдого под точкой x, ниже fromY: пересечение вертикали со всеми контурами.
function groundAt(chains: V[][], x: number, fromY: number): number {
  let best = -Infinity;
  for (const c of chains) for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    if ((a.x - x) * (b.x - x) > 0 || a.x === b.x) continue;
    const y = a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y);
    if (y < fromY && y > best) best = y;
  }
  return best;
}

const flip = <T extends V>(p: T): T => ({ ...p, x: -p.x });

function finish(a: Omit<Arena, 'spawns' | 'safePoints' | 'pits'> & { spawnX: number; spawnFrom?: number; safe: V[]; pits?: Arena['pits']; spawns?: [V, V] }): Arena {
  const from = a.spawnFrom ?? 0;
  const y = (x: number) => groundAt(a.chains, x, from) + 1.15;
  return { ...a, pits: a.pits ?? [], spawns: a.spawns ?? [{ x: -a.spawnX, y: y(-a.spawnX) }, { x: a.spawnX, y: y(a.spawnX) }], safePoints: a.safe };
}

// Профиль купола: почти круглые концы, пол пологий [на глаз по пропорциям оригинала].
const DOME: V[] = [
  { x: 0, y: -6.5 }, { x: 5, y: -6.3 }, { x: 9, y: -5.4 }, { x: 12, y: -3.6 }, { x: 13.8, y: -0.8 },
  { x: 14.2, y: 2 }, { x: 13.4, y: 5 }, { x: 11, y: 7.8 }, { x: 7, y: 9.4 }, { x: 0, y: 10 },
];
const DOME_VIEW = { x0: -15.5, y0: -8.5, x1: 15.5, y1: 11.5 };

function twoShelves(turn: number): Arena {
  // Асимметрия как приём жанра: площадка у одной стены выше, у другой ниже, между ними низина.
  // Игроки стартуют на своих площадках. Вода приходит из низины, переживёт её тот, кто наверху:
  // нижнему нужно вовремя проехать через низину и заехать по длинному пандусу на верхнюю площадку,
  // верхнему — не дать ему въехать или спихнуть вниз.
  const s = turn % 2 === 0 ? 1 : -1; // наверху стартуют по очереди: красный, синий, красный…
  const ctrl: V[] = [
    { x: 0, y: -6.3 }, { x: 1.6, y: -6.2 }, { x: 3.4, y: -5.2 }, { x: 5.4, y: -4.4 }, { x: 6.6, y: -4.3 }, { x: 10.5, y: -4.3 },
    { x: 12.6, y: -3.6 }, { x: 13.9, y: -1 }, { x: 14.2, y: 2 }, { x: 13.4, y: 5 }, { x: 11, y: 7.8 }, { x: 7, y: 9.4 },
    { x: 0, y: 10 }, // середина потолка
    { x: -7, y: 9.4 }, { x: -11, y: 7.8 }, { x: -13.4, y: 5 }, { x: -14.2, y: 2.5 }, { x: -13.8, y: -0.15 }, { x: -12.9, y: -1.85 },
    { x: -11.4, y: -2.8 }, { x: -9.4, y: -2.75 }, { x: -8, y: -2.68 }, { x: -6.8, y: -3.15 }, { x: -1.8, y: -5.9 }, { x: -0.6, y: -6.25 },
  ];
  const per = 4, top = 12 * per;
  const interior = smooth(ctrl, per);
  interior[0].x = 0;
  interior[top].x = 0;
  const flipX = (pts: V[]) => (s > 0 ? pts : pts.map(flip).reverse());
  return finish({
    name: 'Две площадки', view: DOME_VIEW, walls: frameAround(interior, top).map(flipX), props: [], chains: [flipX(interior)],
    floorY: -6.3, spawnX: 0, safe: [{ x: -10 * s, y: -2.75 }], seesaws: [],
    // Нижний стартует у самого пандуса (на краю площадки), чтобы до верха было рукой подать [на глаз].
    spawns: s > 0 ? [{ x: -10, y: -1.6 }, { x: 9.5, y: -3.15 }] : [{ x: -9.5, y: -3.15 }, { x: 10, y: -1.6 }],
  });
}

// Изгиб-трамплин: дуга радиуса R от пола до вертикали и дальше, загнутая внутрь арены (угол end, градусы
// после вертикали). Машинка, разогнавшись по ней, взлетает вверх и падает обратно в арену.
// Возвращает точки внутренней поверхности для правой стороны (x растёт к стене).
function quarterPipe(xa: number, y0: number, R: number, end: number, n = 14): V[] {
  const pts: V[] = [];
  for (let i = 0; i <= n; i++) {
    const a = ((-90 + ((90 + end) * i) / n) * Math.PI) / 180;
    pts.push({ x: xa + R * Math.cos(a), y: y0 + R + R * Math.sin(a) });
  }
  return pts;
}

// Толщина трамплина: круглая губа на конце и наружная дуга (радиус R + wall) вниз до угла downTo.
function pipeShell(xa: number, y0: number, R: number, end: number, wall: number, downTo: number): V[] {
  const c = { x: xa, y: y0 + R }, e = (end * Math.PI) / 180;
  const u = { x: Math.cos(e), y: Math.sin(e) }, t = { x: -Math.sin(e), y: Math.cos(e) };
  const mid = { x: c.x + (R + wall / 2) * u.x, y: c.y + (R + wall / 2) * u.y };
  const pts: V[] = [];
  for (let i = 1; i < 8; i++) {
    const f = (Math.PI * i) / 8;
    pts.push({ x: mid.x + (wall / 2) * (-u.x * Math.cos(f) + t.x * Math.sin(f)), y: mid.y + (wall / 2) * (-u.y * Math.cos(f) + t.y * Math.sin(f)) });
  }
  for (let i = 0; i <= 12; i++) {
    const a = e + ((downTo * Math.PI) / 180 - e) * (i / 12);
    pts.push({ x: c.x + (R + wall) * Math.cos(a), y: c.y + (R + wall) * Math.sin(a) });
  }
  return pts;
}

// Правая половина «берега»: край у ямы, ровная площадка, трамплин.
// bottom = -F — берег уходит под рамку, над губой стенка до верха; иначе это парящий остров с килем.
function shore(edgeX: number, y0: number, xa: number, R: number, end: number, wall: number, bottom: number, edgeProfile?: V[]): V[] {
  const pipe = quarterPipe(xa, y0, R, end);
  const tip = pipe[pipe.length - 1];
  const edge: V[] = edgeProfile ?? [{ x: edgeX, y: y0 - 0.5 }, { x: edgeX + 0.15, y: y0 - 0.1 }, { x: edgeX + 0.5, y: y0 }];
  if (bottom <= -F + 1) {
    // Берег у рамки: от губы трамплина стенка до самого верха, вылететь вбок нельзя.
    return [...edge, ...pipe, { x: tip.x, y: F }, { x: F, y: F }, { x: F, y: bottom }, { x: edgeX, y: bottom }].reverse();
  }
  const shell = pipeShell(xa, y0, R, end, wall, -40);
  const last = shell[shell.length - 1];
  const under = smooth([last, { x: (last.x + edgeX) / 2 + 1, y: bottom }, { x: edgeX + 0.6, y: bottom + 1.8 }, { x: edgeX, y: y0 - 0.5 }], 4)
    .slice(1, -4);
  return [...edge, ...pipe, ...shell, ...under].reverse(); // против часовой
}

const mirrorPoly = (poly: V[]) => poly.map(flip).reverse();

function bowlIsland(): Arena {
  // Парящий остров-чаша: ровное дно, трамплины на обоих концах. Края загнуты внутрь, свалиться можно только вылетев.
  const pipeR = quarterPipe(8, -1, 3.4, 40); // края пониже: на них заезжают и разворачиваются, быстрая машинка вылетает вверх-внутрь
  const pipeL = pipeR.map(flip).reverse();
  const inner = [...pipeL, ...pipeR];
  const shellR = pipeShell(8, -1, 3.4, 40, 1.0, -30);
  const lastR = shellR[shellR.length - 1];
  const keel = [{ x: 9, y: -5 }, { x: 0, y: -6 }, { x: -9, y: -5 }];
  const shellL = shellR.map(flip).reverse();
  const poly = [...inner, ...shellR, { x: lastR.x - 0.6, y: lastR.y - 1.5 }, ...keel, { x: -lastR.x + 0.6, y: lastR.y - 1.5 }, ...shellL.slice(0)]
    .slice(0, -0 || undefined);
  // Левая губа: inner начинается с её кончика, shellL заканчивается у кончика — контур замкнут.
  poly.reverse();
  return finish({
    name: 'Остров-чаша', view: { x0: -20, y0: -8.5, x1: 20, y1: 15 }, walls: [], props: [poly], chains: [poly],
    floorY: -1, spawnX: 6, spawnFrom: 3, safe: [{ x: 0, y: -1 }], seesaws: [],
  });
}

function twoIslands(): Arena {
  // Два острова с трамплинами по внешним краям и разрывом посередине: дуэль, перелёт через яму с трамплина.
  // Разрыв 3.2 м — с разгона перепрыгивается. Над ним полка: на неё заезжают с острова по пандусу-трамплину.
  const r = shore(1.6, -1.6, 8.5, 4.2, 80, 1.2, -5.5);
  const l = mirrorPoly(r);
  const shelf = roundedBox(0, 1.9, 5.2, 0.9);
  return finish({
    name: 'Два острова', hardTilt: { far: 30, air: 28 }, view: { x0: -18, y0: -8.5, x1: 18, y1: 14 }, walls: [], props: [l, r, shelf], chains: [l, r, shelf],
    floorY: -1.6, spawnX: 6.5, spawnFrom: 0, safe: [{ x: 0, y: 2.4 }],
    seesaws: [], pits: [{ x0: -99, x1: -14 }, { x0: -1.6, x1: 1.6, jumpable: true }, { x0: 14, x1: 99 }],
  });
}


// ---------- Новые арены (по docs/arena-principles.md): ширина 8–10 машинок, старт в 3–5 машинках друг от друга,
// в центре элемент, о который бьются шлемами, ям нет. Формы свои. ----------

function bridge(): Arena {
  // Мост: длинная полка посередине купола на 4.5 м над дном, обе машинки стартуют на ней.
  // Падение с моста не смертельно — внизу дно, наверх возвращаются вылетом с изогнутой стены.
  const r = room(DOME);
  const deck = roundedBox(0, -2.6, 13, 1.2, 0.5);
  return finish({
    name: 'Мост', view: DOME_VIEW, walls: r.walls, props: [deck], chains: [r.interior, deck],
    floorY: -6.5, spawnX: 0, safe: [{ x: 0, y: -2 }], seesaws: [],
    spawns: [{ x: -4.8, y: -0.85 }, { x: 4.8, y: -0.85 }],
  });
}

function centerSeesaw(): Arena {
  // Большие качели в центре купола, машинки стартуют на их концах. Кто первым двинулся — наклоняет балку;
  // ограничитель 18°, опущенный конец почти касается дна.
  // Ось поднята к середине высоты: под опущенным концом свободный проезд с запасом над шлемом,
  // упавшие возвращаются на балку вылетом с изогнутой стены.
  const r = room(DOME), py = -1.0;
  return finish({
    name: 'Большие качели', view: DOME_VIEW, walls: r.walls, props: [], chains: [r.interior],
    floorY: -6.5, spawnX: 0, safe: [{ x: -11, y: -3 }, { x: 11, y: -3 }], seesaws: [{ x: 0, y: py, shape: plank(13), limit: (18 * Math.PI) / 180 }],
    spawns: [{ x: -4.6, y: py + 1.35 }, { x: 4.6, y: py + 1.35 }],
  });
}

function drum(): Arena {
  // Барабан: тяжёлый каменный круг в центре дна вращается на оси. Наезжаешь — он проворачивается и подбрасывает.
  // Арена «на удачу»: исход меньше зависит от мастерства.
  const r = room(DOME);
  return finish({
    name: 'Барабан', view: DOME_VIEW, walls: r.walls, props: [], chains: [r.interior],
    floorY: -6.5, spawnX: 6.6, spawnFrom: -2, safe: [{ x: -11, y: -3 }, { x: 11, y: -3 }],
    // Барабан утоплен в дно: над полом торчит горб ~1.5 м, который проворачивается под колёсами.
    seesaws: [{ x: 0, y: -8.0, shape: circle(0, 0, 3.0, 10), limit: Infinity, kind: 'drum', damping: 0.4 }],
  });
}

function waves(): Arena {
  // Волны: два бугра на дне, между ними ложбина, над ложбиной короткая полка — «царь горы» и угроза шлему.
  const r = room([
    { x: 0, y: -6.3 }, { x: 1.8, y: -6.1 }, { x: 3.6, y: -5.0 }, { x: 5.2, y: -4.5 }, { x: 6.8, y: -5.1 }, { x: 8.6, y: -5.6 },
    { x: 10.6, y: -5.2 }, { x: 12.6, y: -3.4 }, { x: 13.8, y: -0.8 }, { x: 14.2, y: 2 }, { x: 13.4, y: 5 }, { x: 11, y: 7.8 },
    { x: 7, y: 9.4 }, { x: 0, y: 10 },
  ]);
  const shelf = roundedBox(0, 0.6, 4.6, 1.1); // высоко над буграми: проезжают, не цепляя шлемом
  return finish({
    // Сложный здесь держит кузов ровнее: с широкими допусками он перелетает бугор и падает в ложбину под соперника.
    name: 'Волны', hardTilt: { far: 30, air: 20 }, view: DOME_VIEW, walls: r.walls, props: [shelf], chains: [r.interior, shelf],
    floorY: -6.3, spawnX: 8.6, spawnFrom: -2, safe: [{ x: 0, y: 1.3 }], seesaws: [],
  });
}

function step(turn: number): Arena {
  // Ступень: правая половина дна выше левой на 1.4 м, между ними пологий подъём. Старт по обе стороны ступени,
  // кто наверху — по очереди (зеркало каждый раз, как в «Двух площадках»).
  const s = turn % 2 === 0 ? 1 : -1;
  const ctrl: V[] = [
    { x: 0, y: -5.7 }, { x: 1.4, y: -5.1 }, { x: 3, y: -5.0 }, { x: 8.5, y: -5.0 }, { x: 11.6, y: -4.2 }, { x: 13.4, y: -1.8 },
    { x: 14.2, y: 1.6 }, { x: 13.4, y: 5 }, { x: 11, y: 7.8 }, { x: 7, y: 9.4 },
    { x: 0, y: 10 }, // середина потолка
    { x: -7, y: 9.4 }, { x: -11, y: 7.8 }, { x: -13.4, y: 5 }, { x: -14.2, y: 1.6 }, { x: -13.6, y: -2.2 }, { x: -12, y: -5.2 },
    { x: -9.5, y: -6.4 }, { x: -3, y: -6.4 }, { x: -1.4, y: -6.3 },
  ];
  const per = 4, top = 10 * per;
  const interior = smooth(ctrl, per);
  interior[0].x = 0;
  interior[top].x = 0;
  const flipX = (pts: V[]) => (s > 0 ? pts : pts.map(flip).reverse());
  return finish({
    name: 'Ступень', view: DOME_VIEW, walls: frameAround(interior, top).map(flipX), props: [], chains: [flipX(interior)],
    floorY: -6.4, spawnX: 0, safe: [{ x: 6 * s, y: -5 }], seesaws: [],
    spawns: s > 0 ? [{ x: -5, y: -5.25 }, { x: 5, y: -3.85 }] : [{ x: -5, y: -3.85 }, { x: 5, y: -5.25 }],
  });
}

function raft(): Arena {
  // Плот: широкий парящий остров с низким горбом в центре. Края — полные изгибы, загнутые внутрь на 70° за вертикаль:
  // разогнавшаяся машинка взлетает по ним вверх и возвращается на плот, а не вылетает за карту.
  const xa = 8.6, y0 = -1.2, R = 3.2, end = 70;
  const pipeR = quarterPipe(xa, y0, R, end);
  const pipeL = pipeR.map(flip).reverse();
  const hump: V[] = [{ x: -3.6, y: y0 }, { x: -2.6, y: -0.98 }, { x: -1.4, y: -0.52 }, { x: 0, y: -0.32 }, { x: 1.4, y: -0.52 }, { x: 2.6, y: -0.98 }, { x: 3.6, y: y0 }];
  const shellR = pipeShell(xa, y0, R, end, 1.0, -30);
  const lastR = shellR[shellR.length - 1];
  const shellL = shellR.map(flip).reverse();
  const keel = [{ x: 9.5, y: -4.4 }, { x: 0, y: -5.6 }, { x: -9.5, y: -4.4 }];
  // Обход: левая губа → дно с горбом → правая губа → наружная сторона правого края → киль → наружная сторона левого края.
  const poly = [...pipeL, ...hump, ...pipeR, ...shellR,
    { x: lastR.x - 0.5, y: lastR.y - 1.2 }, ...keel, { x: -lastR.x + 0.5, y: lastR.y - 1.2 }, ...shellL].reverse();
  return finish({
    name: 'Плот', view: { x0: -17, y0: -8.5, x1: 17, y1: 13 }, walls: [], props: [poly], chains: [poly],
    floorY: -1.2, spawnX: 5.2, spawnFrom: 3, safe: [{ x: 0, y: -0.3 }], seesaws: [],
  });
}


// ---------- Партия 1: свои арены по идеям Crash IT 1, 12, 5 v1/v2, 6 (по «Принципам интереса») ----------

// Овальная капсула: плоское дно по центру, концы почти круглые, потолок слегка выпуклый.
const OVAL: V[] = [
  { x: 0, y: -6.8 }, { x: 4.5, y: -6.8 }, { x: 8.2, y: -6.3 }, { x: 11.4, y: -4.6 }, { x: 13.5, y: -1.9 }, { x: 14.2, y: 1 },
  { x: 13.6, y: 4.2 }, { x: 11.6, y: 7.0 }, { x: 8.2, y: 8.9 }, { x: 4, y: 9.7 }, { x: 0, y: 9.9 },
];
const OVAL_VIEW = { x0: -15.5, y0: -8.8, x1: 15.5, y1: 11.3 };

function plateau(): Arena {
  // Идея арены 1 — «царь горы»: оба стартуют на высоком плато посередине. Своё: края плато скошены — с них
  // соскальзывают, а вернуться наверх можно вылетом с изогнутой стены; на плато небольшая выемка, машинки сводит к центру.
  const r = room(OVAL);
  const plat: V[] = [
    { x: -6.2, y: 0.2 }, { x: -7.4, y: 1.75 }, { x: -5, y: 1.82 }, { x: -2.5, y: 1.76 }, { x: 0, y: 1.7 }, { x: 2.5, y: 1.76 },
    { x: 5, y: 1.82 }, { x: 7.4, y: 1.75 }, { x: 6.2, y: 0.2 }, { x: 3, y: -0.3 }, { x: -3, y: -0.3 },
  ].reverse();
  return finish({
    name: 'Плато', tag: 'crash', view: OVAL_VIEW, walls: r.walls, props: [plat], chains: [r.interior, plat],
    floorY: -6.8, spawnX: 4.8, spawnFrom: 5, safe: [{ x: 0, y: 2.6 }], seesaws: [],
  });
}

function highSeesaw(): Arena {
  // Идея арены 12 — качели как мост и оружие. Своё: ось высоко (3.3 м над дном), балка длинная, ход до 28°:
  // на старте оба стоят на ровной балке над дном, кто качнул первым — швыряет второго вниз или подкидывает к потолку.
  // Опущенный конец ложится почти на дно, по нему снова въезжают наверх.
  // Под балкой опора по форме её хода: под поднятый конец не подлезть и не удариться шлемом снизу.
  const r = room(OVAL), saw = plank(13.5, 1.46, 0.15, 0.55), lim = (28 * Math.PI) / 180;
  const base = sweptBase(0, -3.9, saw, lim, -6.9);
  return finish({
    name: 'Перевал', tag: 'crash', view: OVAL_VIEW, walls: r.walls, props: [base], chains: [r.interior, base],
    floorY: -6.8, spawnX: 0, safe: [{ x: 0, y: -2 }],
    // Ось на уровне центра масс балки: без машинок балка остаётся как наклонили, опущенный конец ждёт на дне.
    seesaws: [{ x: 0, y: -3.9, shape: saw, limit: lim }],
    spawns: [{ x: -4.4, y: -2.2 }, { x: 4.4, y: -2.2 }],
  });
}

function tiers(turn: number): Arena {
  // Идея арен 5 v1/v2 — неравный старт: одна полка высоко, другая ниже, полки по диагонали. Стороны по очереди
  // (это и есть пара v1/v2). Своё: на внутреннем краю нижней полки трамплин-кромка — быстрый и рискованный прыжок
  // к верхней; надёжный путь — вылет с изогнутой стены под верхней полкой.
  const s = turn % 2 === 0 ? 1 : -1; // верхняя полка слева при s=1
  const r = room(OVAL);
  const fx = (pts: V[]) => (s > 0 ? pts : pts.map(flip).reverse());
  const high = fx(roundedBox(-6.8, 1.9, 5.0, 1.3, 0.45));
  const low = fx([
    { x: 4.4, y: -2.6 }, { x: 9.2, y: -2.6 }, { x: 9.2, y: -1.3 }, { x: 5.4, y: -1.3 }, { x: 4.6, y: -0.75 }, { x: 4.1, y: -0.7 }, { x: 4.1, y: -1.7 },
  ].reverse());
  return finish({
    name: 'Ярусы', tag: 'crash', variant: s > 0 ? 0 : 1, view: OVAL_VIEW, walls: r.walls, props: [high, low], chains: [r.interior, high, low],
    floorY: -6.8, spawnX: 0, safe: [{ x: -6.8 * s, y: 2.7 }], seesaws: [],
    spawns: s > 0 ? [{ x: -6.8, y: 3.75 }, { x: 7.2, y: -0.15 }] : [{ x: -7.2, y: -0.15 }, { x: 6.8, y: 3.75 }],
  });
}

function capsule(): Arena {
  // Идея арены 6 — чистая дуэль на изгибах, без элементов: разгон по стене, проезд по потолку, удар сверху.
  // Своё: потолок чуть ниже и круглее — по нему проще проехать целиком и упасть на соперника сверху.
  const r = room([
    { x: 0, y: -6.9 }, { x: 3, y: -6.95 }, { x: 6.5, y: -6.5 }, { x: 10, y: -4.9 }, { x: 12.8, y: -2.6 }, { x: 14, y: 0.6 },
    { x: 13.4, y: 3.8 }, { x: 11.2, y: 6.4 }, { x: 7.6, y: 8.0 }, { x: 3.6, y: 8.6 }, { x: 0, y: 8.7 },
  ]);
  return finish({
    name: 'Капсула', tag: 'crash', view: { x0: -15.5, y0: -8.8, x1: 15.5, y1: 10.2 }, walls: r.walls, props: [], chains: [r.interior],
    floorY: -6.95, spawnX: 5, spawnFrom: 0, safe: [{ x: 0, y: -6 }], seesaws: [],
  });
}


// ---------- Партия 2: идеи Crash IT 2, 4, 7, 9 ----------

function arch(): Arena {
  // Идея арены 2 — выбор пути: над аркой или под ней. Своё: одна сплошная арка от края до края с концами,
  // висящими над дном; под вершиной арки бугор на дне — с него можно подпрыгнуть к арке. Наверх попадают
  // вылетом со стены на концы арки, сверху бьют тех, кто внизу; внизу риск задеть шлемом свод у концов.
  const r = room([
    { x: 0, y: -4.9 }, { x: 1.6, y: -5.1 }, { x: 3.6, y: -6.0 }, { x: 6.5, y: -6.6 }, { x: 9.4, y: -6.1 }, { x: 11.8, y: -4.6 },
    { x: 13.6, y: -1.9 }, { x: 14.3, y: 1.2 }, { x: 13.6, y: 4.4 }, { x: 11.6, y: 7.1 }, { x: 8.2, y: 8.9 }, { x: 4, y: 9.7 }, { x: 0, y: 9.9 },
  ]);
  const top: V[] = [], bot: V[] = [];
  for (let i = 0; i <= 20; i++) {
    const x = -9.4 + (18.8 * i) / 20, k = x / 9.4;
    top.push({ x, y: 3.6 - 3.6 * k * k }); // свод на метр выше: под ним реально проехать
    bot.push({ x, y: 2.6 - 3.6 * k * k });
  }
  const archPoly = [...top, { x: 9.6, y: -0.5 }, ...bot.reverse(), { x: -9.6, y: -0.5 }].reverse();
  return finish({
    name: 'Арка', tag: 'crash', view: OVAL_VIEW, walls: r.walls, props: [archPoly], chains: [r.interior, archPoly],
    floorY: -6.6, spawnX: 6.8, spawnFrom: -2, safe: [{ x: 0, y: 3.4 }], seesaws: [],
  });
}

function crevice(): Arena {
  // Идея арены 4 — риск края: остров из двух холмов, между ними узкая расщелина до воды. Своё: внешние края —
  // полные изгибы внутрь (за карту не вылететь), опасна только расщелина посередине: столкнуть туда соперника
  // или провалиться самому. Щель 1 м — уже колёсной базы: прямой газ перевозит, упасть можно только от толчка.
  const xa = 10, y0 = -0.8, R = 3.0, end = 55;
  const pipe = quarterPipe(xa, y0, R, end);
  const shell = pipeShell(xa, y0, R, end, 1.0, -30);
  const last = shell[shell.length - 1];
  const half: V[] = [
    { x: 0.5, y: -3.2 }, { x: 0.5, y: -1.1 }, { x: 0.95, y: -0.45 }, { x: 3.4, y: 0.4 }, { x: 5.4, y: 0.6 }, { x: 7.6, y: 0.0 },
    { x: 9.0, y: -0.7 }, ...pipe.slice(1), ...shell, { x: last.x - 0.6, y: last.y - 1.4 }, { x: 8.5, y: -4.8 }, { x: 4, y: -5.4 }, { x: 1.8, y: -4.4 },
  ];
  const right = half.reverse();
  const left = right.map(flip).reverse();
  return finish({
    name: 'Расщелина', tag: 'crash', view: { x0: -17.5, y0: -8.5, x1: 17.5, y1: 12 }, walls: [], props: [left, right], chains: [left, right],
    floorY: -0.8, spawnX: 6.2, spawnFrom: 4, safe: [{ x: -5.2, y: 0.6 }, { x: 5.2, y: 0.6 }],
    seesaws: [], pits: [{ x0: -0.5, x1: 0.5, jumpable: true }],
  });
}

function carousel(): Arena {
  // Идея арены 7 — хаос: круг в центре и петли по бокам. Своё: круг — вращающаяся карусель, висит на оси над дном
  // (второй уровень, на нём едут, пока он не провернётся), по бокам у стен круглые карманы-петли: въехал с разгона —
  // прокрутило и выбросило обратно. Арена «на удачу».
  const r = room([
    { x: 0, y: -6.6 }, { x: 4, y: -6.6 }, { x: 6.6, y: -6.4 }, { x: 8.2, y: -7.6 }, { x: 10.2, y: -8.6 }, { x: 12.4, y: -8.2 },
    { x: 13.9, y: -6.2 }, { x: 14.3, y: -2.6 }, { x: 14.1, y: 1.2 }, { x: 13.3, y: 4.6 }, { x: 11.2, y: 7.3 }, { x: 8, y: 9 }, { x: 4, y: 9.7 }, { x: 0, y: 9.9 },
  ]);
  return finish({
    name: 'Карусель', tag: 'crash', hardTilt: { far: 30, air: 28 }, view: { x0: -15.5, y0: -10.2, x1: 15.5, y1: 11.3 }, walls: r.walls, props: [], chains: [r.interior],
    floorY: -8.6, spawnX: 5, spawnFrom: -3, safe: [{ x: 0, y: 1 }],
    seesaws: [{ x: 0, y: -0.5, shape: circle(0, 0, 2.5, 12), limit: Infinity, kind: 'drum', damping: 0.6 }], // под каруселью 3.6 м — проезд без удара шлемом
  });
}

function dunes(): Arena {
  // Идея арены 9 — волнистое дно постоянно подбрасывает. Своё: три бархана, средний самый высокий — «царь горы»
  // на острове; края — изгибы внутрь, за карту не вылететь. Вода сначала заливает ложбины между барханами.
  const xa = 11.6, y0 = -1.2, R = 3.0, end = 55;
  const pipeR = quarterPipe(xa, y0, R, end);
  const pipeL = pipeR.map(flip).reverse();
  const shellR = pipeShell(xa, y0, R, end, 1.0, -30);
  const lastR = shellR[shellR.length - 1];
  const shellL = shellR.map(flip).reverse();
  const floor: V[] = [];
  for (let i = 0; i <= 40; i++) {
    const x = -xa + (2 * xa * i) / 40;
    // Средний бархан выше (1.8 м), боковые ниже (0.7 м), у краёв дно сходит к началу изгиба.
    floor.push({ x, y: y0 + 1.8 * Math.exp(-((x / 2.4) ** 2)) + 0.7 * Math.sin((Math.PI * x) / xa) ** 2 });
  }
  const keel = [{ x: 10.5, y: -4.6 }, { x: 0, y: -6 }, { x: -10.5, y: -4.6 }];
  const poly = [...pipeL, ...floor.slice(1, -1), ...pipeR, ...shellR, { x: lastR.x - 0.5, y: lastR.y - 1.2 }, ...keel,
    { x: -lastR.x + 0.5, y: lastR.y - 1.2 }, ...shellL].reverse();
  return finish({
    name: 'Барханы', tag: 'crash', view: { x0: -19, y0: -8.5, x1: 19, y1: 13 }, walls: [], props: [poly], chains: [poly],
    floorY: -1.2, spawnX: 6, spawnFrom: 4, safe: [{ x: 0, y: 0.6 }], seesaws: [],
  });
}


// ---------- Партия 3: идеи Crash IT 10 и 15, без их слабых мест ----------

function bowls(): Arena {
  // Идея арены 10 — два островка-чаши и полка над разрывом. Слабое место оригинала — из чаши не выбраться.
  // Своё: чаши мелкие; внешний край — изгиб внутрь, внутренний — пологий трамплин к разрыву: с него прыгают
  // Щель уже машинки (1 м): прямой газ перевозит через неё, упасть можно только от толчка. Полка над щелью —
  // второй уровень, туда залетают вылетом с внешних изгибов.
  const xa = 10.4, y0 = -1.6, R = 2.8, end = 55;
  const pipe = quarterPipe(xa, y0, R, end);
  const shell = pipeShell(xa, y0, R, end, 1.0, -30);
  const last = shell[shell.length - 1];
  const half: V[] = [
    { x: 0.5, y: -3.4 }, { x: 0.5, y: -1.0 }, { x: 0.85, y: -0.82 }, { x: 2.4, y: -1.05 }, { x: 4.4, y: -1.45 }, { x: 6, y: -1.62 }, { x: 7.4, y: -1.7 },
    { x: 9.2, y: -1.65 }, ...pipe.slice(1), ...shell, { x: last.x - 0.6, y: last.y - 1.3 }, { x: 9, y: -4.8 }, { x: 4.5, y: -5.4 }, { x: 2.2, y: -4.6 },
  ];
  const right = half.reverse();
  const left = right.map(flip).reverse();
  const shelf = roundedBox(0, 2.6, 4.4, 0.9);
  return finish({
    name: 'Чаши', tag: 'crash', view: { x0: -17, y0: -8.5, x1: 17, y1: 12 }, walls: [], props: [left, right, shelf], chains: [left, right, shelf],
    floorY: -1.7, spawnX: 7.2, spawnFrom: 2, safe: [{ x: 0, y: 3.1 }],
    seesaws: [], pits: [{ x0: -0.5, x1: 0.5, jumpable: true }],
  });
}

function twinSeesaws(): Arena {
  // Идея арены 15 — цепочка из двух качелей. Слабое место оригинала — много самопереворотов на двух качелях.
  // Своё: арена обычной ширины, качели короче и ниже, ход до 14°, сильнее демпфированы — перекидывают, но не швыряют.
  // Под каждыми качелями ложе: под поднятый конец не подлезть и не удариться о него шлемом снизу.
  // Между качелями невысокий бугор-перемычка. Старт на внешних концах качелей.
  const r = room(OVAL);
  const mound = circle(0, -9.6, 3.6, 60).filter((p) => p.y > -6.85);
  const bed = (x: number) => roundedBox(x + Math.sign(x) * -0.45, -6.75, 8.0, 1.1, 0.45); // ложе до самого внутреннего конца балки
  const swing = (x: number): Seesaw => ({ x, y: -5.2, shape: plank(7.6, 1.2, 0.15, 0.45), limit: (14 * Math.PI) / 180, damping: 3 });
  const beds = [bed(-7), bed(7)];
  return finish({
    name: 'Двое качелей', tag: 'crash', view: OVAL_VIEW, walls: r.walls, props: [mound, ...beds], chains: [r.interior, mound, ...beds],
    floorY: -6.8, spawnX: 0, safe: [{ x: 0, y: -4.5 }], seesaws: [swing(-7), swing(7)],
    spawns: [{ x: -8.6, y: -3.55 }, { x: 8.6, y: -3.55 }],
  });
}

// ---------- По мотивам ранних арен Drive Ahead (свои формы) ----------

function wateringHole(): Arena {
  // «Водопой»: обе машинки стартуют на выпуклом острове, висящем над полутрубой. Дно полутрубы под уклоном
  // сходится к промоине в середине (2.2 м, короче машинки: с разгона перелетают, медленно и от толчка — проваливаются):
  // свалился с острова — тебя тянет к яме, а верхний сталкивает. Наверх обратно — разгон по дну и вылет
  // с высокой изогнутой стены. Отличие от Чаш и Расщелины: бой идёт на острове, полутруба — зона падения.
  const xa = 8.6, y0 = -2.0, R = 4.6, end = 60, G = 1.1; // G — половина промоины
  const pipe = quarterPipe(xa, y0, R, end);
  const shell = pipeShell(xa, y0, R, end, 1.0, -10);
  const last = shell[shell.length - 1];
  const half: V[] = [
    { x: G, y: -12 }, { x: G, y: -3.9 }, { x: G + 0.15, y: -3.45 }, { x: G + 0.5, y: -3.25 }, { x: 3, y: -3.0 }, { x: 5, y: -2.6 },
    { x: 7, y: -2.15 }, ...pipe, ...shell, { x: last.x, y: -12 },
  ];
  const right = half.reverse();
  const left = right.map(flip).reverse();
  // Остров-«бублик»: верх выпуклый, низ тоже выгнут вверх, концы скруглены.
  const isl: V[] = [];
  for (let x = 5; x >= -5; x -= 0.5) isl.push({ x, y: 1.8 - 0.6 * Math.max(0, (Math.abs(x) - 3.8) / 1.2) ** 2 }); // середина ровная: стоящие не скатываются
  for (let i = 1; i < 6; i++) { const a = Math.PI / 2 + (Math.PI * i) / 6; isl.push({ x: -5 + 0.4 * Math.cos(a), y: 0.6 + 0.4 * Math.sin(a) }); } // скруглённый конец
  for (let x = -5; x <= 5; x += 0.5) isl.push({ x, y: 0.2 + 0.5 * (1 - (x / 5) ** 2) });
  for (let i = 1; i < 6; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 6; isl.push({ x: 5 + 0.4 * Math.cos(a), y: 0.6 + 0.4 * Math.sin(a) }); }
  return finish({
    name: 'Водопой', tag: 'crash', view: { x0: -17, y0: -8.5, x1: 17, y1: 12 }, walls: [], props: [left, right, isl], chains: [left, right, isl],
    floorY: -3.25, spawnX: 2.0, spawnFrom: 5, safe: [{ x: 0, y: 1.8 }],
    seesaws: [], pits: [{ x0: -G, x1: G, jumpable: true }],
  });
}

function eight(): Arena {
  // «Восьмёрка»: капсула из двух половин — потолок посередине свисает выступом, по полке на средней высоте в каждой
  // половине. Внизу бой на дне с бугром посередине; полки — второй уровень, на них залетают с изогнутой стены своей
  // половины. Выступ потолка делит арену: перелёт поверху из половины в половину сбивается о него.
  const r = room([
    { x: 0, y: -6.2 }, { x: 2.6, y: -6.55 }, { x: 6.2, y: -6.6 }, { x: 9.4, y: -5.7 }, { x: 12, y: -3.6 }, { x: 13.6, y: -0.8 },
    { x: 14.1, y: 2.2 }, { x: 13.4, y: 5.2 }, { x: 11.4, y: 7.6 }, { x: 8.4, y: 8.8 }, { x: 5.4, y: 8.5 }, { x: 3, y: 7.2 }, { x: 1.2, y: 5.6 }, { x: 0, y: 4.8 },
  ]);
  const shelfL = roundedBox(-6.9, 0.6, 5.8, 0.8), shelfR = roundedBox(6.9, 0.6, 5.8, 0.8); // на полке помещаются двое
  return finish({
    name: 'Восьмёрка', tag: 'crash', view: OVAL_VIEW, walls: r.walls, props: [shelfL, shelfR], chains: [r.interior, shelfL, shelfR],
    floorY: -6.6, spawnX: 4.4, spawnFrom: -2, safe: [{ x: -6.9, y: 1.0 }, { x: 6.9, y: 1.0 }], seesaws: [],
  });
}

// turn — сколько раз эта арена уже выпадала в партии (для арен, где стороны чередуются).
export function buildArenas(turn = 0): Arena[] {
  return [bridge(), centerSeesaw(), drum(), waves(), step(turn), raft(), twoShelves(turn), bowlIsland(), twoIslands(), plateau(), highSeesaw(), tiers(turn), capsule(), arch(), crevice(), carousel(), dunes(), bowls(), twinSeesaws(), wateringHole(), eight()];
}
