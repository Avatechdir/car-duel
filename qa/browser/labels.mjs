// Подписи ‹ › на сенсорных кнопках: при первом входе в игру и после выхода в меню и повторного входа.
import { chromium } from 'playwright';
const URL = process.argv[2] ?? 'http://localhost:5199/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const p = await ctx.newPage();
await p.goto(URL); await p.waitForTimeout(800);
const W = 844, H = 390;
const go = async (which) => { await p.touchscreen.tap(W / 2, which === 'pvp' ? H * 0.45 : H * 0.45 + 90); await p.waitForTimeout(2500); };
await go('bot'); await p.screenshot({ path: `${out}/подписи-1-бот-сразу.png` });
await p.keyboard.press('Escape'); await p.waitForTimeout(400);
await go('pvp'); await p.screenshot({ path: `${out}/подписи-2-вдвоём-после-меню.png` });
await b.close();
