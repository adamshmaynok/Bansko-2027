import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so dist/ works from any host or sub-folder (Netlify, GitHub Pages, itch.io).
  base: './',
  server: { port: 5180, strictPort: true },
  build: { chunkSizeWarningLimit: 1200 },
});
