import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// После сборки вписываем в dist/sw.js список всех файлов сборки (страница, скрипты, иконки, звуки)
// и версию — хеш их содержимого. Сервис-воркер кладёт весь список в кеш при установке, поэтому игра
// открывается без сети уже после первого захода; новая версия сборки даёт новый кеш.
function precacheList(): Plugin {
  return {
    name: 'precache-list',
    apply: 'build',
    closeBundle() {
      const dist = 'dist', files: string[] = [];
      const walk = (dir: string) => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p);
          else if (name !== 'sw.js' && name !== 'icon.svg') files.push(relative(dist, p).split('\\').join('/'));
        }
      };
      walk(dist);
      files.sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(dist, f)));
      const sw = join(dist, 'sw.js');
      const list = ['./', ...files.map((f) => './' + f)];
      writeFileSync(sw, readFileSync(sw, 'utf8')
        .replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12)))
        .replace('[] /* __PRECACHE__ */', JSON.stringify(list)));
    },
  };
}

// Относительные пути: сборка работает и на GitHub Pages (/car-duel/), и локально.
export default defineConfig({ base: './', plugins: [precacheList()] });
