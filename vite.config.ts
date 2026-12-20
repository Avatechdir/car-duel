import { defineConfig } from 'vite';

// Относительные пути: сборка работает и на GitHub Pages (/car-duel/), и локально.
export default defineConfig({ base: './' });
