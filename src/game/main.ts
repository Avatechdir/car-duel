import * as Phaser from 'phaser';
import { GameScene } from './GameScene';

class MenuScene extends Phaser.Scene {
  constructor() {
    super('menu');
  }

  create() {
    const draw = () => {
      this.children.removeAll(true);
      const W = this.scale.width, H = this.scale.height;
      this.add.rectangle(0, 0, W, H, 0x1d2430).setOrigin(0);
      this.add.text(W / 2, H * 0.18, 'Car Duel', { fontFamily: 'system-ui', fontSize: '56px', fontStyle: 'bold', color: '#fff' }).setOrigin(0.5);
      this.add.text(W / 2, H * 0.18 + 50, 'прототип: проверка физики и управления', { fontFamily: 'system-ui', fontSize: '18px', color: '#9aa4b2' }).setOrigin(0.5);
      const button = (y: number, label: string, mode: 'pvp' | 'bot', color: number) => {
        const r = this.add.rectangle(W / 2, y, Math.min(420, W - 40), 70, color).setInteractive({ useHandCursor: true });
        this.add.text(W / 2, y, label, { fontFamily: 'system-ui', fontSize: '26px', color: '#fff' }).setOrigin(0.5);
        r.on('pointerup', () => this.scene.start('game', { mode }));
      };
      button(H * 0.45, 'Вдвоём на одном экране', 'pvp', 0xe5484d);
      button(H * 0.45 + 90, 'Против бота', 'bot', 0x3e8ef7);
      this.add.text(W / 2, H * 0.45 + 170,
        'Красный: A / D · Синий: ← / →\nНа телефоне: кнопки ‹ › у краёв экрана\nI — отладка, Esc — меню',
        { fontFamily: 'system-ui', fontSize: '16px', color: '#9aa4b2', align: 'center' }).setOrigin(0.5, 0);
    };
    draw();
    this.scale.on('resize', draw);
    this.events.once('shutdown', () => this.scale.off('resize', draw));
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  backgroundColor: '#1d2430',
  scale: { mode: Phaser.Scale.RESIZE, width: window.innerWidth, height: window.innerHeight },
  input: { activePointers: 5 },
  scene: [MenuScene, GameScene],
});
