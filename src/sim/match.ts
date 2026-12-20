// Партия: мир planck, арена, две машинки, вода, раунды и счёт. Ничего не знает об отрисовке и вводе.
import { Body, Chain, Contact, Polygon, RevoluteJoint, Vec2, World } from 'planck';
import { Arena, buildArenas, SEESAW } from './arenas';
import { Bot } from './bot';
import { Car, PartState, Tag } from './car';
import { CARS, type CarId } from './cars';
import type { Temper } from './racers';
import { BOT_LEVELS, BotLevel, Motor, PLAYER_MOTOR, RULES, WORLD } from './config';

export type Mode = 'pvp' | 'bot';
export type Phase = 'countdown' | 'play' | 'slowmo' | 'fade' | 'matchover';
export interface RoundResult {
  loser: number; // -1 = ничья
  reason: 'шлем' | 'вода' | 'за экраном' | 'шлем о шлем';
}
// События для эффектов: отрисовка забирает их каждый кадр.
export type MatchEvent =
  | { type: 'impact'; x: number; y: number; strength: number; cars: number[] } // машинки ударились друг о друга
  | { type: 'bump'; x: number; y: number; strength: number; car: number } // машинка ударилась о землю или стену
  | { type: 'headHit'; car: number; x: number; y: number }; // шлем погиб (крестик)

export interface SeesawState {
  x: number;
  y: number;
  a: number;
}
export interface Snapshot {
  cars: PartState[][];
  seesaws: SeesawState[];
}

export class Match {
  score = [0, 0];
  arena!: Arena;
  world!: World;
  cars!: Car[];
  seesaws: { body: Body }[] = [];
  phase: Phase = 'countdown';
  phaseTime = 0; // реальные секунды в текущей фазе
  roundTime = 0; // секунды симуляции с начала игры в раунде
  waterY = 0;
  result: RoundResult | null = null;
  inputs = [0, 0];
  prev!: Snapshot;
  curr!: Snapshot;
  alpha = 0;
  private acc = 0;
  events: MatchEvent[] = [];
  freeze = 0; // стоп-кадр после удара по шлему, реальные секунды
  private bag: number[] = [];
  private plays: number[] = [];
  private bot: Bot | null;
  motors: Motor[]; // мотор каждой машинки: у игрока свой, у бота — по уровню
  boosts: boolean[]; // усиление мотора по скорости (бот Сложный)
  private pendingDeaths: { car: number; reason: RoundResult['reason']; depth?: number }[] = [];

  constructor(readonly mode: Mode, readonly level: BotLevel = 'medium', readonly onlyArena: string | null = null, readonly carIds: [CarId, CarId] = ['zhuk', 'zhuk'], botOpts: { temper?: Temper; power?: number; pro?: boolean; mistakes?: number } = {}) {
    this.bot = mode === 'bot' ? new Bot(level, botOpts.temper ?? 'normal', botOpts.power ?? 1, botOpts.pro, botOpts.mistakes) : null;
    this.motors = [PLAYER_MOTOR, this.bot ? this.bot.p.motor : PLAYER_MOTOR];
    this.boosts = [false, !!this.bot?.p.boost];
    this.newRound();
  }

  private nextArena(): Arena {
    // Выбранная в меню арена (для проверки) — всегда она; иначе «мешок» без повторов [разбор].
    const only = this.onlyArena ? buildArenas().findIndex((a) => a.name === this.onlyArena) : -1;
    if (only < 0 && this.bag.length === 0) {
      this.bag = buildArenas().map((_, i) => i).sort(() => Math.random() - 0.5);
    }
    const i = only >= 0 && this.bag.length === 0 ? only : this.bag.pop()!;
    this.plays[i] = (this.plays[i] ?? 0) + 1;
    return buildArenas(this.plays[i] - 1)[i]; // строится заново: у некоторых арен стороны чередуются
  }

  private newRound() {
    this.arena = this.nextArena();
    this.world = new World({ gravity: Vec2(0, WORLD.gravity) });
    const ground = this.world.createBody();
    for (const loop of this.arena.chains) {
      ground.createFixture({ shape: new Chain(loop.map((p) => Vec2(p.x, p.y)), true), friction: WORLD.defaultFriction, userData: { kind: 'arena' } as Tag });
    }
    this.seesaws = this.arena.seesaws.map((s) => {
      const b = this.world.createBody({ type: 'dynamic', position: Vec2(s.x, s.y), angularDamping: s.damping ?? SEESAW.angularDamping });
      b.createFixture({ shape: new Polygon(s.shape.map((p) => Vec2(p.x, p.y))), density: 1, friction: WORLD.defaultFriction, userData: { kind: 'seesaw' } as Tag });
      const md = { mass: 0, center: Vec2(0, 0), I: 0 };
      b.getMassData(md);
      b.setMassData({ mass: SEESAW.mass, center: md.center, I: (md.I * SEESAW.mass) / md.mass });
      // В референсе ось держит заморозка позиции; шарнир к земле даёт то же самое. collideConnected: иначе качели проходят сквозь пол.
      // Барабан (без ограничителя) утоплен в дно и с ареной не сталкивается — только с машинками.
      this.world.createJoint(new RevoluteJoint(isFinite(s.limit) ? { collideConnected: true, enableLimit: true, lowerAngle: -s.limit, upperAngle: s.limit } : {}, ground, b, Vec2(s.x, s.y)));
      return { body: b };
    });
    const [a, b] = this.arena.spawns;
    // Машинки разного размера: старт поднимаем так, чтобы колёса не оказались в земле.
    const bottom = (id: CarId) => CARS[id].axleY - CARS[id].wheelR; // низ колёс относительно центра кузова
    const lift = (id: CarId) => Math.max(0, bottom('zhuk') - bottom(id));
    this.cars = [
      new Car(this.world, 0, a.x, a.y + lift(this.carIds[0]), 1, CARS[this.carIds[0]]),
      new Car(this.world, 1, b.x, b.y + lift(this.carIds[1]), -1, CARS[this.carIds[1]]),
    ];
    this.world.on('begin-contact', (c: Contact) => this.onContact(c));
    this.waterY = this.arena.floorY - RULES.waterStartBelowFloor;
    this.roundTime = 0;
    this.result = null;
    this.pendingDeaths = [];
    this.events = [];
    this.freeze = 0;
    this.bot?.reset();
    this.setPhase('countdown');
    this.acc = 0;
    this.curr = this.snapshot();
    this.prev = this.curr;
  }

  private onContact(c: Contact) {
    const ta = c.getFixtureA().getUserData() as Tag;
    const tb = c.getFixtureB().getUserData() as Tag;
    const carA = ta?.car !== undefined, carB = tb?.car !== undefined;
    if (carA || carB) {
      const wm = c.getWorldManifold(null);
      const p = wm?.points[0];
      if (wm && p) {
        const va = c.getFixtureA().getBody().getLinearVelocityFromWorldPoint(p);
        const vb = c.getFixtureB().getBody().getLinearVelocityFromWorldPoint(p);
        const strength = Math.abs((va.x - vb.x) * wm.normal.x + (va.y - vb.y) * wm.normal.y);
        if (carA && carB && ta.car !== tb.car) this.events.push({ type: 'impact', x: p.x, y: p.y, strength, cars: [ta.car!, tb.car!] });
        else if (carA !== carB) this.events.push({ type: 'bump', x: p.x, y: p.y, strength, car: (carA ? ta : tb).car! });
      }
    }
    if (ta?.kind === 'head' && tb?.kind === 'head') {
      this.pendingDeaths.push({ car: -1, reason: 'шлем о шлем' });
      return;
    }
    // Касание своей же машинки не считается (страховка к фильтру столкновений в Car).
    if (ta?.kind === 'head' && tb?.car !== ta.car) this.pendingDeaths.push({ car: ta.car!, reason: 'шлем' });
    if (tb?.kind === 'head' && ta?.car !== tb.car) this.pendingDeaths.push({ car: tb.car!, reason: 'шлем' });
  }

  private setPhase(p: Phase) {
    this.phase = p;
    this.phaseTime = 0;
  }

  get timeScale(): number {
    return this.phase === 'slowmo' || this.phase === 'fade' ? RULES.deathTimeScale : 1;
  }

  get waterRising(): boolean {
    return this.roundTime > RULES.waterDelay;
  }

  // Вызывается каждый кадр с реальным временем кадра. inputs — направления игроков (-1/0/1).
  update(realDt: number, inputs: number[]) {
    this.phaseTime += realDt;
    if (this.phase === 'matchover') return;

    if (this.phase === 'countdown' && this.phaseTime >= RULES.countdown) this.setPhase('play');
    if (this.phase === 'slowmo' && this.phaseTime >= RULES.deathSlowmo) this.setPhase('fade');
    if (this.phase === 'fade' && this.phaseTime >= RULES.fade) {
      if (this.score.some((s) => s >= RULES.scoreToWin)) {
        this.setPhase('matchover');
        return;
      }
      this.newRound();
      return;
    }

    if (this.freeze > 0) {
      this.freeze -= realDt;
      return;
    }
    this.acc = Math.min(this.acc + realDt * this.timeScale, 0.25);
    while (this.acc >= WORLD.dt) {
      this.acc -= WORLD.dt;
      this.prev = this.curr;
      this.step(inputs);
      this.curr = this.snapshot();
    }
    this.alpha = this.acc / WORLD.dt;
  }

  private step(inputs: number[]) {
    const dt = WORLD.dt;
    const canDrive = this.phase === 'play';
    const dirs = [inputs[0] ?? 0, inputs[1] ?? 0];
    if (this.bot) dirs[1] = this.bot.decide(this, 1, dt);
    this.inputs = canDrive ? dirs : [0, 0];
    // Во время прыжка наверх бот едет на моторе, на котором пути наверх найдены (см. climbRoutes.ts).
    this.cars.forEach((c, i) => c.drive(this.inputs[i], i === 1 && this.bot?.climbing ? BOT_LEVELS.medium.motor : this.boosts[i] ? boosted(this.motors[i], c) : this.motors[i], dt));
    // Во время отсчёта колёса на тормозе: машинки не скатываются со старта.
    if (this.phase === 'countdown') for (const c of this.cars) for (const w of c.wheels) w.setAngularVelocity(0);

    this.world.step(dt, WORLD.velocityIterations, WORLD.positionIterations);
    if (this.phase === 'play') this.roundTime += dt;
    if (this.waterRising) this.waterY += RULES.waterSpeed * dt;

    // Вода и вылет за экран проверяются по положению шлема.
    const v = this.arena.view;
    for (const car of this.cars) {
      const p = car.head.getPosition();
      const depth = this.waterY - (p.y - car.spec.headH / 2);
      if (depth > 0) this.pendingDeaths.push({ car: car.id, reason: 'вода', depth });
      const m = car.spec.headW;
      if (p.x < v.x0 - m || p.x > v.x1 + m || p.y < v.y0 - m || p.y > v.y1 + m) this.pendingDeaths.push({ car: car.id, reason: 'за экраном' });
    }
    this.resolveDeaths();
  }

  // Первое касание в раунде решает исход [разбор]. Обе гибели в один шаг считаем ничьей [предп.].
  private resolveDeaths() {
    const deaths = this.pendingDeaths;
    this.pendingDeaths = [];
    if (this.result || this.phase !== 'play' || deaths.length === 0) return;
    const draw = deaths.find((d) => d.car === -1);
    let losers = new Set(deaths.map((d) => d.car));
    // Оба шлема коснулись воды в один шаг: проигрывает тот, чей шлем глубже; ничья только при равенстве.
    if (!draw && losers.size > 1 && deaths.every((d) => d.reason === 'вода')) {
      const [a, b] = [0, 1].map((c) => Math.max(...deaths.filter((d) => d.car === c).map((d) => d.depth ?? 0)));
      if (a !== b) {
        const loser = a > b ? 0 : 1;
        losers = new Set([loser]);
        deaths.splice(0, deaths.length, ...deaths.filter((d) => d.car === loser));
      }
    }
    for (const car of losers.has(-1) ? [0, 1] : [...losers]) {
      const p = this.cars[car].head.getPosition();
      this.events.push({ type: 'headHit', car, x: p.x, y: p.y });
    }
    this.freeze = RULES.hitStop;
    if (draw || losers.size > 1) {
      this.result = { loser: -1, reason: draw ? 'шлем о шлем' : deaths[0].reason };
    } else {
      this.result = { loser: deaths[0].car, reason: deaths[0].reason };
      this.score[1 - deaths[0].car]++;
    }
    this.setPhase('slowmo');
  }

  private snapshot(): Snapshot {
    return {
      cars: this.cars.map((c) => c.parts()),
      seesaws: this.seesaws.map((s) => {
        const p = s.body.getPosition();
        return { x: p.x, y: p.y, a: s.body.getAngle() };
      }),
    };
  }
}

// Усиление Hard из разбора: r = |скорость колеса| / максимум, множитель r·(r+1), ограничен 1…1.5.
// (В разборе максимум ещё делится на радиус коллайдера; здесь берём долю от предела оборотов [упрощение].)
function boosted(m: Motor, car: Car): Motor {
  const w = Math.max(...car.wheels.map((b) => Math.abs(b.getAngularVelocity())));
  const r = Math.min(1, w / ((m.wheelMaxAngVelDeg * Math.PI) / 180));
  const k = Math.min(1.5, Math.max(1, r * (r + 1)));
  return { ...m, wheelTorque: m.wheelTorque * k, vehicleTorque: m.vehicleTorque * k };
}
