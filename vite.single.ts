import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { copyFile } from 'node:fs/promises';

/**
 * The school build: one HTML file with every byte of JS inlined, so the game
 * runs from a USB stick, a downloads folder, or a phone with no server at all.
 */
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
  plugins: [
    viteSingleFile(),
    {
      name: 'school-copy',
      async closeBundle() {
        await copyFile('dist/index.html', 'BABA-YAGA.html');
      },
    },
  ],
});