import * as Phaser from 'phaser';
import { GameScene } from './GameScene';
import type { BotLevel } from '../sim/config';
import { buildArenas } from '../sim/arenas';
import { CAR_IDS, CARS, type CarId } from '../sim/cars';
import { preloadCars, previewKey } from './carSprites';
import { engineLabel, sound, soundLabel } from './audio';
import { account, coinsText } from './account';
import { closeAccount, openAccount } from './account-ui';
import { openShop } from './shop-ui';
import { CAR_PRICE, COLORS, PAINTS, TEAM_LOOK, type Livery } from './shopCatalog';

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

// Арена для проверки: выбирается в меню, null — все по очереди.
let chosenArena: string | null = null;
// Машинки игроков (выбираются перед матчем); бот берёт случайную.
const chosenCars: [CarId, CarId] = ['zhuk', 'zhuk'];
// Что запустить после выбора машинки.
let pending: { mode: 'pvp' | 'bot'; level?: BotLevel } | null = null;

class MenuScene extends Phaser.Scene {
  private pickLevel = false;
  private pickArena = false;

  constructor() {
    super('menu');
  }

  preload() {
    preloadCars(this);
  }

  create() {
    this.pickLevel = false;
    this.pickArena = false;
    pending = null;
    sound.setMusic('menu');
    const draw = () => {
      this.children.removeAll(true);
      const W = this.scale.width, H = this.scale.height;
      const k = Math.min(1, H / 640, W / 480); // на маленьком экране всё мельче
      const font = (px: number) => `${Math.round(px * k)}px`;
      this.add.rectangle(0, 0, W, H, 0x1d2430).setOrigin(0);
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
      if (!pending || H > 520) this.add.text(W / 2, H * 0.14, 'Car Duel', { fontFamily: 'system-ui', fontSize: font(56), fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
      const bw = Math.min(420, W - 40), bh = Math.round(64 * k), gap = Math.round(14 * k);
      const button = (y: number, label: string, color: number, go: () => void) => {
        const r = this.add.rectangle(W / 2, y, bw, bh, color).setInteractive({ useHandCursor: true });
        this.add.text(W / 2, y, label, { fontFamily: 'system-ui', fontSize: font(26), color: '#fff' }).setOrigin(0.5);
        r.on('pointerup', () => {
          sound.unlock();
          sound.click();
          go();
        });
      };
      let y = H * 0.32;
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
          this.scene.start('game', { mode: p.mode, level: p.level, arena: chosenArena, cars: p.mode === 'pvp' ? [...chosenCars] : [chosenCars[0], bot],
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
      if (!this.pickLevel) {
        button(y, 'Вдвоём на одном экране', 0xe5484d, () => { pending = { mode: 'pvp' }; draw(); });
        button(y + bh + gap, 'Против бота', 0x3e8ef7, () => { this.pickLevel = true; draw(); });
        button(y + 2 * (bh + gap), `Арена: ${chosenArena ?? 'все'}`, 0x5b4b8a, () => { this.pickArena = true; draw(); });
        y += 3 * (bh + gap);
      } else {
        this.add.text(W / 2, y - bh * 0.75, 'Сложность бота', { fontFamily: 'system-ui', fontSize: font(22), color: '#9aa4b2' }).setOrigin(0.5);
        const levels: [string, BotLevel, number][] = [['Лёгкий', 'easy', 0x2f9e6b], ['Средний', 'medium', 0x3e8ef7], ['Сложный', 'hard', 0xb0413e]];
        levels.forEach(([label, level, color], i) => button(y + i * (bh + gap), label, color, () => { pending = { mode: 'bot', level }; this.pickLevel = false; draw(); }));
        button(y + 3 * (bh + gap), 'Назад', 0x3a4256, () => { this.pickLevel = false; draw(); });
        y += 4 * (bh + gap);
      }
      // Звук: − / вкл-выкл / +, мотор отдельно. На экране выбора сложности не показываем — не влезает на телефоне.
      if (!this.pickLevel) {
      const sw = Math.min(200, W * 0.4), sb = bh;
      const sbtn = (x: number, w: number, label: string, act: () => void) => {
        const r = this.add.rectangle(x, y, w, sb, 0x3a4256).setInteractive({ useHandCursor: true });
        this.add.text(x, y, label, { fontFamily: 'system-ui', fontSize: font(22), color: '#fff' }).setOrigin(0.5);
        r.on('pointerup', () => { sound.unlock(); act(); sound.click(); draw(); });
      };
      sbtn(W / 2 - sw / 2 - sb / 2 - 8, sb, '−', () => sound.setVolume(sound.volume - 0.1));
      sbtn(W / 2, sw, soundLabel(), () => sound.toggleMute());
      sbtn(W / 2 + sw / 2 + sb / 2 + 8, sb, '+', () => sound.setVolume(sound.volume + 0.1));
      y += sb + gap;
      sbtn(W / 2, sw, engineLabel(), () => sound.toggleEngine());
      y += sb + gap;
      }
      // «Установить» — когда браузер разрешил установку (Chrome на Android/ПК) и игра ещё не открыта как приложение.
      if (!this.pickLevel && installPrompt) {
        button(y, 'Установить приложение', 0x2f9e6b, () => {
          void installPrompt?.prompt();
          installPrompt = null;
          draw();
        });
        y += bh + gap;
      }
      if (y + 40 * k < H) this.add.text(W / 2, y + 4, 'Красный: A / D · Синий: ← / →\nНа телефоне: кнопки ‹ › у краёв экрана',
        { fontFamily: 'system-ui', fontSize: font(16), color: '#9aa4b2', align: 'center' }).setOrigin(0.5, 0);
    };
    draw();
    redrawMenu = draw;
    this.scale.on('resize', draw);
    const offAccount = account.onChange(draw);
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
