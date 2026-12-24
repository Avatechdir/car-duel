// Отрисовка и ввод поверх модуля физики. Физика ничего не знает об этом файле.
import * as Phaser from 'phaser';
import type { PartState } from '../sim/car';
import { Match, Mode } from '../sim/match';
import { BotLevel, RULES } from '../sim/config';
import { drawWater } from './art';
import { Effects } from './effects';
import { CarSprite, loadArt, loadBodyColor } from './carSprites';
import { ArenaView } from './gfx/arenaArt';
import { TEAM_PAINT } from './gfx/bake';
import { Stamps } from './gfx/stamps';
import { CARS } from '../sim/cars';
import { density, px, safeInsets, viewSize } from './gfx/hidpi';
import { colorById, TEAM_LOOK, type Look } from './shopCatalog';
import { emitMatchEnd } from './ladder';
import { AFTER_FINAL, loseLine } from '../sim/career';
import { RACERS, racerById, type Racer } from '../sim/racers';
import type { CarId } from '../sim/cars';
import { sound } from './audio';
import { Hud, type Gain, type HudButton, type HudState } from './ui/hud';
import { account, type MatchResult } from './account';

const TEAM_NAME = ['Красный', 'Синий'];

interface Btn { player: number; dir: number; x: number; y: number; w: number; h: number }

// С чем запускается матч: из меню или повтором.
export interface MatchStart { mode: Mode; level?: BotLevel; arena?: string | null; cars?: [CarId, CarId]; looks?: [Look, Look]; racer?: string }

type P = { x: number; y: number };
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class GameScene extends Phaser.Scene {
  private match!: Match;
  private mode: Mode = 'pvp';
  private g!: Phaser.GameObjects.Graphics;
  private hud!: Hud;
  private debugText!: Phaser.GameObjects.Text;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private showDebug = false;
  private touchSeen = false;
  private s = 1; // пикселей на метр
  private ox = 0;
  private oy = 0;
  private shake = { x: 0, y: 0 };
  private buttons: Btn[] = [];
  private pressed = new Set<Btn>();
  private fx = new Effects();
  private gTop!: Phaser.GameObjects.Graphics;
  private carSprites: CarSprite[] = [];
  private gWater!: Phaser.GameObjects.Graphics; // ближняя вода поверх машинок
  private arenaView!: ArenaView;
  private air!: Stamps; // пылинки в воздухе за ареной
  private back!: Stamps; // дым и пыль позади машинок
  private front!: Stamps; // искры, осколки, вспышки
  private contact!: Stamps; // тень под колёсами
  private wet: boolean[] = [];
  private paused = false;

  constructor() {
    super('game');
  }

  private level: BotLevel = 'medium';

  private onlyArena: string | null = null;

  private carIds: [CarId, CarId] = ['zhuk', 'zhuk'];

  private looks: [Look, Look] = [TEAM_LOOK, TEAM_LOOK];
  private racer: Racer | null = null;
  private endSent = false;
  private lostRounds: string[] = []; // отчего проиграны раунды: от этого зависит фраза механика

  init(data: MatchStart) {
    this.mode = data.mode;
    this.carIds = data.cars ?? ['zhuk', 'zhuk'];
    this.looks = data.looks ?? [TEAM_LOOK, TEAM_LOOK];
    this.racer = data.racer ? racerById(data.racer) ?? null : null;
    this.endSent = false;
    this.lostRounds = [];
    this.level = data.level ?? 'medium';
    this.onlyArena = data.arena ?? null;
  }

  // Кузов в купленном цвете грузится перед матчем.
  preload() {
    this.carIds.forEach((id, i) => loadBodyColor(this, id, i, this.looks[i].color));
    loadArt(this);
  }

  create() {
    const r = this.racer;
    if (r) this.carIds = [this.carIds[0], r.car];
    this.match = new Match(this.mode, r ? r.level : this.level, r ? r.arena : this.onlyArena, this.carIds, r ? { temper: r.temper, power: r.power, pro: r.pro, mistakes: r.mistakes } : {});
    this.fx = new Effects();
    this.lastCount = -1;
    this.resultSounded = false;
    this.matchRecorded = false;
    this.taken = null;
    this.result = null;
    this.streakDecided = false;
    sound.setMusic(null); // в бою музыки пока нет
    this.events.once('shutdown', () => {
      sound.silenceEngines();
      sound.waterRising(false);
    });
    this.paused = false;
    if (import.meta.env.DEV) (window as unknown as { match: Match }).match = this.match; // для отладки из консоли
    this.arenaView = new ArenaView(this);
    this.events.once('shutdown', () => this.arenaView.destroy());
    this.air = new Stamps(this, -15);
    this.back = new Stamps(this, 4.5);
    this.contact = new Stamps(this, 7.2);
    this.front = new Stamps(this, 7.9);
    this.wet = [];
    this.fx.paint = this.looks.map((l, i) => parseInt((colorById(i === 1 && r ? null : l.color)?.hex ?? TEAM_PAINT[i]).slice(1), 16));
    this.g = this.add.graphics().setDepth(-10);
    this.gWater = this.add.graphics();
    this.gTop = this.add.graphics().setDepth(8);
    this.carSprites = this.match.carIds.map((id, i) => new CarSprite(this, id, i, i === 0 ? 1 : -1, 5, i === 1 && this.racer ? { color: null, paint: this.racer.livery } : this.looks[i]));
    this.hud = new Hud(() => (this.paused = true));
    this.events.once('shutdown', () => this.hud.destroy());
    this.debugText = this.add.text(8, 8, '', { fontFamily: 'ui-monospace, monospace', fontSize: '13px', color: '#0b0', backgroundColor: '#000a' }).setDepth(40).setVisible(false);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('A,D,LEFT,RIGHT,I,P,ESC,SPACE,ENTER') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-I', () => this.toggleDebug());
    kb.on('keydown-ESC', () => (this.paused ? this.scene.start('menu') : (this.paused = true)));
    kb.on('keydown-P', () => (this.paused = !this.paused));

    this.input.addPointer(4);
    this.input.on('pointerdown', (raw: Phaser.Input.Pointer) => {
      const p = px(raw);
      if (raw.wasTouch) this.touchSeen = true;
      if (import.meta.env.DEV && p.x < 60 && p.y < 60) this.toggleDebug();
    });
    this.touchSeen = this.sys.game.device.input.touch;
  }

  // Звук по состоянию партии: моторы, отсчёт, исход раунда, вода, скрип качелей.
  private lastCount = -1;
  private resultSounded = false;
  // Итог матча записывается один раз (монеты, банк серии, приз лестницы); строки о нём — под счётом.
  private matchRecorded = false;
  private recorded = false; // ответ о монетах получен (result = null — нет связи)
  private taken: number | null = null; // забранный банк серии
  private result: MatchResult | null = null;
  private streakDecided = false; // после победы над ботом выбрано «забрать» или «рискнуть»

  private recordMatch() {
    const m = this.match;
    if (m.phase !== 'matchover' || this.matchRecorded) return;
    this.matchRecorded = true;
    this.recorded = false;
    const racer = this.racer ? RACERS.indexOf(this.racer) : null;
    void account.recordMatch(this.racer ? 'ladder' : this.mode, this.level, m.arena.name, m.score[0], m.score[1], racer).then((r) => {
      this.result = r;
      this.recorded = true;
    });
  }

  // Строки о монетах в итогах матча.
  private gains(): { gains: Gain[]; note: string } {
    const r = this.result, m = this.match, gains: Gain[] = [];
    if (!this.recorded) return { gains, note: 'Считаем монеты…' };
    if (!r) return { gains, note: 'Нет связи: монеты не начислены' };
    if (this.taken !== null) return { gains: [{ label: 'В кошелёк', value: `+${this.taken}` }], note: '' };
    const day = r.bonus ? ', первый матч дня ×2' : '';
    if (r.trophy && this.racer) {
      gains.push({ label: 'Приз этапа', value: `+${r.prize}` });
      gains.push({ label: `Новый цвет «${colorById(r.trophy)?.name}»`, swatch: colorById(r.trophy)?.hex });
      if (r.carRefund) gains.push({ label: 'Машинка этапа уже ваша, вернули её цену', value: `+${r.carRefund}` });
    }
    if (r.burned) gains.push({ label: 'Банк серии сгорел', value: `−${r.burned}`, bad: true });
    if (r.wins > 0 && this.mode === 'bot') {
      gains.push({ label: `Банк серии, побед подряд: ${r.wins}${day}`, value: String(r.bank) });
      return { gains, note: this.streakDecided ? '' : 'Ещё победа удвоит банк, проигрыш его сожжёт' };
    }
    gains.push({ label: this.mode === 'bot' && m.score[0] > m.score[1] ? 'Серия из 4 побед, банк ×8' : `За матч${day}`, value: `+${r.coins - r.prize - r.carRefund}` });
    return { gains, note: '' };
  }

  private updateSound(portrait: boolean) {
    const m = this.match;
    const live = !this.paused && !portrait && (m.phase === 'countdown' || m.phase === 'play' || m.phase === 'slowmo');
    const maxW = (1500 * Math.PI) / 180;
    m.cars.forEach((c, i) => {
      const rev = Math.min(1, Math.max(...c.wheels.map((w) => Math.abs(w.getAngularVelocity()))) / maxW);
      sound.engine(i, rev, Math.abs(m.inputs[i]), live);
    });
    if (m.phase === 'countdown') {
      const n = Math.max(1, Math.ceil(((RULES.countdown - m.phaseTime) / RULES.countdown) * 3));
      if (n !== this.lastCount) sound.countdown(n);
      this.lastCount = n;
      this.resultSounded = false;
    } else if (m.phase === 'play' && this.lastCount !== 0) {
      sound.countdown(0);
      this.lastCount = 0;
    }
    if (m.result && !this.resultSounded) {
      this.resultSounded = true;
      if (m.result.loser === 0) this.lostRounds.push(m.result.reason);
      if (m.result.reason === 'вода') sound.splash();
      sound.roundEnd(m.result.loser === -1);
    }
    if (m.phase !== 'countdown' && m.phase !== 'play') this.lastCount = -1;
    sound.waterRising(live && m.waterRising && m.phase === 'play');
    const saw = m.seesaws[0];
    if (live && saw) sound.creak(Math.abs(saw.body.getAngularVelocity()));
  }

  private toggleDebug() {
    this.showDebug = !this.showDebug;
    this.debugText.setVisible(this.showDebug);
  }

  private layout() {
    const { W, H } = viewSize(this);
    const v = this.match.arena.view;
    const sa = safeInsets();
    // Арена вписывается в безопасную зону (без выреза и полоски «домой»), фон рисуется на весь экран.
    const SW = W - sa.left - sa.right;
    this.s = Math.min(SW / (v.x1 - v.x0), H / (v.y1 - v.y0));
    this.ox = sa.left + SW / 2 - ((v.x0 + v.x1) / 2) * this.s;
    this.oy = H / 2 + ((v.y0 + v.y1) / 2) * this.s;
    this.arenaView.fit(this.match.arena, W, H, this.ox, this.oy, this.s, density);
    const sh = this.fx.shakeOffset();
    this.shake = { x: sh.x * this.s, y: sh.y * this.s };
    this.ox += sh.x * this.s;
    this.oy += sh.y * this.s;

    const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)); // в портрете четыре кнопки должны влезть в ширину
    const pad = 14, y = H - bs - pad - sa.bottom;
    this.buttons = this.mode === 'pvp'
      ? [
          { player: 0, dir: -1, x: pad + sa.left, y, w: bs, h: bs },
          { player: 0, dir: 1, x: pad + sa.left + bs + 10, y, w: bs, h: bs },
          { player: 1, dir: -1, x: W - sa.right - pad - 2 * bs - 10, y, w: bs, h: bs },
          { player: 1, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs },
        ]
      : [
          { player: 0, dir: -1, x: pad + sa.left, y, w: bs, h: bs },
          { player: 0, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs },
        ];
  }

  private tx(p: P): Phaser.Math.Vector2 {
    return new Phaser.Math.Vector2(this.ox + p.x * this.s, this.oy - p.y * this.s);
  }

  private readInputs(): number[] {
    this.pressed.clear();
    for (const raw of this.input.manager.pointers) {
      if (!raw || !raw.isDown) continue;
      const p = px(raw);
      for (const b of this.buttons) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) this.pressed.add(b);
    }
    const dirOf = (left: boolean, right: boolean) => (right ? 1 : 0) - (left ? 1 : 0);
    const k = this.keys;
    const touch = (player: number, dir: number) => [...this.pressed].some((b) => b.player === player && b.dir === dir);
    if (this.mode === 'bot') {
      return [dirOf(k.A.isDown || k.LEFT.isDown || touch(0, -1), k.D.isDown || k.RIGHT.isDown || touch(0, 1)), 0];
    }
    return [
      dirOf(k.A.isDown || touch(0, -1), k.D.isDown || touch(0, 1)),
      dirOf(k.LEFT.isDown || touch(1, -1), k.RIGHT.isDown || touch(1, 1)),
    ];
  }

  update(_t: number, deltaMs: number) {
    const m = this.match;
    // Пробел и Enter на выбранной кнопке нажимают саму кнопку.
    if (m.phase === 'matchover' && document.activeElement?.tagName !== 'BUTTON' && (this.keys.SPACE.isDown || this.keys.ENTER.isDown) && m.phaseTime > 0.8) {
      this.restart();
      return;
    }
    const dt = Math.min(deltaMs / 1000, 0.1);
    const arenaBefore = m.arena;
    const portrait = this.touchSeen && this.scale.height > this.scale.width;
    const inputs = this.readInputs();
    if (!this.paused && !portrait) m.update(dt, inputs);
    if (m.arena !== arenaBefore) this.fx.reset();
    for (const e of m.events) {
      if (e.type === 'impact') {
        m.freeze = Math.max(m.freeze, this.fx.impact(e.x, e.y, e.strength, e.cars));
        sound.impact(e.strength);
      } else if (e.type === 'bump') {
        this.fx.bump(e.car, e.x, e.y, e.strength);
        sound.bump(e.strength);
      } else {
        this.fx.headHit(e.car, e.x, e.y);
        sound.headHit();
      }
    }
    m.events.length = 0;
    this.updateSound(portrait);
    this.recordMatch();
    if (!this.paused && !portrait) {
      this.wheelFx(dt);
      this.fx.update(dt);
    }
    this.layout();
    this.draw();
    this.drawHud();
  }

  // Пыль из-под буксующих колёс и брызги: по состоянию физики, саму физику не трогает.
  private wheelFx(dt: number) {
    const m = this.match, live = m.phase === 'play' || m.phase === 'slowmo';
    m.cars.forEach((c, i) => {
      const v = c.body.getLinearVelocity(), r = CARS[this.match.carIds[i]].wheelR, a = c.body.getAngle();
      c.wheels.forEach((w, j) => {
        const p = w.getPosition(), k = i * 2 + j, roll = -w.getAngularVelocity() * r, along = v.x * Math.cos(a) + v.y * Math.sin(a);
        const x = p.x + Math.sin(a) * r, y = p.y - Math.cos(a) * r, slip = Math.abs(roll - along);
        const wet = p.y < m.waterY;
        if (wet && this.wet[k] === false && live) this.fx.splash(p.x, m.waterY, v.length(), this.arenaView.theme.foam);
        this.wet[k] = wet;
        if (live && c.grounded && !wet && slip > 4) this.fx.skid(x, y, Math.sign(roll - along), slip, dt * m.timeScale);
      });
    });
  }

  private draw() {
    const g = this.g, m = this.match, { W, H } = viewSize(this), s = this.s, view = this.arenaView, th = view.theme;
    const t = this.time.now / 1000, tx = (p: P) => this.tx(p), a = m.alpha;
    this.fx.dust = th.dust;
    this.fx.water = m.waterY;
    g.clear();
    drawWater(g, tx, m.waterY, m.arena.view, t, H, th, false);
    // Утонувшее видно сквозь воду. У арен со стенами порода — это срез перед водой, у островов вода впереди.
    this.gWater.setDepth(m.arena.walls.length ? 6 : 7.4).clear();
    drawWater(this.gWater, tx, m.waterY, m.arena.view, t, H, th, true);
    const saws = m.curr.seesaws.map((cur, i) => {
      const pr = m.prev.seesaws[i] ?? cur;
      return { x: pr.x + (cur.x - pr.x) * a, y: pr.y + (cur.y - pr.y) * a, a: lerpAngle(pr.a, cur.a, a) };
    });
    view.place(this.shake.x, this.shake.y, density, saws, tx);
    this.air.begin();
    for (let i = 0; i < 28; i++) {
      const q = (i * 0.618) % 1, z = 0.4 + ((i * 0.37) % 1), d = (3 + 7 * z) * (H / 700);
      this.air.put('soft', (q * W * 1.1 + t * 9 * z) % (W * 1.1) - W * 0.05, H * ((i * 0.271) % 1) + Math.sin(t * 0.5 * z + i) * 14, d, d, 0, th.mote, 0.08 * z * (0.6 + 0.4 * Math.sin(t * 0.9 + i * 1.7)), true);
    }
    this.air.end();

    const cars = m.curr.cars.map((parts, ci) => {
      const prev = m.prev.cars[ci] ?? parts;
      return parts.map((cur, pi) => lerpPart(prev[pi] ?? cur, cur, a));
    });
    this.back.begin();
    this.fx.drawBack(this.back, tx, s);
    this.back.end();
    // Мягкая тень под каждым колесом на ближайшей поверхности; с высотой бледнеет, в полёте её нет.
    const FADE = 0.4;
    const ground = [...m.arena.chains, ...saws.map((st, i) => m.arena.seesaws[i].shape.map((p) => ({ x: st.x + p.x * Math.cos(st.a) - p.y * Math.sin(st.a), y: st.y + p.x * Math.sin(st.a) + p.y * Math.cos(st.a) })))];
    this.contact.begin();
    cars.forEach((parts, ci) => {
      const r = CARS[m.carIds[ci]].wheelR;
      for (const w of parts.slice(0, 2)) {
        const hit = nearest(ground, w), k = 1 - (hit.d - r) / FADE;
        if (k <= 0) continue;
        const c = tx(hit), f = Math.min(1, k);
        this.contact.put('soft', c.x, c.y, r * (2.3 + 0.9 * (1 - f)) * s, 0.34 * s, -hit.a, 0x0a0a10, 0.6 * f * f);
      }
    });
    this.contact.end();
    // Машинки — спрайты поверх арены; эффекты и затемнение — на верхнем слое gTop.
    cars.forEach((parts, ci) => this.carSprites[ci]?.update(parts, tx, s, this.fx.squashScale(ci), density));
    const top = this.gTop;
    top.clear();
    this.front.begin();
    this.fx.drawFront(top, this.front, tx, s);
    this.front.end();
    for (const c of this.fx.crosses) {
      const head = cars[c.car].find((p) => p.kind === 'head');
      if (head) this.fx.drawCross(top, tx, s, head, c.age);
    }
    this.fx.drawFlash(top, W, H);

    // Затемнение между раундами.
    if (m.phase === 'fade') top.fillStyle(0x000000, Math.min(1, m.phaseTime / RULES.fade)).fillRect(0, 0, W, H);
    if (m.phase === 'matchover') top.fillStyle(0x000000, 0.6).fillRect(0, 0, W, H);
  }

  private restart() {
    this.scene.restart({ mode: this.mode, level: this.level, arena: this.onlyArena, cars: this.carIds, looks: this.looks, racer: this.racer?.id } satisfies MatchStart);
  }

  private drawHud() {
    const m = this.match, { W, H } = viewSize(this);
    const portrait = this.touchSeen && H > W, bot = this.mode === 'bot', over = m.phase === 'matchover';
    const waterIn = Math.ceil(Math.max(0, RULES.waterDelay - m.roundTime));
    if (over && !this.endSent) {
      this.endSent = true;
      emitMatchEnd({
        mode: this.racer ? 'ladder' : this.mode, racerId: this.racer?.id, racerIndex: this.racer ? RACERS.indexOf(this.racer) : undefined,
        level: bot ? this.match.level : undefined, won: m.score[0] > m.score[1], score: [m.score[0], m.score[1]],
        arena: this.onlyArena, cars: [this.carIds[0], this.carIds[1]],
      });
    }
    let call: HudState['call'] = null;
    if ((m.phase === 'slowmo' || m.phase === 'fade') && m.result) {
      const lost = m.result.loser;
      call = lost === -1 ? { team: -1, title: 'Ничья', note: 'шлем о шлем' } : { team: 1 - lost, title: `${TEAM_NAME[1 - lost]} берёт очко`, note: resultReason(m.result.reason) };
    }
    this.hud.set({
      score: [m.score[0], m.score[1]], goal: RULES.scoreToWin,
      names: bot ? [account.state.username ?? 'Вы', this.racer?.name ?? 'Бот'] : [TEAM_NAME[0], TEAM_NAME[1]],
      flags: [null, this.racer?.flag ?? null],
      water: waterIn > 0 ? waterIn : null,
      under: m.phase === 'countdown' ? m.arena.name : '',
      count: m.phase === 'countdown' ? String(Math.max(1, Math.ceil(((RULES.countdown - m.phaseTime) / RULES.countdown) * 3))) : m.phase === 'play' && m.phaseTime < 0.5 ? 'Поехали!' : '',
      call, cover: this.cover(portrait),
      pads: this.touchSeen ? this.buttons.map((b) => ({ ...b, on: this.pressed.has(b) })) : [],
    });

    if (this.showDebug) {
      const lines = [`FPS ${this.game.loop.actualFps.toFixed(0)}  фаза ${m.phase}  время ${m.roundTime.toFixed(1)} с  масштаб ${m.timeScale}`];
      m.cars.forEach((c, i) => {
        const v = c.body.getLinearVelocity();
        const ww = c.wheels.map((w) => ((w.getAngularVelocity() * 180) / Math.PI).toFixed(0)).join('/');
        lines.push(`${TEAM_NAME[i].padEnd(7)} кнопка ${String(m.inputs[i]).padStart(2)}  ${c.grounded ? 'на земле' : 'в воздухе'}  ` +
          `скорость ${v.length().toFixed(1)} м/с  наклон ${((c.tilt() * 180) / Math.PI).toFixed(0)}°  ` +
          `кузов ${((c.body.getAngularVelocity() * 180) / Math.PI).toFixed(0)}°/с  колёса ${ww}°/с`);
      });
      this.debugText.setText(lines.join('\n')).setPosition(8, 80);
    }
  }

  // Что закрывает поле: просьба повернуть телефон, пауза или итоги.
  private cover(portrait: boolean): HudState['cover'] {
    const m = this.match, menu = () => this.scene.start('menu'), back = this.racer ? 'Карта' : 'В меню';
    if (portrait) return { kind: 'turn', title: 'Поверните телефон', gains: [], note: '', buttons: [] };
    if (this.paused) {
      return { kind: 'pause', title: 'Пауза', gains: [], note: '', buttons: [
        { label: back, action: menu }, { label: 'Продолжить', action: () => (this.paused = false), primary: true }] };
    }
    if (m.phase !== 'matchover') return null;
    const w = m.score[0] > m.score[1] ? 0 : 1, r = this.result;
    const title = this.mode === 'bot' ? (w === 0 ? 'Победа' : 'Поражение') : `${TEAM_NAME[w]} победил`;
    let buttons: HudButton[] = [];
    if (m.phaseTime > 0.6 && r && r.wins > 0 && this.mode === 'bot' && !this.streakDecided) {
      // Победа над ботом: забрать банк или рискнуть им в следующем матче. «В меню» тоже забирает банк.
      const take = () => {
        this.streakDecided = true;
        void account.streakTake().then((got) => (this.taken = got));
      };
      buttons = [{ label: back, action: () => { take(); menu(); } },
        { label: 'Рискнуть ×2', action: () => { this.streakDecided = true; void account.streakRisk().then(() => this.restart()); } },
        { label: `Забрать ${r.bank}`, action: take, primary: true }];
    } else if (m.phaseTime > 0.6) {
      const again = () => this.restart();
      buttons = r?.trophy ? [{ label: 'Ещё раз', action: again }, { label: 'Дальше по карте', action: menu, primary: true }]
        : [{ label: back, action: menu }, { label: 'Ещё раз', action: again, primary: true }];
    }
    // Механик говорит после первой победы на этапе и после любого поражения.
    const i = this.racer ? RACERS.indexOf(this.racer) : -1;
    const say = i < 0 ? undefined : w === 1 ? loseLine(i, this.lostRounds) : !r?.trophy ? undefined : i === RACERS.length - 1 ? `${RACERS[i].win} ${AFTER_FINAL}` : RACERS[i].win;
    return { kind: 'over', title, ...this.gains(), buttons, say, car: (r?.car as CarId | null) ?? undefined };
  }
}

// Ближайшая к точке грань: место на ней, расстояние и наклон.
function nearest(loops: P[][], p: P): P & { d: number; a: number } {
  let best = { x: 0, y: 0, d: Infinity, a: 0 };
  for (const c of loops) for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length], ex = b.x - a.x, ey = b.y - a.y;
    const k = Math.max(0, Math.min(1, ((p.x - a.x) * ex + (p.y - a.y) * ey) / (ex * ex + ey * ey || 1))), x = a.x + ex * k, y = a.y + ey * k, d = Math.hypot(p.x - x, p.y - y);
    if (d < best.d) best = { x, y, d, a: Math.atan2(ey, ex) };
  }
  return best;
}

function lerpPart(a: PartState, b: PartState, t: number): PartState {
  return { kind: b.kind, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: lerpAngle(a.a, b.a, t) };
}

function resultReason(r: string): string {
  return r === 'вода' ? 'шлем в воде' : r === 'за экраном' ? 'вылет за экран' : 'удар шлемом';
}

// Отступы безопасной зоны iPhone (вырез, полоска «домой») из CSS env(), через скрытый #safe в index.html.
