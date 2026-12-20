// Машинка: кузов, два колеса на пружинах, голова на шарнире. Без отрисовки.
import { Body, Box, Circle, Polygon, RevoluteJoint, Vec2, WheelJoint, World } from 'planck';
import { CAR, DECEL_FACTOR, DEG, IDLE_ANGULAR_DAMPING, Motor } from './config';
import { CARS, type CarSpec } from './cars';

export type PartKind = 'body' | 'wheel' | 'head';
export interface Tag {
  kind: 'car' | 'head' | 'arena' | 'seesaw';
  car?: number;
}
export interface PartState {
  kind: PartKind;
  x: number;
  y: number;
  a: number;
}

// Форма шлема: скруглённый восьмиугольник в габарите w × h (форма [на глаз]).
export function helmetPoints(w = CAR.headW, h = CAR.headH): { x: number; y: number }[] {
  const hw = w / 2, hh = h / 2, c = 0.12;
  return [
    { x: -hw + c, y: -hh }, { x: hw - c, y: -hh }, { x: hw, y: -hh + c }, { x: hw, y: hh - c },
    { x: hw - c, y: hh }, { x: -hw + c, y: hh }, { x: -hw, y: hh - c }, { x: -hw, y: -hh + c },
  ];
}

function setMass(body: Body, mass: number) {
  const md = { mass: 0, center: Vec2(0, 0), I: 0 };
  body.getMassData(md);
  const k = mass / md.mass;
  body.setMassData({ mass, center: md.center, I: md.I * k });
}

export class Car {
  readonly body: Body;
  readonly wheels: Body[]; // [заднее, переднее]
  readonly head: Body;
  grounded = false;

  constructor(world: World, readonly id: number, x: number, y: number, readonly facing: 1 | -1, readonly spec: CarSpec = CARS.zhuk) {
    const f = facing, c = spec;
    const tag = (kind: Tag['kind']): Tag => ({ kind, car: id });
    // Части одной машинки никогда не сталкиваются между собой: при сильном сжатии подвески колесо
    // не задевает свой же шлем (у Блохи большие колёса прямо под гонщиком).
    const group = -(id + 1);

    this.body = world.createBody({ type: 'dynamic', position: Vec2(x, y), angularDamping: CAR.bodyAngularDamping });
    this.body.createFixture({ shape: new Box(c.bodyW / 2, c.bodyH / 2), density: 1, friction: 0.4, userData: tag('car'), filterGroupIndex: group });
    // Туловище гонщика под шлемом — часть кузова (на спрайте это сиденье и гонщик).
    const torsoTop = c.neckY, torsoBot = c.bodyH / 2 - 0.05;
    this.body.createFixture({
      shape: new Box(c.headW * 0.35, (torsoTop - torsoBot) / 2, Vec2(c.headX * f, (torsoTop + torsoBot) / 2), 0),
      density: 1, friction: 0.4, userData: tag('car'), filterGroupIndex: group,
    });
    setMass(this.body, c.bodyMass);

    const mkWheel = (lx: number, mass: number) => {
      const w = world.createBody({ type: 'dynamic', position: Vec2(x + lx, y + c.axleY), angularDamping: 0.05 });
      w.createFixture({ shape: new Circle(c.wheelR), density: 1, friction: CAR.wheelFriction, userData: tag('car'), filterGroupIndex: group });
      setMass(w, mass);
      world.createJoint(new WheelJoint(
        { enableMotor: false, frequencyHz: c.suspHz, dampingRatio: c.suspDamping },
        this.body, w, w.getPosition(), Vec2(0, 1),
      ));
      return w;
    };
    this.wheels = [mkWheel(c.wheelX[0] * f, c.wheelMass[0]), mkWheel(c.wheelX[1] * f, c.wheelMass[1])];

    this.head = world.createBody({ type: 'dynamic', position: Vec2(x + c.headX * f, y + c.headY), gravityScale: CAR.headGravityScale });
    this.head.createFixture({ shape: new Polygon(helmetPoints(c.headW, c.headH).map((p) => Vec2(p.x, p.y))), density: 1, friction: 0.4, userData: tag('head'), filterGroupIndex: group });
    setMass(this.head, CAR.headMass);
    world.createJoint(new RevoluteJoint(
      { enableLimit: true, lowerAngle: -CAR.headLimit, upperAngle: CAR.headLimit },
      this.body, this.head, Vec2(x + c.headX * f, y + c.neckY),
    ));
  }

  // Колесо на земле: касается арены или качелей (слой «земли» в референсе) [предп.: машинки землёй не считаются].
  private wheelOnGround(w: Body): boolean {
    for (let ce = w.getContactList(); ce; ce = ce.next) {
      const c = ce.contact;
      if (!c.isTouching()) continue;
      const other = (c.getFixtureA().getBody() === w ? c.getFixtureB() : c.getFixtureA()).getUserData() as Tag;
      if (other && (other.kind === 'arena' || other.kind === 'seesaw')) return true;
    }
    return false;
  }

  // Один шаг мотора. dir: -1, 0, +1. Логика повторяет разбор, раздел 3.
  drive(dir: number, motor: Motor, dt: number) {
    // Характер машинки: множители силы колёс и вращения кузова.
    const m: Motor = { ...motor, wheelTorque: motor.wheelTorque * this.spec.wheelTorqueK, vehicleTorque: motor.vehicleTorque * this.spec.vehicleTorqueK };
    this.grounded = this.wheels.some((w) => this.wheelOnGround(w));
    const maxW = m.wheelMaxAngVelDeg * DEG;
    const clamp = (w: Body) => w.setAngularVelocity(Math.max(-maxW, Math.min(maxW, w.getAngularVelocity())));
    const wheelTorque = -dir * m.wheelTorque * dt;

    for (const w of this.wheels) {
      if (this.grounded) {
        const d = dir === 0 ? IDLE_ANGULAR_DAMPING : 0;
        w.setAngularDamping(d);
        this.body.setAngularDamping(d);
        w.applyTorque(wheelTorque, true);
        clamp(w);
      }
      if (dir !== 0) {
        const fastest = this.wheels.reduce((a, b) => (Math.abs(a.getAngularVelocity()) >= Math.abs(b.getAngularVelocity()) ? a : b));
        if (!(-dir * fastest.getAngularVelocity() > maxW)) w.applyTorque(wheelTorque, true);
        clamp(w);
      }
    }

    if (dir !== 0) {
      const wDeg = this.body.getAngularVelocity() / DEG; // в референсе угловая скорость в °/с
      const sign = wDeg >= 0 ? 1 : -1; // как Mathf.Sign: у нуля знак +
      if (sign === dir) {
        if (!this.grounded || Math.abs(wDeg) < m.vehicleMaxAngVelDeg) this.body.applyTorque(dir * m.vehicleTorque * dt, true);
      } else if (!this.grounded) {
        this.body.applyTorque(-DECEL_FACTOR * m.vehicleTorque * wDeg * dt, true);
      }
    }
  }

  parts(): PartState[] {
    const s = (kind: PartKind, b: Body): PartState => {
      const p = b.getPosition();
      return { kind, x: p.x, y: p.y, a: b.getAngle() };
    };
    return [s('wheel', this.wheels[0]), s('wheel', this.wheels[1]), s('body', this.body), s('head', this.head)];
  }

  // Наклон кузова, радианы в (-π, π].
  tilt(): number {
    const a = this.body.getAngle();
    return Math.atan2(Math.sin(a), Math.cos(a));
  }
}
