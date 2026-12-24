// Рисунок раскрасок: только цвет, свет и тени добавляет bake.ts. Координаты — единицы физики, y вверх.
import type { Livery } from '../shopCatalog';

const INK = '#17151c', CREAM = '#ece6d6';

// box: [x0, x1, y0, y1] — видимая часть борта; view — границы картинки кузова; disc — место номера.
export function drawLivery(g: CanvasRenderingContext2D, id: Livery, box: number[], view: number[], ppu: number, num: number, mirrored: boolean, disc: number[]) {
  const [x0, x1, y0, y1] = box, W = x1 - x0, H = y1 - y0, yc = (y0 + y1) / 2;
  g.save();
  g.scale(ppu, -ppu);
  g.translate(-view[0], -view[3]);
  const poly = (pts: number[][], c: string | CanvasGradient) => {
    g.fillStyle = c;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  // Стартовый номер на скошенной табличке: у отражённой машинки цифра отражается заранее, чтобы читалась.
  const plate = (x: number, y: number, r: number) => {
    const k = r * 0.28, box = (e: number) => [[x - r * 1.05 - k - e, y - r - e], [x + r * 1.05 - k + e, y - r - e], [x + r * 1.05 + k + e, y + r + e], [x - r * 1.05 + k - e, y + r + e]];
    poly(box(r * 0.13), INK);
    poly(box(0), CREAM);
    g.save();
    g.translate(x, y);
    g.scale(mirrored ? -0.01 : 0.01, -0.01);
    g.fillStyle = INK;
    g.font = `italic 900 ${r * 190}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(num), 0, r * 9);
    g.restore();
  };
  if (id === 'stripes') {
    // Две гоночные полосы, сужаются к носу, тонкая линия рядом.
    const band = (a: number, b: number, c: string) => poly([[x0 - 0.5, yc + H * a], [x1 + 0.5, yc + H * (a * 0.7 + 0.06)], [x1 + 0.5, yc + H * (b * 0.7 + 0.06)], [x0 - 0.5, yc + H * b]], c);
    band(0.30, 0.10, CREAM); band(0.04, -0.04, CREAM); band(-0.10, -0.13, INK);
  } else if (id === 'check') {
    // Шахматка от кормы, клетки мельчают и тают к носу.
    const q = H * 0.2;
    for (let i = 0; i * q < W * 0.86; i++) for (let j = -2; j < 6; j++) {
      const k = 1 - Math.max(0, (i * q) / (W * 0.86) - 0.25) / 0.75;
      const s = q * Math.max(0, k) * 1.01, cx = x0 - 0.12 + (i + 0.5) * q, cy = y0 + (j + 0.5) * q - 0.05;
      if (s < 0.012) continue;
      g.fillStyle = (i + j) % 2 ? INK : CREAM;
      g.fillRect(cx - s / 2, cy - s / 2, s, s);
    }
  } else if (id === 'bolt') {
    // Ломаные осколки и жёлтый росчерк через весь борт.
    poly([[x0 - 0.5, y0 - 0.3], [x0 + W * 0.34, y0 - 0.3], [x0 + W * 0.46, y1 + 0.3], [x0 + W * 0.2, y1 + 0.3], [x0 + W * 0.12, yc], [x0 - 0.5, yc + H * 0.2]], INK);
    const z = [[-0.05, 0.02], [0.30, 0.34], [0.27, 0.06], [0.58, 0.30], [0.55, 0.04], [1.08, 0.22]], lo = [[1.08, 0.16], [0.50, -0.26], [0.53, 0.02], [0.22, -0.26], [0.25, 0.04], [-0.05, -0.14]];
    const at = (p: number[], e = 0) => [x0 + W * p[0], yc + H * (p[1] + e)];
    g.lineJoin = 'miter';
    const pts = [...z.map((p) => at(p)), ...lo.map((p) => at(p))];
    g.lineWidth = 0.05; g.strokeStyle = CREAM;
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.stroke();
    poly(pts, '#f0b818');
  } else if (id === 'retro') {
    // Ралли семидесятых: три тёплые ленты идут вдоль борта и загибаются вверх к корме.
    g.lineCap = 'butt'; g.lineJoin = 'round';
    ['#7a1f16', '#e2571e', '#f4a522', CREAM].forEach((c, i) => {
      const o = H * (0.21 - i * 0.15), r = H * (0.95 - i * 0.15), bx = x0 + W * 0.30;
      g.strokeStyle = c; g.lineWidth = H * 0.155;
      g.beginPath();
      g.moveTo(x1 + 0.5, yc + o - H * 0.12);
      g.lineTo(bx, yc + o - H * 0.12);
      g.arc(bx, yc + o - H * 0.12 + r, r, -Math.PI / 2, -Math.PI, true);
      g.stroke();
    });
  } else if (id === 'hex') {
    // Соты: крупные шестигранники от носа, к корме мельчают и гаснут.
    const q = H * 0.17, dx = q * Math.sqrt(3), n = Math.ceil((W + 1) / dx);
    for (let i = 0; i < n; i++) for (let j = -3; j < 4; j++) {
      const cx = x1 + 0.3 - (i + (j & 1) / 2) * dx, cy = yc + j * q * 1.5, k = Math.min(1, Math.max(0, 1.12 - (x1 - cx) / (W * 0.95))), r = q * 0.93 * k;
      if (r < 0.014) continue;
      const seed = Math.abs(Math.sin(i * 12.99 + j * 78.23) * 43758.5) % 1;
      poly(Array.from({ length: 6 }, (_, a) => [cx + r * Math.sin((a * Math.PI) / 3), cy + r * Math.cos((a * Math.PI) / 3)]), seed < 0.16 ? '#f0b818' : seed < 0.32 ? CREAM : INK);
    }
  } else if (id === 'splash') {
    // Брызги краски от носа: клякса, струи назад и капли.
    const rnd = (n: number) => Math.abs(Math.sin(n * 127.1) * 43758.5) % 1;
    const blot = (c: string, s: number, reach: number) => {
      g.fillStyle = c;
      g.beginPath(); g.rect(x1 - W * reach * 0.42, y0 - 0.4, W, H + 0.8); g.fill();
      for (let i = 0; i < 9; i++) {
        const y = y0 + (H * (i + 0.5)) / 9, l = W * reach * (0.5 + 0.55 * rnd(s + i)), w = H * (0.05 + 0.05 * rnd(s + i + 40)), tip = x1 - l;
        g.beginPath(); g.moveTo(x1 - W * reach * 0.36, y + w * 2.1);
        g.quadraticCurveTo(x1 - W * reach * 0.5, y + w * 0.5, tip, y + w * 0.6);
        g.arc(tip, y, w, Math.PI / 2, -Math.PI / 2, false);
        g.quadraticCurveTo(x1 - W * reach * 0.5, y - w * 0.5, x1 - W * reach * 0.36, y - w * 2.1);
        g.fill();
        if (rnd(s + i + 80) > 0.35) { g.beginPath(); g.arc(tip - W * (0.05 + 0.08 * rnd(s + i + 60)), y + H * 0.05 * (rnd(s + i + 20) - 0.5), w * 0.75, 0, 7); g.fill(); }
      }
    };
    blot(INK, 3, 0.98); blot('#17b8a6', 11, 0.76); blot('#f7d034', 23, 0.5);
  } else if (id === 'shards') {
    // Осколки: борт разбит на грани трёх тонов с тонкими светлыми швами.
    const cols = Math.round(W / 0.27), rnd = (n: number) => Math.abs(Math.sin(n * 91.7) * 43758.5) % 1;
    const node = (i: number, j: number) => [x0 - 0.3 + ((W + 0.6) * (i + (rnd(i * 7 + j * 31) - 0.5) * 0.75)) / cols, y0 - 0.12 + ((H + 0.24) * (j + (j % 3 ? (rnd(i * 13 + j * 17) - 0.5) * 0.7 : 0))) / 3];
    const tone = ['#17151c', '#3b3550', '#7a4fe0', '#23c4d8', CREAM];
    g.lineWidth = 0.014; g.strokeStyle = CREAM; g.lineJoin = 'round';
    for (let i = 0; i < cols; i++) for (let j = 0; j < 3; j++) {
      const [a, b, c, d] = [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)];
      [[a, b, c], [a, c, d]].forEach((t, k) => {
        const v = rnd(i * 5 + j * 11 + k * 3 + 2);
        if (v > 0.80) return; // просвет — цвет кузова
        poly(t, tone[Math.floor((v / 0.80) * tone.length)]);
        g.stroke();
      });
    }
  } else if (id === 'champion') {
    // Чемпион: чёрный лак, золотые канты и лавровая ветвь от номера к корме и носу.
    const gold = g.createLinearGradient(0, y1, 0, y0);
    gold.addColorStop(0, '#fbe6a0'); gold.addColorStop(0.45, '#dca52c'); gold.addColorStop(1, '#9a6512');
    g.fillStyle = '#121118'; g.fillRect(x0 - 1, y0 - 1, W + 2, H + 2);
    g.strokeStyle = gold;
    for (const [o, w] of [[0.33, 0.034], [0.41, 0.014]]) for (const s of [1, -1]) {
      g.lineWidth = w;
      g.beginPath(); g.moveTo(x0 - 0.5, yc + s * H * o); g.lineTo(x1 - W * 0.3, yc + s * H * o); g.lineTo(x1 + 0.5, yc + s * H * o * 0.45); g.stroke();
    }
    for (const s of [1, -1]) {
      const sx = disc[0] + s * disc[2] * 1.55, L = Math.min(0.62, (s > 0 ? x1 - sx : sx - x0) * 0.8), n = Math.floor(L / 0.095);
      if (n < 3) continue; // на короткой корме ветви нет места
      g.lineWidth = 0.014; g.beginPath(); g.moveTo(sx, disc[1]); g.lineTo(sx + s * L, disc[1]); g.stroke();
      for (let i = 0; i < n; i++) for (const u of [1, -1]) {
        g.save();
        g.translate(sx + (s * L * (i + 0.5)) / n, disc[1]); g.rotate(s > 0 ? u * 0.75 : Math.PI - u * 0.75);
        g.fillStyle = gold; g.beginPath(); g.ellipse(0.058, 0, 0.062, 0.024, 0, 0, 7); g.fill();
        g.restore();
      }
    }
  } else {
    // Языки пламени от носа: четыре слоя и тонкий светлый контур, как на хот-родах.
    const tongues = [[0.52, 0.36], [0.80, 0.18], [0.60, -0.02], [0.92, -0.20], [0.55, -0.38]];
    const flame = (k: number, t: number) => {
      const X = x1 + 0.5, p = new Path2D();
      p.moveTo(X, yc + H * 0.62);
      tongues.forEach(([l, y], i) => {
        const tip = x1 - W * l * k, ty = yc + H * y * t, up = yc + H * (y + 0.09) * t, root = x1 - W * (0.16 + 0.05 * (i % 2)) * k, nx = i < tongues.length - 1 ? yc + H * ((y + tongues[i + 1][1]) / 2) * t : yc - H * 0.7;
        p.bezierCurveTo(x1 - W * 0.1 * k, up + H * 0.03, x1 - W * l * 0.55 * k, up + H * 0.05, tip, ty + H * 0.05 * (i % 2 ? 1 : -1));
        p.bezierCurveTo(x1 - W * l * 0.6 * k, ty - H * 0.07, x1 - W * l * 0.4 * k, ty - H * 0.1, root, nx);
      });
      p.lineTo(X, yc - H * 0.7);
      p.closePath();
      return p;
    };
    g.lineJoin = 'round';
    g.lineWidth = 0.055; g.strokeStyle = CREAM; g.stroke(flame(1, 1));
    const gr = g.createLinearGradient(x1, 0, x1 - W * 0.9, 0);
    gr.addColorStop(0, '#ffc02e'); gr.addColorStop(0.3, '#f78a14'); gr.addColorStop(0.65, '#d23a0c'); gr.addColorStop(1, '#7d1408');
    g.fillStyle = gr; g.fill(flame(1, 1));
    g.globalAlpha = 0.5; g.fillStyle = '#ffdf80'; g.fill(flame(0.5, 0.72));
  }
  g.globalAlpha = 1;
  plate(disc[0], disc[1], disc[2]);
  g.restore();
}
