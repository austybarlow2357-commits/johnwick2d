import { defineConfig } from 'vitest/config';
import { cp } from 'node:fs/promises';

export default defineConfig({
  base: './',
  test: {
    // Only the sim's own tests — tests/ belongs to Playwright.
    include: ['src/**/*.test.ts'],
  },
  plugins: [
    {
      name: 'copy-unity-build',
      // THE JOB's WebGL build lives in public/unity; ship it next to the site.
      async closeBundle() {
        await cp('public/unity', 'dist/unity', { recursive: true });
      },
    },
  ],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
  },
  server: {
    port: 5173,
    open: false,
  },
});