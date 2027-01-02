import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so it works from any folder of a static host.
  base: './',
  build: { rollupOptions: { input: ['index.html', 'connection.html'] } },
});
