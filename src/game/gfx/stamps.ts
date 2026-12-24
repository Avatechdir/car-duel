// Мягкие картинки для эффектов: дым, свечение, осколки, тень. Пул спрайтов, который каждый кадр раскладывается заново.
import * as Phaser from 'phaser';

export type StampKey = 'soft' | 'smoke' | 'glow' | 'shard' | 'drop';
const SIZE = 128;

function textures(scene: Phaser.Scene) {
  const make = (key: StampKey, draw: (g: CanvasRenderingContext2D) => void) => {
    if (scene.textures.exists(`stamp-${key}`)) return;
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    draw(c.getContext('2d')!);
    scene.textures.addCanvas(`stamp-${key}`, c);
  };
  const h = SIZE / 2;
  const radial = (g: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, number][]) => {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    for (const [o, a] of stops) gr.addColorStop(o, `rgba(255,255,255,${a})`);
    g.fillStyle = gr;
    g.fillRect(0, 0, SIZE, SIZE);
  };
  make('soft', (g) => radial(g, h, h, h, [[0, 1], [0.5, 0.5], [1, 0]]));
  make('glow', (g) => radial(g, h, h, h, [[0, 1], [0.12, 0.8], [0.35, 0.22], [1, 0]]));
  // Клуб дыма: несколько мягких комков со светом сверху.
  make('smoke', (g) => {
    for (let i = 0; i < 26; i++) {
      const a = i * 2.4, r = 30 * Math.sqrt(i / 26);
      radial(g, h + Math.cos(a) * r, h + Math.sin(a) * r, 16 + (i % 5) * 4, [[0, 0.3], [0.6, 0.14], [1, 0]]);
    }
    g.globalCompositeOperation = 'source-atop';
    const gr = g.createLinearGradient(0, 20, 0, 108);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(110,105,115,0.5)');
    g.fillStyle = gr;
    g.fillRect(0, 0, SIZE, SIZE);
  });
  make('shard', (g) => {
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(22, 40); g.lineTo(86, 22); g.lineTo(108, 70); g.lineTo(52, 104); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.moveTo(52, 104); g.lineTo(108, 70); g.lineTo(58, 74); g.closePath(); g.fill();
  });
  make('drop', (g) => { radial(g, h, h, h * 0.8, [[0, 1], [0.7, 0.85], [1, 0]]); });
}

export class Stamps {
  private pool: Phaser.GameObjects.Image[] = [];
  private n = 0;
  constructor(private scene: Phaser.Scene, private depth: number) { textures(scene); }
  begin() { this.n = 0; }
  // x, y, w, h — в единицах экрана.
  put(key: StampKey, x: number, y: number, w: number, h: number, angle: number, color: number, alpha: number, add = false) {
    const im = this.pool[this.n] ??= this.scene.add.image(0, 0, `stamp-${key}`).setDepth(this.depth);
    this.n++;
    im.setTexture(`stamp-${key}`).setVisible(true).setPosition(x, y).setDisplaySize(w, h).setRotation(angle).setTint(color).setAlpha(alpha)
      .setBlendMode(add ? Phaser.BlendModes.ADD : Phaser.BlendModes.NORMAL);
  }
  end() { for (let i = this.n; i < this.pool.length; i++) this.pool[i].setVisible(false); }
}
