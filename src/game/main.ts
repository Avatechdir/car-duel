import * as Phaser from 'phaser';
import { GameScene } from './GameScene';
import type { BotLevel } from '../sim/config';
import { buildArenas } from '../sim/arenas';
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import { preloadCars, previewKey } from './carSprites';
import { ladderHooks, RACERS, setLadderHooks } from './ladder';
import type { Temper } from '../sim/racers';
import { engineLabel, sound, soundLabel , MUSIC } from './audio';
import { account, coinsText, ladderPrize, TROPHY_IDS } from './account';
import { closeAccount, onOverlayChange, openAccount } from './account-ui';
import { openShop } from './shop-ui';
import { CAR_PRICE, COLORS, PAINTS, TEAM_LOOK, colorById, type Livery } from './shopCatalog';

// Событие Chrome «можно установить»: сохраняем и показываем свою кнопку в меню.
interface InstallPrompt extends Event { prompt(): Promise<void> }
let installPrompt: InstallPrompt | null = null;
let redrawMenu: (() => void) | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e as InstallPrompt;
  redrawMenu?.();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  redrawMenu?.();
});

// Лестница: открыты побеждённые гонщики и следующий; под каждым — приз или «пройден».
setLadderHooks({
  isUnlocked: (i) => i <= account.state.ladder,
  note: (_r, i) => (i < account.state.ladder ? '✓ пройден'
    : `приз: ${coinsText(ladderPrize(i))} и цвет «${colorById(TROPHY_IDS[i])?.name}»`),
});

// Арена для проверки: выбирается в меню, null — все по очереди.
let chosenArena: string | null = null;
// Машинки игроков (выбираются перед матчем); бот берёт случайную.
const chosenCars: [CarId, CarId] = ['zhuk', 'zhuk'];
// Что запустить после выбора машинки.
let pending: { mode: 'pvp' | 'bot'; level?: BotLevel; racer?: string } | null = null;
// Экран лестницы: null — нет, 'list' — список, иначе id выбранного гонщика.
let ladderView: string | null = null;
const TEMPER_LABEL: Record<Temper, string> = {
  normal: 'боец', sleepy: 'соня: реагирует с опозданием', coward: 'трус: держится повыше и подальше', ram: 'таран: всегда в лоб',
  acrobat: 'акробат: прилетает сверху с изгибов', trickster: 'хитрец: ложные атаки', king: 'царь горы: занимает самое высокое место',
};

class MenuScene extends Phaser.Scene {
  private pickArena = false;

  constructor() {
    super('menu');
  }

  preload() {
    preloadCars(this);
    this.load.image('title-land', './title/title-a.png');
    this.load.image('title-port', './title/title-a-portrait.png');
  }

  create() {
    this.pickArena = false;
    pending = null;
    ladderView = null;
    sound.setMusic('menu');
    const draw = () => {
      this.children.removeAll(true);
      const W = this.scale.width, H = this.scale.height;
      const k = Math.min(1, H / 640, W / 480); // на маленьком экране всё мельче
      const font = (px: number) => `${Math.round(px * k)}px`;
      // Главное меню — на заставке (cover: обрезаются только края; логотип на ней, текстовый заголовок не нужен).
      const home = !ladderView && !pending && !this.pickArena;
      if (home) {
        const bg = this.add.image(W / 2, H / 2, W >= H ? 'title-land' : 'title-port');
        bg.setScale(Math.max(W / bg.width, H / bg.height));
      } else this.add.rectangle(0, 0, W, H, 0x1d2430).setOrigin(0);
      // Аккаунт и монеты — в правом верхнем углу, по нажатию окно входа.
      const who = `${account.state.username ?? 'Гость'} · ${coinsText(account.state.coins)}`;
      const chip = this.add.text(W - 12, 12, who, { fontFamily: 'system-ui', fontSize: font(20), color: '#fff', backgroundColor: '#3a4256', padding: { x: 12, y: 8 } })
        .setOrigin(1, 0).setInteractive({ useHandCursor: true });
      chip.on('pointerup', () => { sound.unlock(); sound.click(); openAccount(); });
      const shop = this.add.text(12, 12, 'Магазин', { fontFamily: 'system-ui', fontSize: font(20), color: '#fff', backgroundColor: '#8a6a1f', padding: { x: 12, y: 8 } })
        .setInteractive({ useHandCursor: true });
      shop.on('pointerup', () => { sound.unlock(); sound.click(); openShop(); });
      // Машинка игрока — та, что выбрана в аккаунте; машинка второго игрока — из купленных.
      const own = (id: CarId) => account.state.owned.includes(id);
      chosenCars[0] = account.state.car as CarId;
      if (!own(chosenCars[1])) chosenCars[1] = 'zhuk';
      if (!home && !ladderView && (!pending || H > 520)) this.add.text(W / 2, H * 0.14, 'Car Duel', { fontFamily: 'system-ui', fontSize: font(56), fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
      const bw = Math.min(420, W - 40), bh = Math.round(64 * k), gap = Math.round(14 * k);
      const button = (y: number, label: string, color: number, go: () => void, x = W / 2, w = bw) => {
        const r = this.add.rectangle(x, y, w, bh, color).setStrokeStyle(home ? 3 : 0, 0x1c1a24).setInteractive({ useHandCursor: true });
        this.add.text(x, y, label, { fontFamily: 'system-ui', fontSize: font(26), color: '#fff' }).setOrigin(0.5);
        r.on('pointerup', () => {
          sound.unlock();
          sound.click();
          go();
        });
      };
      let y = H * 0.32;
      if (ladderView === 'list') {
        // Лестница: 10 гонщиков снизу вверх по силе; закрытые — серые (открытие решает ladderHooks()).
        this.add.text(W / 2, H * 0.08, 'Против компьютера', { fontFamily: 'system-ui', fontSize: font(30), fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
        const cols = 2, cw = Math.min(380, (W - 40) / cols - 10), ch = Math.round(Math.min(56 * k + 6, (H * 0.72) / 5 - 8));
        RACERS.forEach((r, i) => {
          const open = ladderHooks().isUnlocked(i);
          const cx = W / 2 + ((i % cols) - 0.5) * (cw + 10), cy = H * 0.17 + ch / 2 + Math.floor(i / cols) * (ch + 8);
          const card = this.add.rectangle(cx, cy, cw, ch, open ? 0x2a3242 : 0x1f2531).setStrokeStyle(1, 0x3a4256).setInteractive({ useHandCursor: open });
          const im = this.add.image(cx - cw / 2 + ch * 0.9, cy, previewKey(r.car, 1, true)).setFlipX(true).setAlpha(open ? 1 : 0.3);
          im.setScale((ch - 8) / im.height);
          const note = ladderHooks().note?.(r, i);
          this.add.text(cx - cw / 2 + ch * 1.9, cy - (note ? 9 : 0) * k, `${i + 1}. ${r.name}${open ? '' : ' 🔒'}`, { fontFamily: 'system-ui', fontSize: font(18), color: open ? '#fff' : '#6b7280' }).setOrigin(0, 0.5);
          if (note) this.add.text(cx - cw / 2 + ch * 1.9, cy + 12 * k, note, { fontFamily: 'system-ui', fontSize: font(13), color: '#9aa4b2' }).setOrigin(0, 0.5);
          if (open) card.on('pointerup', () => { sound.unlock(); sound.click(); ladderView = r.id; draw(); });
        });
        button(H * 0.17 + 5 * (ch + 8) + bh / 2 + 4, 'Назад', 0x3a4256, () => { ladderView = null; draw(); });
        return;
      }
      if (ladderView) {
        // Карточка соперника: машинка, имя, фраза, характер.
        const r = RACERS.find((x) => x.id === ladderView)!;
        const i = RACERS.indexOf(r);
        const im = this.add.image(W / 2, H * 0.3, previewKey(r.car, 1, true)).setFlipX(true);
        im.setScale(Math.min((W * 0.5) / im.width, (H * 0.28) / im.height));
        this.add.text(W / 2, H * 0.5, `${i + 1}. ${r.name}`, { fontFamily: 'system-ui', fontSize: font(32), fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
        this.add.text(W / 2, H * 0.5 + 34 * k, `«${r.phrase}»`, { fontFamily: 'system-ui', fontSize: font(18), fontStyle: 'italic', color: '#cbd5e1' }).setOrigin(0.5);
        this.add.text(W / 2, H * 0.5 + 60 * k, `${CARS[r.car].name} · ${TEMPER_LABEL[r.temper]}`, { fontFamily: 'system-ui', fontSize: font(15), color: '#9aa4b2' }).setOrigin(0.5);
        const by = H * 0.5 + 60 * k + 22 * k + bh / 2;
        button(by, 'Выбрать машинку и в бой', 0xd08a1f, () => { pending = { mode: 'bot', level: r.level, racer: r.id }; ladderView = null; draw(); });
        button(by + bh + gap, 'Назад', 0x3a4256, () => { ladderView = 'list'; draw(); });
        return;
      }
      if (pending) {
        // Выбор машинки: у каждого игрока ряд из пяти; против бота — только у игрока, бот получает случайную.
        const rows = pending.mode === 'pvp' ? 2 : 1;
        const cw = Math.min(150, (W - 40) / 5 - 8), chh = Math.round(Math.min(cw * 0.62, H * 0.19));
        const rowY = (r: number) => H * 0.26 + 18 * k + r * (chh + 40 * k);
        for (let r = 0; r < rows; r++) {
          const who = pending.mode === 'pvp' ? (r === 0 ? 'Красный' : 'Синий') : 'Ваша машинка';
          this.add.text(W / 2, rowY(r) - chh / 2 - 14 * k, who, { fontFamily: 'system-ui', fontSize: font(18), color: r === 0 ? '#ff8a8c' : '#8fbcff' }).setOrigin(0.5);
          CAR_IDS.forEach((id, i) => {
            const cx = W / 2 + (i - 2) * (cw + 8), cy = rowY(r), on = chosenCars[r] === id;
            const card = this.add.rectangle(cx, cy, cw, chh, on ? 0x3e8ef7 : 0x2a3242).setStrokeStyle(on ? 3 : 1, on ? 0xffffff : 0x3a4256).setInteractive({ useHandCursor: true });
            const im = this.add.image(cx, cy - 6 * k, previewKey(id, r));
            im.setScale(Math.min((cw - 10) / im.width, (chh - 26 * k) / im.height));
            // Не купленная: бледная, с ценой; нажатие открывает её в магазине.
            if (!own(id)) im.setAlpha(0.35);
            this.add.text(cx, cy + chh / 2 - 12 * k, own(id) ? CARS[id].name : `${CARS[id].name} · ${CAR_PRICE[id]}`,
              { fontFamily: 'system-ui', fontSize: font(14), color: own(id) ? '#fff' : '#ffd45a' }).setOrigin(0.5);
            card.on('pointerup', () => {
              sound.unlock();
              sound.click();
              if (!own(id)) return openShop('car', id);
              chosenCars[r] = id;
              if (r === 0) void account.equip(id, account.state.color, account.state.paint);
              draw();
            });
          });
        }
        // Купленный облик на карточках не виден — называем его под рядом игрока.
        const look = `${rows === 2 ? 'У красного цвет' : 'Цвет'}: ${COLORS.find((c) => c.id === account.state.color)?.name.toLowerCase() ?? 'команды'} · раскраска: ${PAINTS.find((p) => p.id === account.state.paint)?.name.toLowerCase() ?? 'родная'} · меняется в магазине`;
        this.add.text(W / 2, rowY(rows - 1) + chh / 2 + 10 * k, look, { fontFamily: 'system-ui', fontSize: font(14), color: '#9aa4b2' }).setOrigin(0.5, 0);
        const by = rowY(rows - 1) + chh / 2 + 38 * k + bh / 2;
        button(by, 'Старт', 0x2f9e6b, () => {
          const p = pending!;
          pending = null;
          const bot = CAR_IDS[Math.floor(Math.random() * CAR_IDS.length)];
          this.scene.start('game', { mode: p.mode, level: p.level, arena: chosenArena, racer: p.racer, cars: p.mode === 'pvp' ? [...chosenCars] : [chosenCars[0], bot],
            // Купленный цвет и раскраска — у машинки владельца (красной); у второго игрока и бота — цвет команды.
            looks: [{ color: account.state.color, paint: account.state.paint as Livery | null }, TEAM_LOOK] });
        });
        button(by + bh + gap, 'Назад', 0x3a4256, () => { pending = null; draw(); });
        return;
      }
      if (this.pickArena) {
        // Сетка арен: «Все» и каждая по имени. Новые (по идеям Crash IT) помечены звёздочкой.
        const arenas = buildArenas();
        const items: [string, string | null][] = [['Все арены', null], ...arenas.map((a): [string, string | null] => [(a.tag ? '★ ' : '') + a.name, a.name])];
        const cols = W > 700 ? 3 : 2, cw = Math.min(260, (W - 40) / cols - 10), ch = Math.round(46 * k);
        const top = H * 0.22;
        items.forEach(([label, name], i) => {
          const cx = W / 2 + (i % cols - (cols - 1) / 2) * (cw + 10), cy = top + Math.floor(i / cols) * (ch + 8);
          const on = name === chosenArena;
          const r = this.add.rectangle(cx, cy, cw, ch, on ? 0x3e8ef7 : 0x3a4256).setInteractive({ useHandCursor: true });
          this.add.text(cx, cy, label, { fontFamily: 'system-ui', fontSize: font(18), color: '#fff' }).setOrigin(0.5);
          r.on('pointerup', () => { sound.unlock(); sound.click(); chosenArena = name; this.pickArena = false; draw(); });
        });
        return;
      }
      // «Против компьютера» — это лестница гонщиков: закрытые с замком, побеждённых можно вызвать снова.
      // Кнопки — в нижней трети, над водой: на широком экране три в ряд, на узком столбиком.
      const wide = W > H;
      const rows = (wide ? 1 : 3) + 2 + (installPrompt ? 1 : 0);
      y = H - Math.max(22, Math.round(30 * k)) - rows * (bh + gap) + gap + bh / 2; // снизу место под подсказку
      const mains: [string, number, () => void][] = [
        ['Против компьютера', 0xd08a1f, () => { ladderView = 'list'; draw(); }],
        ['Вдвоём на одном экране', 0xe5484d, () => { pending = { mode: 'pvp' }; draw(); }],
        [`Арена: ${chosenArena ?? 'все'}`, 0x5b4b8a, () => { this.pickArena = true; draw(); }],
      ];
      if (wide) {
        const w3 = Math.min(bw, (W - 40 - 2 * gap) / 3);
        mains.forEach(([label, color, go], i) => button(y, label, color, go, W / 2 + (i - 1) * (w3 + gap), w3));
        y += bh + gap;
      } else for (const [label, color, go] of mains) { button(y, label, color, go); y += bh + gap; }
      // Звук: − / вкл-выкл / +, мотор отдельно.
      {
      const sw = Math.min(170, W * 0.28), sb = bh;
      const sbtn = (x: number, w: number, label: string, act: () => void) => {
        const r = this.add.rectangle(x, y, w, sb, 0x3a4256).setStrokeStyle(3, 0x1c1a24).setInteractive({ useHandCursor: true });
        this.add.text(x, y, label, { fontFamily: 'system-ui', fontSize: font(22), color: '#fff' }).setOrigin(0.5);
        r.on('pointerup', () => { sound.unlock(); act(); sound.click(); draw(); });
      };
      // Один ряд: − | Звук N% | + | Мотор
      const row = sb + 8 + sw + 8 + sb + 8 + sw, x0 = W / 2 - row / 2;
      sbtn(x0 + sb / 2, sb, '−', () => sound.setVolume(sound.volume - 0.1));
      sbtn(x0 + sb + 8 + sw / 2, sw, soundLabel(), () => sound.toggleMute());
      sbtn(x0 + sb + 8 + sw + 8 + sb / 2, sb, '+', () => sound.setVolume(sound.volume + 0.1));
      sbtn(x0 + row - sw / 2, sw, engineLabel(), () => sound.toggleEngine());
      y += sb + gap;
      // Пробная сборка: переключатель вариантов музыки меню.
      sbtn(W / 2, row, `Музыка: ${MUSIC[sound.musicPick].name}`, () => sound.nextMusic());
      y += sb + gap;
      }
      // «Установить» — когда браузер разрешил установку (Chrome на Android/ПК) и игра ещё не открыта как приложение.
      if (installPrompt) {
        button(y, 'Установить приложение', 0x2f9e6b, () => {
          void installPrompt?.prompt();
          installPrompt = null;
          draw();
        });
        y += bh + gap;
      }
      // Подсказка по управлению — одной строкой под кнопками, на воде.
      this.add.text(W / 2, H - Math.round(6 * k), W < 600 ? 'Газ — кнопки ‹ › у краёв экрана' : 'Красный: A / D · Синий: ← / → · На телефоне: кнопки ‹ › у краёв экрана',
        { fontFamily: 'system-ui', fontSize: `${Math.max(12, Math.round(15 * k))}px`, color: '#fff', stroke: '#1c1a24', strokeThickness: 3 }).setOrigin(0.5, 1);
    };
    draw();
    redrawMenu = draw;
    this.scale.on('resize', draw);
    const offAccount = account.onChange(draw);
    onOverlayChange((blocked) => (this.input.enabled = !blocked));
    this.events.once('shutdown', () => {
      this.scale.off('resize', draw);
      offAccount();
      closeAccount();
      redrawMenu = null;
    });
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#1d2430',
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  input: { activePointers: 5 },
  audio: { noAudio: true }, // звук свой (src/game/audio.ts), второй аудиоконтекст Phaser не нужен
  scene: [MenuScene, GameScene],
});

void account.init();

// Установка на телефон: сервис-воркер даёт запуск без сети (только в собранной версии).
if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js'));
}
