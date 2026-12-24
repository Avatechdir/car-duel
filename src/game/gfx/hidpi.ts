// Чёткость на плотных экранах: холст рисуется в пикселях устройства, а сцены считают в обычных единицах CSS.
// Камера сцены увеличивает картинку в density раз, тексты растеризуются с той же плотностью.
import * as Phaser from 'phaser';

const MAX = 2; // выше разница не видна, а телефон греется
export let density = 1;
// Видимая область — слой #game: он прибит к краям окна и меняется вместе с адресной строкой телефона.
const box = () => { const el = document.getElementById('game')!; return { w: el.clientWidth || window.innerWidth, h: el.clientHeight || window.innerHeight }; };
const measure = () => Math.min(MAX, Math.max(1, window.devicePixelRatio || 1));

export function hidpiScale(): Phaser.Types.Core.ScaleConfig {
  density = measure();
  const { w, h } = box();
  return { mode: Phaser.Scale.NONE, width: Math.round(w * density), height: Math.round(h * density), zoom: 1 / density };
}

export function installHidpi(game: Phaser.Game) {
  const fit = () => {
    density = measure();
    const { w, h } = box();
    game.scale.setZoom(1 / density);
    game.scale.resize(Math.round(w * density), Math.round(h * density));
    // При плотности 1 Phaser размер на странице сам не обновляет.
    game.canvas.style.width = `${w}px`;
    game.canvas.style.height = `${h}px`;
    game.scale.refresh();
  };
  new ResizeObserver(fit).observe(document.getElementById('game')!);
  window.addEventListener('resize', fit); // смена плотности при переносе на другой экран
  window.addEventListener('orientationchange', () => setTimeout(fit, 200));
}

// Каждый новый текст получает плотность экрана.
const proto = Phaser.GameObjects.GameObjectFactory.prototype as unknown as { text: (...a: unknown[]) => Phaser.GameObjects.Text };
const plain = proto.text;
proto.text = function (...a: unknown[]) { return plain.apply(this, a).setResolution(density); };

// Размер экрана в единицах CSS; заодно держит камеру сцены в нужном увеличении.
export function viewSize(scene: Phaser.Scene): { W: number; H: number } {
  const cam = scene.cameras.main;
  if (cam.zoom !== density || cam.originX !== 0) cam.setOrigin(0, 0).setZoom(density);
  return { W: scene.scale.width / density, H: scene.scale.height / density };
}
// Отступы под вырез и полоску «домой».
export function safeInsets() {
  const el = document.getElementById('safe');
  if (!el) return { top: 0, right: 0, bottom: 0, left: 0 };
  const cs = getComputedStyle(el), n = (v: string) => parseFloat(v) || 0;
  return { top: n(cs.paddingTop), right: n(cs.paddingRight), bottom: n(cs.paddingBottom), left: n(cs.paddingLeft) };
}
// Точка касания в единицах CSS.
export const px = (p: { x: number; y: number }) => ({ x: p.x / density, y: p.y / density });
