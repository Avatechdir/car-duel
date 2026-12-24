// Простой бот (одного уровня, параметры Medium из разбора). Возвращает направление -1/0/+1.
// Упрощённая версия автомата из референса: выравнивание, атака, отступление, уход от воды, выход из застревания.
import { BOT, BOT_LEVELS, BOT_PRO, BotLevel, BotParams, DEG } from './config';
import type { Match } from './match';
import type { Temper } from './racers';
import { CLIMB, ClimbInfo, ClimbRoute } from './climbRoutes';

type State = 'attack' | 'retreat' | 'unstick' | 'safe' | 'windup';

export class Bot {
  readonly p: BotParams;
  private last = 0;
  private sinceDecision = 0;
  private climbs = true;
  private nearJitter = 0; // разный от раунда к раунду допуск «на дыбах»: два одинаковых бота не бьются шлемами симметрично
  private state: State = 'attack';
  private timer = 0;
  private stuckTime = 0;
  private coinFlipped = false;

  private temperTimer = 0; // таймер приёмов характера (разгон у Акробата, ложная атака у Лисы)

  // Подъём на второй уровень по найденному пути: подъехать к точке разгона, встать, газ до высоты, в воздухе выровняться.
  // climbSkill 0..1 — точность: чем меньше, тем больше разброс точки разгона и момента, когда бот отпускает газ.
  readonly climbSkill: number;
  private climb: { r: ClimbRoute; xs: number; v: number; phase: 'approach' | 'settle' | 'go' | 'air'; t: number; up: (p: { x: number; y: number }) => boolean } | null = null;
  private climbCool = 0;
  get climbing() { return this.climb?.phase === 'go' || this.climb?.phase === 'air'; }

  // power — множитель мотора гонщика лестницы (подстройка силы по ступеням) [подобрано симуляцией].
  constructor(readonly level: BotLevel = 'medium', readonly temper: Temper = 'normal', power = 1, pro = false, mistakes?: number) {
    const p = { ...BOT_LEVELS[level], ...(pro ? BOT_PRO : {}) };
    if (mistakes !== undefined) p.hesitate = mistakes;
    p.motor = { ...p.motor, wheelTorque: p.motor.wheelTorque * power, vehicleTorque: p.motor.vehicleTorque * power };
    // Характер поверх уровня сложности [на глаз].
    if (temper === 'sleepy') Object.assign(p, { reaction: Math.max(p.reaction, 1.2), hesitate: Math.max(p.hesitate, 0.5) });
    if (temper === 'coward') Object.assign(p, { climbFrom: 3, climbChance: 1, retreatChance: 1, nearTiltTolDeg: 30 });
    if (temper === 'ram') Object.assign(p, { retreatChance: 0, nearTiltTolDeg: 60, farTiltTolDeg: Math.max(p.farTiltTolDeg, 35) });
    if (temper === 'king') Object.assign(p, { climbFrom: 0, climbChance: 1 });
    this.p = p;
    // Ловкость подъёма [на глаз]: новички и Трус промахиваются чаще, Акробат и Царь Горы — без промаха.
    this.climbSkill = temper === 'acrobat' || temper === 'king' ? 1 : temper === 'coward' || temper === 'sleepy' ? 0.3 : { easy: 0.45, medium: 0.75, hard: 0.9 }[level];
  }

  reset() {
    this.climbs = Math.random() < this.p.climbChance;
    this.nearJitter = (Math.random() * 2 - 1) * 20;
    this.sinceDecision = Infinity;
    this.state = 'attack';
    this.timer = 0;
    this.stuckTime = 0;
    this.coinFlipped = false;
    this.temperTimer = 2 + Math.random() * 2;
    this.climb = null;
    this.climbCool = 0;
  }

  // Время реакции: решение меняется не чаще раза в p.reaction секунд.
  decide(m: Match, me: number, dt: number): number {
    this.climbCool -= dt;
    // Начатый подъём ведётся каждый шаг, без задержки реакции: это заученное движение.
    if (this.climb) return (this.last = this.climbStep(m, me, dt));
    this.sinceDecision += dt;
    if (this.sinceDecision < this.p.reaction) return this.last;
    this.sinceDecision = 0;
    this.last = Math.random() < this.p.hesitate ? 0 : this.think(m, me, Math.max(dt, this.p.reaction));
    return this.last;
  }

  private think(m: Match, me: number, dt: number): number {
    const car = m.cars[me], opp = m.cars[1 - me];
    const pos = car.body.getPosition(), oppPos = opp.body.getPosition();
    const tilt = car.tilt() / DEG, oppTilt = opp.tilt() / DEG;
    this.timer = Math.max(0, this.timer - dt);

    const dist = Math.abs(oppPos.x - pos.x);

    // 1. Упёрлись (в стену или в соперника) и стоим: отъезжаем, разгоняемся и пробуем снова.
    const speed = car.body.getLinearVelocity().length();
    this.stuckTime = speed < BOT.stuckSpeed && this.state === 'attack' ? this.stuckTime + dt : 0;
    if (this.stuckTime > BOT.stuckTime) {
      this.state = 'unstick';
      this.timer = BOT.unstickTime;
      this.stuckTime = 0;
    }

    // 2. Выравнивание кузова. Газ +1 крутит кузов против часовой, -1 по часовой.
    // Вблизи соперника допуск большой: машинка встаёт на дыбы и накрывает его шлем.
    const pitAt = (x: number) => m.arena.pits.some((p) => x > p.x0 && x < p.x1);
    const ht = this.level === 'hard' ? m.arena.hardTilt : undefined; // знание арены у сложного
    const tol = !car.grounded ? ht?.air ?? this.p.airTiltTolDeg : dist < BOT.nearDist ? this.p.nearTiltTolDeg + this.nearJitter : ht?.far ?? this.p.farTiltTolDeg;
    if (Math.abs(tilt) > tol) {
      const fix = tilt > 0 ? -1 : 1;
      // На земле выравнивание — это ещё и газ: у края ямы лучше не выравниваться, чем съехать в неё.
      return car.grounded && pitAt(pos.x + fix * BOT.pitLookahead) ? 0 : fix;
    }
    if (!car.grounded) return 0;

    // 3. Высота: перед водой (Сложный — заранее) уходим на ближайшее безопасное место, если оно выше нас, и стоим там.
    const climbNow = m.waterRising || m.roundTime > this.p.climbFrom;
    // На аренах со вторым уровнем — по пути наверх: когда соперник наверху, к воде или если наверху наше место (Царь).
    // У арены с двумя полками (Восьмёрка) второй путь записан под ключом «@L» — выбираем полку соперника, иначе ближнюю.
    const key = m.arena.name + (m.arena.variant ? '#' + m.arena.variant : '');
    const infos = [CLIMB[key], CLIMB[key + '@L']].filter(Boolean);
    const onT = (t: ClimbInfo['target'], p: { x: number; y: number }) => p.x > t.x0 && p.x < t.x1 && p.y > t.y - 0.4;
    const mid = (t: ClimbInfo['target']) => Math.abs((t.x0 + t.x1) / 2 - pos.x);
    const info = infos.find((i) => onT(i.target, oppPos)) ?? infos.sort((a, b) => mid(a.target) - mid(b.target))[0];
    if (info) {
      const on = (p: { x: number; y: number }) => infos.some((i) => onT(i.target, p));
      const routes = info.routes[car.spec.id];
      if (!on(pos) && routes?.length && this.climbCool <= 0 && (on(oppPos) || (this.climbs && climbNow) || this.temper === 'king')) {
        const r = routes.reduce((a, b) => (Math.abs(a.xs - pos.x) < Math.abs(b.xs - pos.x) ? a : b));
        const miss = 1 - this.climbSkill, j = () => (Math.random() * 2 - 1) * miss;
        this.climb = { r, xs: r.xs + j() * 1.2, v: r.v + j() * (r.mode === 'Y' ? 0.8 : 0.25), phase: 'approach', t: 0, up: on };
        return this.climbStep(m, me, dt);
      }
    }

    const target = m.arena.safePoints.reduce((a, b) => (Math.abs(a.x - pos.x) < Math.abs(b.x - pos.x) ? a : b));
    if (!info && this.climbs && climbNow && this.state !== 'unstick' && (target.y > pos.y - 1 || m.waterRising)) {
      const dx = target.x - pos.x;
      if (Math.abs(dx) > 1.5 && Math.abs(oppPos.x - pos.x) > 4) return Math.sign(dx);
    }

    // 3б. Характер.
    this.temperTimer -= dt;
    const toOpp0 = Math.sign(oppPos.x - pos.x) || 1;
    const oppLow = oppPos.y < pos.y - 1.5, oppDown = Math.abs(oppTilt) > 35;
    if (this.temper === 'king') {
      // Царь: самое высокое место арены — его; оттуда сбивает только тех, кто подобрался вплотную.
      const high = m.arena.safePoints.reduce((a, b) => (b.y > a.y ? b : a));
      if (Math.abs(high.x - pos.x) > 1.5 && dist > 3.5) return Math.sign(high.x - pos.x);
      if (dist > 3.5) return 0;
    }
    if (this.temper === 'coward' && dist < 6 && !oppLow && !oppDown && this.state === 'attack') {
      // Трус: близко не подпускает, пока соперник не ниже его и не опрокинулся.
      this.state = 'retreat';
      this.timer = 0.8;
    }
    if (this.temper === 'acrobat' && this.state === 'attack' && dist > 10 && this.temperTimer <= 0) {
      // Акробат: отъезжает к своей стене и разгоняется по изгибу, чтобы прилететь сверху.
      this.state = 'windup';
      this.timer = 1.3;
      this.temperTimer = 6 + Math.random() * 2;
    }
    if (this.temper === 'trickster' && this.state === 'attack' && dist < 6 && dist > 3 && this.temperTimer <= 0 && !oppDown) {
      // Лиса: ложная атака — подъехала и отскочила; бьёт, когда соперник встал на дыбы.
      this.state = 'retreat';
      this.timer = 0.6;
      this.temperTimer = 1.8 + Math.random();
    }
    if (this.state === 'windup' && this.timer > 0) return -toOpp0;

    // 4. Отступление: соперник рядом, наклонён сильнее и едет на нас. Монетка один раз за эпизод [разбор].
    const oppComing = Math.sign(opp.body.getLinearVelocity().x) === Math.sign(pos.x - oppPos.x);
    const shouldRetreat = Math.abs(tilt) < 20 && Math.abs(oppTilt) > Math.abs(tilt) && oppComing && dist < BOT.retreatDist
      && Math.max(Math.abs(tilt), Math.abs(oppTilt)) >= BOT.retreatTiltDeg;
    if (shouldRetreat && this.state === 'attack' && !this.coinFlipped) {
      this.coinFlipped = true;
      // Монетка 50% [разбор]; Сложный отступает всегда: соперник с зажатым газом сам встанет на дыбы и перевернётся.
      if (Math.random() < this.p.retreatChance) {
        this.state = 'retreat';
        this.timer = BOT.unstickTime;
      }
    }
    if (!shouldRetreat) this.coinFlipped = false;

    if (this.timer === 0) this.state = 'attack';
    // Отступать некуда: позади провал — встречаем соперника лицом, а не пятимся к краю.
    if ((this.state === 'retreat' || this.state === 'unstick') && m.arena.pits.some((p) => { const x = pos.x - (Math.sign(oppPos.x - pos.x) || 1) * BOT.pitLookahead; return x > p.x0 && x < p.x1 && p.x1 - p.x0 >= 1.5; })) this.state = 'attack';
    const toOpp = Math.sign(oppPos.x - pos.x) || 1;
    // Сложный не лезет снизу на того, кто выше и ещё не спустился: ждёт его у себя, пока не пришла вода.
    // На аренах с путями наверх (info) вместо этого работает подъём.
    if (!info && this.level === 'hard' && this.state === 'attack' && !m.waterRising && oppPos.y > pos.y + 1.4 && dist > 4 && opp.grounded) return 0;
    const dir = this.state === 'retreat' || this.state === 'unstick' || this.state === 'windup' ? -toOpp : toOpp;
    // 5. Ямы. Узкую (jumpable) перепрыгиваем с разгона: если скорости мало — отъезжаем и разгоняемся.
    // Яму под качелями переезжаем по балке, когда наш конец не поднят. Остальные объезжаем [разбор: радиус поиска ям].
    const vx = car.body.getLinearVelocity().x;
    const pitAhead = (x: number) => m.arena.pits.find((p) => x > p.x0 && x < p.x1);
    const saw = m.seesaws[0]?.body.getAngle() ?? 0;
    const passable = (p: { x0: number; x1: number; jumpable?: boolean; seesaw?: boolean }, d: number) => {
      if (p.x1 - p.x0 < 1.5) return true; // щель уже колёсной базы — проезжаем
      if (p.seesaw) return -d * saw >= -2 * DEG; // едем вправо (d=+1) — нужен опущенный или ровный левый конец
      if (p.jumpable) return Math.sign(vx) === d && Math.abs(vx) > BOT.jumpSpeed;
      return false;
    };
    // Низкая балка качелей впереди и мы под ней — туда не едем: шлем ударится снизу. Стоим, пока балка не поднимется.
    if (lowBeamAhead(m, pos.x, pos.y, dir)) return dir === toOpp && this.state === 'attack' ? 0 : -dir;
    const ahead = pitAhead(pos.x + dir * BOT.pitLookahead);
    if (ahead?.jumpable && !passable(ahead, dir) && this.state === 'attack' && dist > 3) {
      this.state = 'unstick'; // отъехать для разгона
      this.timer = BOT.unstickTime;
      return -dir;
    }
    if (ahead && passable(ahead, dir)) return dir;
    const brake = Math.abs(vx) > 0.5 ? pitAhead(pos.x + Math.sign(vx) * (BOT.pitLookahead + Math.abs(vx) * 0.4)) : undefined;
    if (brake && !passable(brake, Math.sign(vx))) return -Math.sign(vx);
    if (ahead) return 0;
    return dir;
  }

  private climbStep(m: Match, me: number, dt: number): number {
    const c = this.climb!, car = m.cars[me], pos = car.body.getPosition(), tilt = car.tilt() / DEG;
    const level = Math.abs(tilt) > 16 ? (tilt > 0 ? -1 : 1) : 0;
    c.t += dt;
    const done = (cool: number) => { this.climb = null; this.climbCool = cool; return 0; };
    // Соперник рядом (и не наверху, куда мы лезем), а мы ещё не в полёте — подъём бросаем и бьёмся: разгон с ним под боком кончается кувырком.
    const opp = m.cars[1 - me].body.getPosition();
    if (c.phase !== 'air' && !c.up(opp) && Math.abs(opp.x - pos.x) < 3.5 && Math.abs(opp.y - pos.y) < 2.5) return done(1.5);
    if (c.phase === 'approach') {
      if (c.t > 7) return done(1);
      const dx = c.xs - pos.x, vx = car.body.getLinearVelocity().x;
      if (Math.abs(dx) > 0.4 || Math.abs(vx) > 0.8) {
        if (Math.abs(tilt) > 40) return level;
        // Подъезжаем без разгона: ближе к точке — тормозим встречным газом, чтобы не проскочить.
        if (Math.abs(vx) > 0.8 && (Math.abs(dx) <= 0.4 || (Math.sign(vx) === Math.sign(dx) && Math.abs(vx) > 1 + Math.abs(dx) * 1.2))) return -Math.sign(vx);
        return Math.abs(dx) > 0.4 ? Math.sign(dx) : 0;
      }
      c.phase = 'settle'; c.t = 0;
    }
    if (c.phase === 'settle') {
      // Как в поиске путей: полсекунды без газа на месте (на склоне машинку немного скатит — путь это учитывает).
      if (c.t < 0.5) return Math.abs(tilt) > 15 ? level : 0;
      c.phase = 'go'; c.t = 0;
    }
    if (c.phase === 'go') {
      if (c.t < 4.5 && (c.r.mode === 'T' ? c.t < c.v : pos.y < c.v)) return c.r.d;
      c.phase = 'air'; c.t = 0;
    }
    // В воздухе — выравнивание или ничего; приземлились — подъём закончен (не вышло — новая попытка после паузы).
    if (c.t > 5 || (car.grounded && Math.abs(tilt) < 30 && c.t > 0.5)) return done(0.8);
    return car.grounded ? (Math.abs(tilt) > 40 ? level : 0) : c.r.level ? level : 0;
  }
}

// Нижний край балки качелей над точкой x (мировые координаты), или null, если балки над x нет.
function beamBottom(m: Match, x: number): number | null {
  let best: number | null = null;
  for (const sw of m.seesaws) {
    const b = sw.body, shape = b.getFixtureList()?.getShape() as unknown as { m_vertices?: { x: number; y: number }[] };
    const vs = shape?.m_vertices?.map((v) => b.getWorldPoint(v as never));
    if (!vs) continue;
    for (let i = 0; i < vs.length; i++) {
      const u = vs[i], v = vs[(i + 1) % vs.length];
      if ((u.x - x) * (v.x - x) > 0 || u.x === v.x) continue;
      const y = u.y + ((x - u.x) / (v.x - u.x)) * (v.y - u.y);
      if (best === null || y < best) best = y;
    }
  }
  return best;
}

// Впереди на 1–3 м балка ниже роста машинки со шлемом, а мы под ней (не на ней) [на глаз: 0.7–2.7 м над колёсами].
function lowBeamAhead(m: Match, x: number, y: number, dir: number): boolean {
  const ground = y - 1.15;
  for (const d of [1, 2, 3]) {
    const yb = beamBottom(m, x + dir * d);
    if (yb !== null && yb - ground > 0.7 && yb - ground < 2.7) return true; // ниже 0.7 — край-пандус, на него заезжают
  }
  return false;
}

