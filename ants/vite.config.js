import { defineConfig } from 'vite';
// Relative base so the built site works from any path (GitHub Pages, artifact hosting, file servers).
export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, outDir: 'dist' },
  server: { host: true },
});
