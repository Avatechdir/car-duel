// Простой бот (одного уровня, параметры Medium из разбора). Возвращает направление -1/0/+1.
// Упрощённая версия автомата из референса: выравнивание, атака, отступление, уход от воды, выход из застревания.
import { BOT, DEG } from './config';
import type { Match } from './match';

type State = 'attack' | 'retreat' | 'unstick' | 'safe';

export class Bot {
  private state: State = 'attack';
  private timer = 0;
  private stuckTime = 0;
  private coinFlipped = false;

  reset() {
    this.state = 'attack';
    this.timer = 0;
    this.stuckTime = 0;
    this.coinFlipped = false;
  }

  decide(m: Match, me: number, dt: number): number {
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
    const tol = !car.grounded ? BOT.airTiltTolDeg : dist < BOT.nearDist ? BOT.nearTiltTolDeg : BOT.farTiltTolDeg;
    if (Math.abs(tilt) > tol) return tilt > 0 ? -1 : 1;
    if (!car.grounded) return 0;

    // 3. Вода поднимается: уходим на ближайшее безопасное место и стоим там.
    if (m.waterRising && this.state !== 'unstick') {
      const target = m.arena.safePoints.reduce((a, b) => (Math.abs(a.x - pos.x) < Math.abs(b.x - pos.x) ? a : b));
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
    const pitAt = (x: number) => m.arena.pits.some((p) => x > p.x0 && x < p.x1);
    if (Math.abs(vx) > 0.5 && pitAt(pos.x + Math.sign(vx) * (BOT.pitLookahead + Math.abs(vx) * 0.4))) return -Math.sign(vx);
    if (pitAt(pos.x + dir * BOT.pitLookahead)) return 0;
    return dir;
  }
}
