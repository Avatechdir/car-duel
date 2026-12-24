import './ui/ui.css';
import * as Phaser from 'phaser';
import { GameScene } from './GameScene';
import { hidpiScale, installHidpi } from './gfx/hidpi';
import { setLadderHooks } from './ladder';
import { sound } from './audio';
import { account } from './account';
import { closeAccount } from './account-ui';
import { mountMenu } from './ui/menu';

// Лестница: открыты побеждённые гонщики и следующий.
setLadderHooks({ isUnlocked: (i) => i <= account.state.ladder });

// Меню целиком из HTML (ui/menu.ts); сцена только включает его, когда матча нет.
class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create() {
    sound.setMusic('menu');
    const unmount = mountMenu((m) => this.scene.start('game', m));
    this.events.once('shutdown', () => {
      closeAccount();
      unmount();
    });
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#1d2430',
  scale: hidpiScale(),
  input: { activePointers: 5 },
  audio: { noAudio: true }, // звук свой (src/game/audio.ts), второй аудиоконтекст Phaser не нужен
  scene: [MenuScene, GameScene],
});
installHidpi(game);

void account.init();

// Установка на телефон: сервис-воркер даёт запуск без сети (только в собранной версии).
if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js'));
}
