// Флаги стран карьеры, 3:2, строкой svg. Ключ — поле flag этапа в src/sim/racers.ts, US — страна финала.
const star = (x: number, y: number, r: number, c: string, n = 5, k = 0.382) => `<path fill="${c}" d="M${Array.from({ length: n * 2 }, (_, i) => { const a = (i * Math.PI) / n, q = i % 2 ? r * k : r; return `${(x + q * Math.sin(a)).toFixed(2)} ${(y - q * Math.cos(a)).toFixed(2)}`; }).join('L')}Z"/>`;
const bg = (c: string) => `<path fill="${c}" d="M0 0h36v24H0z"/>`;
const rows = (a: string, b: string, c: string) => `${bg(a)}<path fill="${b}" d="M0 8h36v8H0z"/><path fill="${c}" d="M0 16h36v8H0z"/>`;
const cross = (field: string, edge: string, core: string) => `${bg(field)}<path stroke="${edge}" stroke-width="5.6" d="M12.5 0v24M0 12h36"/><path stroke="${core}" stroke-width="2.8" d="M12.5 0v24M0 12h36"/>`;

const ART: Record<string, string> = {
  JP: `${bg('#fff')}<circle cx="18" cy="12" r="7.2" fill="#bc002d"/>`,
  IS: cross('#02529c', '#fff', '#dc1e35'),
  PA: `${bg('#fff')}<path fill="#da121a" d="M18 0h18v12H18z"/><path fill="#072357" d="M0 12h18v12H0z"/>${star(9, 6.2, 3.6, '#072357')}${star(27, 18.2, 3.6, '#da121a')}`,
  AU: `${bg('#012169')}<svg width="18" height="12" viewBox="0 0 18 12"><path stroke="#fff" stroke-width="2.4" d="M0 0l18 12M18 0L0 12"/><path stroke="#e4002b" stroke-width=".9" d="M0 0l18 12M18 0L0 12"/><path stroke="#fff" stroke-width="4" d="M9 0v12M0 6h18"/><path stroke="#e4002b" stroke-width="2.4" d="M9 0v12M0 6h18"/></svg>${star(9, 18, 3.4, '#fff', 7, 0.45)}${[[27, 20, 1.7], [22.8, 11, 1.7], [27, 4.4, 1.7], [31, 9.4, 1.7]].map(([x, y, r]) => star(x, y, r, '#fff', 7, 0.45)).join('')}${star(28.8, 13, 1, '#fff')}`,
  RU: rows('#fff', '#0039a6', '#d52b1e'),
  FR: `${bg('#fff')}<path fill="#002654" d="M0 0h12v24H0z"/><path fill="#ce1126" d="M24 0h12v24H24z"/>`,
  NL: rows('#ae1c28', '#fff', '#21468b'),
  NO: cross('#ba0c2f', '#fff', '#00205b'),
  NA: `${bg('#003580')}<path fill="#009543" d="M36 0v24H0z"/><path stroke="#fff" stroke-width="9" d="M-6 28L42-4"/><path stroke="#d21034" stroke-width="6.4" d="M-6 28L42-4"/>${star(7.6, 6.6, 4.6, '#ffce00', 12, 0.62)}<circle cx="7.6" cy="6.6" r="2.7" fill="#ffce00" stroke="#003580" stroke-width=".5"/>`,
  US: `${bg('#fff')}<path stroke="#b22234" stroke-width="1.846" d="${Array.from({ length: 7 }, (_, i) => `M0 ${(0.923 + i * 3.692).toFixed(2)}h36`).join('')}"/><path fill="#3c3b6e" d="M0 0h14.4v12.92H0z"/>${Array.from({ length: 9 }, (_, j) => Array.from({ length: j % 2 ? 5 : 6 }, (_, i) => star(1.2 + (j % 2 ? 1.2 : 0) + i * 2.4, 1.29 + j * 1.29, 0.62, '#fff')).join('')).join('')}`,
};

export const flagSvg = (code: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 24" aria-hidden="true">${ART[code]}</svg>`;
