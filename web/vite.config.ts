import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  // the API runs separately in dev: `pnpm start` (PORT, 18097 by default)
  server: { host: true, proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 18097}` } },
  build: {
    // three.js alone is ~600 kB minified; one chunk is fine for a single-page tool.
    chunkSizeWarningLimit: 800,
    // the app, and the S Pen test page (issue #66) at /s-pen.html
    rollupOptions: { input: { main: page('index.html'), sPen: page('s-pen.html') } },
  },
});
