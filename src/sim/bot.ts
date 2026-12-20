// Простой бот (одного уровня, параметры Medium из разбора). Возвращает направление -1/0/+1.
// Упрощённая версия автомата из референса: выравнивание, атака, отступление, уход от воды, выход из застревания.
import { BOT, BOT_LEVELS, BotLevel, BotParams, DEG } from './config';
import type { Match } from './match';

type State = 'attack' | 'retreat' | 'unstick' | 'safe';

export class Bot {
  readonly p: BotParams;
  private last = 0;
  private sinceDecision = 0;
  private climbs = true;
  private state: State = 'attack';
  private timer = 0;
  private stuckTime = 0;
  private coinFlipped = false;

  constructor(readonly level: BotLevel = 'medium') {
    this.p = BOT_LEVELS[level];
  }

  reset() {
    this.climbs = Math.random() < this.p.climbChance;
    this.sinceDecision = Infinity;
    this.state = 'attack';
    this.timer = 0;
    this.stuckTime = 0;
    this.coinFlipped = false;
  }

  // Время реакции: решение меняется не чаще раза в p.reaction секунд.
  decide(m: Match, me: number, dt: number): number {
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
    const tol = !car.grounded ? this.p.airTiltTolDeg : dist < BOT.nearDist ? this.p.nearTiltTolDeg : this.p.farTiltTolDeg;
    if (Math.abs(tilt) > tol) {
      const fix = tilt > 0 ? -1 : 1;
      // На земле выравнивание — это ещё и газ: у края ямы лучше не выравниваться, чем съехать в неё.
      return car.grounded && pitAt(pos.x + fix * BOT.pitLookahead) ? 0 : fix;
    }
    if (!car.grounded) return 0;

    // 3. Высота: перед водой (Сложный — заранее) уходим на ближайшее безопасное место, если оно выше нас, и стоим там.
    const climbNow = m.waterRising || m.roundTime > this.p.climbFrom;
    const target = m.arena.safePoints.reduce((a, b) => (Math.abs(a.x - pos.x) < Math.abs(b.x - pos.x) ? a : b));
    if (this.climbs && climbNow && this.state !== 'unstick' && (target.y > pos.y - 1 || m.waterRising)) {
      const dx = target.x - pos.x;
      if (Math.abs(dx) > 1.5 && Math.abs(oppPos.x - pos.x) > 4) return Math.sign(dx);
    }

    // 4. Отступление: соперник рядом, наклонён сильнее и едет на нас. Монетка один раз за эпизод [разбор].
    const oppComing = Math.sign(opp.body.getLinearVelocity().x) === Math.sign(pos.x - oppPos.x);
    const shouldRetreat = Math.abs(tilt) < 20 && Math.abs(oppTilt) > Math.abs(tilt) && oppComing && dist < BOT.retreatDist
      && Math.max(Math.abs(tilt), Math.abs(oppTilt)) >= BOT.retreatTiltDeg;
    if (shouldRetreat && this.state === 'attack' && !this.coinFlipped) {
      this.coinFlipped = true;
      if (Math.random() < 0.5) {
        this.state = 'retreat';
        this.timer = BOT.unstickTime;
      }
    }
    if (!shouldRetreat) this.coinFlipped = false;

    if (this.timer === 0) this.state = 'attack';
    const toOpp = Math.sign(oppPos.x - pos.x) || 1;
    const dir = this.state === 'retreat' || this.state === 'unstick' ? -toOpp : toOpp;
    // 5. Перед ямой тормозим: не едем, если край ямы ближе радиуса поиска [разбор: радиус поиска ям].
    const vx = car.body.getLinearVelocity().x;
    if (Math.abs(vx) > 0.5 && pitAt(pos.x + Math.sign(vx) * (BOT.pitLookahead + Math.abs(vx) * 0.4))) return -Math.sign(vx);
    if (pitAt(pos.x + dir * BOT.pitLookahead)) return 0;
    return dir;
  }
}
