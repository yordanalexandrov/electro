import { defineConfig } from 'vite';

export default defineConfig({
  // the API runs separately in dev: `pnpm start` (PORT, 18097 by default)
  server: { host: true, proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 18097}` } },
  // three.js alone is ~600 kB minified; one chunk is fine for a single-page tool.
  build: { chunkSizeWarningLimit: 800 },
});
