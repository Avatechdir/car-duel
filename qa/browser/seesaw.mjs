// Кадры заезда на качели: красный жмёт газ вправо, ближний к нему конец балки поднят (tilt=-1) или опущен (tilt=+1).
// Запуск: node qa/browser/seesaw.mjs [url] [папка]
import { chromium } from 'playwright';
const URL = process.argv[2] ?? 'http://localhost:5199/';
const out = process.argv[3] ?? '.';
const b = await chromium.launch();
for (const tilt of [-1, 1]) {
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.goto(URL); await p.waitForTimeout(800);
  await p.mouse.click(422, 390 * 0.45); await p.waitForTimeout(300);
  await p.evaluate((tilt) => {
    const m = window.match;
    m.bag = [3]; m.newRound();
    const s = m.seesaws[0].body; s.setTransform(s.getPosition(), 0.32 * tilt);
  }, tilt);
  while ((await p.evaluate(() => window.match.phase)) !== 'play') await p.waitForTimeout(50);
  await p.keyboard.down('KeyD');
  for (let i = 1; i <= 4; i++) {
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${out}/качели-${tilt < 0 ? 'ближний-вверху' : 'ближний-внизу'}-${i}.png` });
  }
  await ctx.close();
}
await b.close();
