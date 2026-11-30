import { defineConfig } from 'vite';

export default defineConfig({
  server: { host: true },
  // three.js alone is ~600 kB minified; one chunk is fine for a single-page tool.
  build: { chunkSizeWarningLimit: 800 },
});
