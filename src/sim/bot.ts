// Простой бот (одного уровня, параметры Medium из разбора). Возвращает направление -1/0/+1.
// Упрощённая версия автомата из референса: выравнивание, атака, отступление, уход от воды, выход из застревания.
import { BOT, BOT_LEVELS, BotLevel, BotParams, DEG } from './config';
import type { Match } from './match';
import type { Temper } from './racers';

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

  // power — множитель мотора гонщика лестницы (подстройка силы по ступеням) [подобрано симуляцией].
  constructor(readonly level: BotLevel = 'medium', readonly temper: Temper = 'normal', power = 1) {
    const p = { ...BOT_LEVELS[level] };
    p.motor = { ...p.motor, wheelTorque: p.motor.wheelTorque * power, vehicleTorque: p.motor.vehicleTorque * power };
    // Характер поверх уровня сложности [на глаз].
    if (temper === 'sleepy') Object.assign(p, { reaction: Math.max(p.reaction, 1.2), hesitate: Math.max(p.hesitate, 0.5) });
    if (temper === 'coward') Object.assign(p, { climbFrom: 3, climbChance: 1, retreatChance: 1, nearTiltTolDeg: 30 });
    if (temper === 'ram') Object.assign(p, { retreatChance: 0, nearTiltTolDeg: 60, farTiltTolDeg: Math.max(p.farTiltTolDeg, 35) });
    if (temper === 'king') Object.assign(p, { climbFrom: 0, climbChance: 1 });
    this.p = p;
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
    const tol = !car.grounded ? this.p.airTiltTolDeg : dist < BOT.nearDist ? this.p.nearTiltTolDeg + this.nearJitter : this.p.farTiltTolDeg;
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
    const toOpp = Math.sign(oppPos.x - pos.x) || 1;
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
}
