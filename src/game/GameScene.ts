// Отрисовка и ввод поверх модуля физики. Физика ничего не знает об этом файле.
import * as Phaser from 'phaser';
import type { PartState } from '../sim/car';
import { Match, Mode } from '../sim/match';
import { BotLevel, RULES } from '../sim/config';
import { drawArena, drawBackground, drawSeesaw, drawDrum, drawWater, TEAM } from './art';
import { Effects } from './effects';
import { CarSprite, loadBodyColor } from './carSprites';
import { colorById, TEAM_LOOK, type Look } from './shopCatalog';
import { emitMatchEnd } from './ladder';
import { RACERS, racerById, type Racer } from '../sim/racers';
import type { CarId } from '../sim/cars';
import { engineLabel, sound, soundLabel } from './audio';
import { account, coinsText, type MatchResult } from './account';

const TEAM_NAME = ['Красный', 'Синий'];

interface UiBtn { x: number; y: number; w: number; h: number; label: string; action: () => void; primary?: boolean }
interface Btn { player: number; dir: number; x: number; y: number; w: number; h: number; label: string }

type P = { x: number; y: number };
const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class GameScene extends Phaser.Scene {
  private match!: Match;
  private mode: Mode = 'pvp';
  private g!: Phaser.GameObjects.Graphics;
  private ui!: Phaser.GameObjects.Graphics;
  private scoreText!: Phaser.GameObjects.Text;
  private centerText!: Phaser.GameObjects.Text;
  private infoText!: Phaser.GameObjects.Text;
  private debugText!: Phaser.GameObjects.Text;
  private btnTexts: Phaser.GameObjects.Text[] = [];
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private showDebug = false;
  private touchSeen = false;
  private s = 1; // пикселей на метр
  private ox = 0;
  private oy = 0;
  private buttons: Btn[] = [];
  private pressed = new Set<Btn>();
  private fx = new Effects();
  private gTop!: Phaser.GameObjects.Graphics;
  private carSprites: CarSprite[] = [];
  private safe = { top: 0, right: 0, bottom: 0, left: 0 };
  private paused = false;
  private uiButtons: UiBtn[] = [];
  private uiTexts: Phaser.GameObjects.Text[] = [];

  constructor() {
    super('game');
  }

  private level: BotLevel = 'medium';

  private onlyArena: string | null = null;

  private carIds: [CarId, CarId] = ['zhuk', 'zhuk'];

  private looks: [Look, Look] = [TEAM_LOOK, TEAM_LOOK];
  private racer: Racer | null = null;
  private endSent = false;

  init(data: { mode: Mode; level?: BotLevel; arena?: string | null; cars?: [CarId, CarId]; looks?: [Look, Look]; racer?: string }) {
    this.mode = data.mode;
    this.carIds = data.cars ?? ['zhuk', 'zhuk'];
    this.looks = data.looks ?? [TEAM_LOOK, TEAM_LOOK];
    this.racer = data.racer ? racerById(data.racer) ?? null : null;
    this.endSent = false;
    this.level = data.level ?? 'medium';
    this.onlyArena = data.arena ?? null;
  }

  // Кузов в купленном цвете грузится перед матчем.
  preload() {
    this.carIds.forEach((id, i) => loadBodyColor(this, id, i, this.looks[i].color));
  }

  create() {
    const r = this.racer;
    if (r) this.carIds = [this.carIds[0], r.car];
    this.match = new Match(this.mode, r ? r.level : this.level, r ? r.arena : this.onlyArena, this.carIds, r ? { temper: r.temper, power: r.power, pro: r.pro, mistakes: r.mistakes } : {});
    this.fx = new Effects();
    this.lastCount = -1;
    this.resultSounded = false;
    this.matchRecorded = false;
    this.rewardLine = '';
    this.result = null;
    this.streakDecided = false;
    sound.setMusic(null); // в бою музыки пока нет
    this.events.once('shutdown', () => {
      sound.silenceEngines();
      sound.waterRising(false);
    });
    // Сцена переиспользуется Phaser'ом: тексты прошлого запуска уже уничтожены, начинаем с пустых списков.
    this.btnTexts = [];
    this.uiTexts = [];
    this.paused = false;
    if (import.meta.env.DEV) (window as unknown as { match: Match }).match = this.match; // для отладки из консоли
    this.g = this.add.graphics();
    this.gTop = this.add.graphics().setDepth(8);
    this.carSprites = this.match.carIds.map((id, i) => new CarSprite(this, id, i, i === 0 ? 1 : -1, 5, i === 1 && this.racer ? { color: null, paint: this.racer.livery } : this.looks[i]));
    this.ui = this.add.graphics().setDepth(10);
    const font = { fontFamily: 'system-ui, sans-serif', color: '#ffffff' };
    this.scoreText = this.add.text(0, 0, '', { ...font, fontSize: '34px', fontStyle: 'bold', stroke: '#000', strokeThickness: 5 }).setOrigin(0.5, 0).setDepth(20);
    this.centerText = this.add.text(0, 0, '', { ...font, fontSize: '48px', fontStyle: 'bold', stroke: '#000', strokeThickness: 6, align: 'center' }).setOrigin(0.5).setDepth(30);
    this.rewardText = this.add.text(0, 0, '', { ...font, fontSize: '20px', color: '#ffd45a', stroke: '#000', strokeThickness: 4, align: 'center' }).setOrigin(0.5, 1).setDepth(30);
    this.infoText = this.add.text(0, 0, '', { ...font, fontSize: '16px', stroke: '#000', strokeThickness: 3 }).setOrigin(0.5, 0).setDepth(20);
    this.debugText = this.add.text(8, 8, '', { fontFamily: 'ui-monospace, monospace', fontSize: '13px', color: '#0b0', backgroundColor: '#000a' }).setDepth(40).setVisible(false);

    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('A,D,LEFT,RIGHT,I,P,ESC,SPACE,ENTER') as Record<string, Phaser.Input.Keyboard.Key>;
    kb.on('keydown-I', () => this.toggleDebug());
    kb.on('keydown-ESC', () => (this.paused ? this.scene.start('menu') : (this.paused = true)));
    kb.on('keydown-P', () => (this.paused = !this.paused));

    this.input.addPointer(4);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (p.wasTouch) this.touchSeen = true;
      if (import.meta.env.DEV && p.x < 60 && p.y < 60) this.toggleDebug();
      const hit = this.uiButtons.find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if (hit) {
        sound.unlock();
        hit.action();
        sound.click();
      }
    });
    this.touchSeen = this.sys.game.device.input.touch;
  }

  // Звук по состоянию партии: моторы, отсчёт, исход раунда, вода, скрип качелей.
  private lastCount = -1;
  private resultSounded = false;
  // Итог матча записывается один раз (монеты, банк серии, приз лестницы); строки о нём — под счётом.
  private matchRecorded = false;
  private rewardLine = '';
  private result: MatchResult | null = null;
  private streakDecided = false; // после победы над ботом выбрано «забрать» или «рискнуть»
  private rewardText!: Phaser.GameObjects.Text;

  private recordMatch() {
    const m = this.match;
    if (m.phase !== 'matchover' || this.matchRecorded) return;
    this.matchRecorded = true;
    this.rewardLine = '…';
    const racer = this.racer ? RACERS.indexOf(this.racer) : null;
    void account.recordMatch(this.racer ? 'ladder' : this.mode, this.level, m.arena.name, m.score[0], m.score[1], racer).then((r) => {
      this.result = r;
      this.rewardLine = r ? this.describe(r) : 'Нет связи: монеты не начислены';
    });
  }

  private describe(r: MatchResult): string {
    const lines: string[] = [];
    const day = r.bonus ? ' (первый матч дня ×2)' : '';
    const won = this.match.score[0] > this.match.score[1];
    if (r.trophy && this.racer) lines.push(`Приз за гонщика «${this.racer.name}»: +${coinsText(r.prize)} и цвет «${colorById(r.trophy)?.name}»`);
    if (r.burned) lines.push(`Банк серии сгорел: −${coinsText(r.burned)}`);
    if (r.wins > 0 && this.mode === 'bot') {
      lines.push(`Банк серии: ${coinsText(r.bank)} · побед подряд: ${r.wins}${day}`);
      lines.push('Ещё победа удвоит банк, проигрыш его сожжёт');
    } else if (this.mode === 'bot' && won) {
      lines.push(`Серия из 4 побед, банк ×8: +${coinsText(r.coins - r.prize)}`);
    } else lines.push(`+${coinsText(r.coins - r.prize)}${day}`);
    return lines.join('\n');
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
    const W = this.scale.width, H = this.scale.height;
    const v = this.match.arena.view;
    const sa = safeInsets();
    this.safe = sa;
    // Арена вписывается в безопасную зону (без выреза и полоски «домой»), фон рисуется на весь экран.
    const SW = W - sa.left - sa.right;
    this.s = Math.min(SW / (v.x1 - v.x0), H / (v.y1 - v.y0));
    this.ox = sa.left + SW / 2 - ((v.x0 + v.x1) / 2) * this.s;
    this.oy = H / 2 + ((v.y0 + v.y1) / 2) * this.s;
    const sh = this.fx.shakeOffset();
    this.ox += sh.x * this.s;
    this.oy += sh.y * this.s;

    const bs = Math.round(Math.min(110, Math.max(70, H * 0.17), (W - 28 - 40) / 4)); // в портрете четыре кнопки должны влезть в ширину
    const pad = 14, y = H - bs - pad - sa.bottom;
    this.buttons = this.mode === 'pvp'
      ? [
          { player: 0, dir: -1, x: pad + sa.left, y, w: bs, h: bs, label: '‹' },
          { player: 0, dir: 1, x: pad + sa.left + bs + 10, y, w: bs, h: bs, label: '›' },
          { player: 1, dir: -1, x: W - sa.right - pad - 2 * bs - 10, y, w: bs, h: bs, label: '‹' },
          { player: 1, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs, label: '›' },
        ]
      : [
          { player: 0, dir: -1, x: pad + sa.left, y, w: bs, h: bs, label: '‹' },
          { player: 0, dir: 1, x: W - sa.right - pad - bs, y, w: bs, h: bs, label: '›' },
        ];
  }

  private tx(p: P): Phaser.Math.Vector2 {
    return new Phaser.Math.Vector2(this.ox + p.x * this.s, this.oy - p.y * this.s);
  }

  private readInputs(): number[] {
    this.pressed.clear();
    for (const p of this.input.manager.pointers) {
      if (!p || !p.isDown) continue;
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
    if (m.phase === 'matchover' && (this.keys.SPACE.isDown || this.keys.ENTER.isDown) && m.phaseTime > 0.8) {
      this.scene.restart({ mode: this.mode, level: this.level, arena: this.onlyArena, cars: this.carIds, looks: this.looks, racer: this.racer?.id });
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
    if (!this.paused && !portrait) this.fx.update(dt);
    this.layout();
    this.draw();
    this.drawHud();
  }

  private draw() {
    const g = this.g, m = this.match, W = this.scale.width, H = this.scale.height, s = this.s;
    const t = this.time.now / 1000, tx = (p: P) => this.tx(p), a = m.alpha;
    g.clear();
    drawBackground(g, W, H, t);
    drawWater(g, tx, m.waterY, m.arena.view, t, W, H);
    // Барабан утоплен в дно: рисуем его до арены, чтобы нижняя часть пряталась под камнем.
    const seesaw = (drum: boolean) => m.curr.seesaws.forEach((cur, i) => {
      if ((m.arena.seesaws[i].kind === 'drum') !== drum) return;
      const pr = m.prev.seesaws[i] ?? cur;
      const st = { x: pr.x + (cur.x - pr.x) * a, y: pr.y + (cur.y - pr.y) * a, a: lerpAngle(pr.a, cur.a, a) };
      if (drum) drawDrum(g, tx, st, m.arena.seesaws[i].shape, s);
      else drawSeesaw(g, tx, st, m.arena.seesaws[i].shape, s);
    });
    seesaw(true);
    drawArena(g, tx, m.arena, s);
    seesaw(false);

    const cars = m.curr.cars.map((parts, ci) => {
      const prev = m.prev.cars[ci] ?? parts;
      return parts.map((cur, pi) => lerpPart(prev[pi] ?? cur, cur, a));
    });
    this.fx.drawBack(g, tx, s);
    // Машинки — спрайты поверх арены; эффекты и затемнение — на верхнем слое gTop.
    cars.forEach((parts, ci) => this.carSprites[ci]?.update(parts, tx, s, this.fx.squashScale(ci)));
    const top = this.gTop;
    top.clear();
    this.fx.drawFront(top, tx, s);
    for (const c of this.fx.crosses) {
      const head = cars[c.car].find((p) => p.kind === 'head');
      if (head) this.fx.drawCross(top, tx, s, head, c.age);
    }
    this.fx.drawFlash(top, W, H);

    // Затемнение между раундами.
    if (m.phase === 'fade') top.fillStyle(0x000000, Math.min(1, m.phaseTime / RULES.fade)).fillRect(0, 0, W, H);
    if (m.phase === 'matchover') top.fillStyle(0x000000, 0.6).fillRect(0, 0, W, H);
  }

  private drawHud() {
    const m = this.match, W = this.scale.width, H = this.scale.height, ui = this.ui;
    ui.clear();
    this.scoreText.setPosition(W / 2, 8).setText(`${m.score[0]} : ${m.score[1]}`);
    const waterIn = Math.max(0, RULES.waterDelay - m.roundTime);
    this.infoText.setPosition(W / 2, 50).setText(`${this.racer ? `против: ${this.racer.name} · ` : ''}${m.arena.name} · ${waterIn > 0 ? `вода через ${Math.ceil(waterIn)} с` : 'вода поднимается'}`);
    ui.fillStyle(TEAM.main[0]).fillCircle(W / 2 - 60, 28, 10);
    ui.fillStyle(TEAM.main[1]).fillCircle(W / 2 + 60, 28, 10);

    let msg = '';
    if (m.phase === 'countdown') {
      const left = RULES.countdown - m.phaseTime;
      msg = String(Math.max(1, Math.ceil((left / RULES.countdown) * 3)));
    } else if (m.phase === 'play' && m.phaseTime < 0.5) msg = 'Поехали!';
    else if ((m.phase === 'slowmo' || m.phase === 'fade') && m.result) {
      msg = m.result.loser === -1 ? 'Ничья: шлем о шлем' : `${TEAM_NAME[1 - m.result.loser]} берёт очко\n${resultReason(m.result.reason)}`;
    } else if (m.phase === 'matchover') {
      const w = m.score[0] > m.score[1] ? 0 : 1;
      const foe = this.racer ? this.racer.name : 'бот';
      const who = this.mode === 'bot' ? (w === 0 ? (this.racer ? `Победа над: ${foe}!` : 'Вы победили!') : `Победил ${foe}`) : `${TEAM_NAME[w]} победил!`;
      if (!this.endSent) {
        this.endSent = true;
        emitMatchEnd({
          mode: this.racer ? 'ladder' : this.mode, racerId: this.racer?.id, racerIndex: this.racer ? RACERS.indexOf(this.racer) : undefined,
          level: this.mode === 'bot' ? this.match.level : undefined, won: w === 0, score: [m.score[0], m.score[1]],
          arena: this.onlyArena, cars: [this.carIds[0], this.carIds[1]],
        });
      }
      msg = `${who}\n${m.score[0]} : ${m.score[1]}`;
    }
    const portrait = this.touchSeen && H > W;
    if (this.paused) msg = 'Пауза';
    if (portrait) msg = 'Поверните телефон\nгоризонтально';
    const big = Math.round(Math.max(28, Math.min(48, H * 0.09)));
    this.centerText.setPosition(W / 2, m.phase === 'matchover' || this.paused ? H * 0.3 : H / 2).setText(msg).setFontSize(portrait ? 30 : big);
    // Монеты, банк серии и приз — мелкими строками над кнопками.
    this.rewardText.setPosition(W / 2, H * 0.55 - 10).setFontSize(Math.round(Math.max(14, Math.min(20, H * 0.034))))
      .setText(m.phase === 'matchover' && !this.paused && !portrait ? this.rewardLine : '');

    // Кнопки интерфейса: пауза в углу, на паузе и после партии «Ещё раз» / «Продолжить» и «Меню».
    const restart = () => this.scene.restart({ mode: this.mode, level: this.level, arena: this.onlyArena, cars: this.carIds, looks: this.looks, racer: this.racer?.id });
    const menu = () => this.scene.start('menu');
    const bw = Math.min(240, W * 0.4), bh = Math.max(48, Math.min(64, H * 0.12));
    this.uiButtons = [];
    const r = this.result;
    if (m.phase === 'matchover' && m.phaseTime > 0.6 && r && r.wins > 0 && this.mode === 'bot' && !this.streakDecided) {
      // Победа над ботом: забрать банк или рискнуть им в следующем матче. «Меню» тоже забирает банк.
      const take = () => {
        this.streakDecided = true;
        void account.streakTake().then((got) => (this.rewardLine = `+${coinsText(got)} в кошелёк`));
      };
      this.uiButtons.push({ x: W / 2 - bw - 8, y: H * 0.55, w: bw, h: bh, label: `Забрать ${r.bank}`, action: take, primary: true });
      this.uiButtons.push({ x: W / 2 + 8, y: H * 0.55, w: bw, h: bh, label: 'Рискнуть ×2', action: () => {
        this.streakDecided = true;
        void account.streakRisk().then(restart);
      } });
      this.uiButtons.push({ x: W / 2 - bw / 2, y: H * 0.55 + bh + 10, w: bw, h: bh, label: 'Меню', action: () => { take(); menu(); } });
    } else if (m.phase === 'matchover' && m.phaseTime > 0.6) {
      this.uiButtons.push({ x: W / 2 - bw - 8, y: H * 0.55, w: bw, h: bh, label: 'Ещё раз', action: restart, primary: true });
      this.uiButtons.push({ x: W / 2 + 8, y: H * 0.55, w: bw, h: bh, label: 'Меню', action: menu });
    } else if (this.paused) {
      // Три ряда кнопок; блок поднимаем, чтобы нижний ряд не заходил в полосу жеста «домой» (safe-area).
      const rows = 3 * bh + 14 + 10;
      const top = Math.min(H * 0.55, H - this.safe.bottom - 12 - rows);
      this.uiButtons.push({ x: W / 2 - bw - 8, y: top, w: bw, h: bh, label: 'Продолжить', action: () => (this.paused = false), primary: true });
      this.uiButtons.push({ x: W / 2 + 8, y: top, w: bw, h: bh, label: 'Меню', action: menu });
      // Звук: − / вкл-выкл / +
      const sy = top + bh + 14, sw = Math.min(200, W * 0.3), small = bh;
      this.uiButtons.push({ x: W / 2 - sw / 2 - small - 8, y: sy, w: small, h: bh, label: '−', action: () => sound.setVolume(sound.volume - 0.1) });
      this.uiButtons.push({ x: W / 2 - sw / 2, y: sy, w: sw, h: bh, label: soundLabel(), action: () => sound.toggleMute() });
      this.uiButtons.push({ x: W / 2 + sw / 2 + 8, y: sy, w: small, h: bh, label: '+', action: () => sound.setVolume(sound.volume + 0.1) });
      this.uiButtons.push({ x: W / 2 - sw / 2, y: sy + bh + 10, w: sw, h: bh, label: engineLabel(), action: () => sound.toggleEngine() });
    } else if (!portrait) {
      this.uiButtons.push({ x: W - 56 - this.safe.right, y: 8 + this.safe.top, w: 48, h: 48, label: 'II', action: () => (this.paused = true) });
    }
    if (this.paused || portrait) ui.fillStyle(0x000000, 0.55).fillRect(0, 0, W, H);
    this.uiTexts.forEach((t) => t.setVisible(false));
    this.uiButtons.forEach((b, i) => {
      ui.fillStyle(b.primary ? 0x3e8ef7 : 0x000000, b.primary ? 0.95 : 0.45).fillRoundedRect(b.x, b.y, b.w, b.h, 12);
      let t = this.uiTexts[i];
      if (!t) t = this.uiTexts[i] = this.add.text(0, 0, '', { fontFamily: 'system-ui, sans-serif', fontStyle: 'bold', color: '#fff' }).setOrigin(0.5).setDepth(35);
      t.setVisible(true).setText(b.label).setFontSize(b.w < 60 ? 22 : 24).setPosition(b.x + b.w / 2, b.y + b.h / 2);
    });

    // Сенсорные кнопки.
    this.btnTexts.forEach((t) => t.setVisible(false));
    if (this.touchSeen && !portrait && !this.paused && m.phase !== 'matchover') {
      this.buttons.forEach((b, i) => {
        const on = this.pressed.has(b);
        ui.fillStyle(TEAM.main[b.player], on ? 0.75 : 0.35).fillRoundedRect(b.x, b.y, b.w, b.h, 16);
        let t = this.btnTexts[i];
        if (!t) t = this.btnTexts[i] = this.add.text(0, 0, '', { fontFamily: 'system-ui', fontSize: '56px', color: '#fff' }).setOrigin(0.5).setDepth(15);
        t.setVisible(true).setText(b.label).setPosition(b.x + b.w / 2, b.y + b.h / 2 - 4);
      });
      if (import.meta.env.DEV) ui.fillStyle(0x000000, 0.25).fillRoundedRect(8, 8, 40, 40, 8);
    }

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
}

function lerpPart(a: PartState, b: PartState, t: number): PartState {
  return { kind: b.kind, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: lerpAngle(a.a, b.a, t) };
}

function resultReason(r: string): string {
  return r === 'вода' ? 'шлем в воде' : r === 'за экраном' ? 'вылет за экран' : 'удар шлемом';
}

// Отступы безопасной зоны iPhone (вырез, полоска «домой») из CSS env(), через скрытый #safe в index.html.
function safeInsets() {
  const el = document.getElementById('safe');
  if (!el) return { top: 0, right: 0, bottom: 0, left: 0 };
  const cs = getComputedStyle(el), n = (v: string) => parseFloat(v) || 0;
  return { top: n(cs.paddingTop), right: n(cs.paddingRight), bottom: n(cs.paddingBottom), left: n(cs.paddingLeft) };
}
