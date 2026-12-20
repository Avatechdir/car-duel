import * as Phaser from 'phaser';
import { GameScene } from './GameScene';
import type { BotLevel } from '../sim/config';
import { engineLabel, sound, soundLabel } from './audio';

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

class MenuScene extends Phaser.Scene {
  private pickLevel = false;

  constructor() {
    super('menu');
  }

  create() {
    this.pickLevel = false;
    sound.setMusic('menu');
    const draw = () => {
      this.children.removeAll(true);
      const W = this.scale.width, H = this.scale.height;
      const k = Math.min(1, H / 640, W / 480); // на маленьком экране всё мельче
      const font = (px: number) => `${Math.round(px * k)}px`;
      this.add.rectangle(0, 0, W, H, 0x1d2430).setOrigin(0);
      this.add.text(W / 2, H * 0.14, 'Car Duel', { fontFamily: 'system-ui', fontSize: font(56), fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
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
      if (!this.pickLevel) {
        button(y, 'Вдвоём на одном экране', 0xe5484d, () => this.scene.start('game', { mode: 'pvp' }));
        button(y + bh + gap, 'Против бота', 0x3e8ef7, () => { this.pickLevel = true; draw(); });
        y += 2 * (bh + gap);
      } else {
        this.add.text(W / 2, y - bh * 0.75, 'Сложность бота', { fontFamily: 'system-ui', fontSize: font(22), color: '#9aa4b2' }).setOrigin(0.5);
        const levels: [string, BotLevel, number][] = [['Лёгкий', 'easy', 0x2f9e6b], ['Средний', 'medium', 0x3e8ef7], ['Сложный', 'hard', 0xb0413e]];
        levels.forEach(([label, level, color], i) => button(y + i * (bh + gap), label, color, () => this.scene.start('game', { mode: 'bot', level })));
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
    this.events.once('shutdown', () => {
      this.scale.off('resize', draw);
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

// Установка на телефон: сервис-воркер даёт запуск без сети (только в собранной версии).
if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js'));
}
