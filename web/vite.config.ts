import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { CHECKS } from '@electro/shared';
import { buildGuide } from './src/guide/build.ts';

const GUIDE_DIR = fileURLToPath(new URL('../docs/guide/', import.meta.url));
const GLOSSARY = fileURLToPath(new URL('../GLOSSARY.md', import.meta.url));

/** `virtual:guide`: the Ръководство as HTML, built from docs/guide/*.md, the catalog of Проверки and GLOSSARY.md (spec #27, §15 т. 5–6). */
function guide(): Plugin {
  const id = 'virtual:guide', resolved = '\0' + id;
  const isSource = (f: string) => f === GLOSSARY || (f.startsWith(GUIDE_DIR) && f.endsWith('.md'));
  return {
    name: 'electro-guide',
    resolveId: (s) => (s === id ? resolved : undefined),
    load(s) {
      if (s !== resolved) return;
      const files = readdirSync(GUIDE_DIR).filter((f) => f.endsWith('.md')).map((file) => ({ file, md: readFileSync(GUIDE_DIR + file, 'utf8') }));
      for (const f of files) this.addWatchFile(GUIDE_DIR + f.file);
      this.addWatchFile(GLOSSARY);
      return 'export default ' + JSON.stringify(buildGuide(files, readFileSync(GLOSSARY, 'utf8'), CHECKS));
    },
    configureServer(server) {
      server.watcher.add([GUIDE_DIR, GLOSSARY]);
      const reload = (f: string) => {
        if (!isSource(f)) return;
        const m = server.moduleGraph.getModuleById(resolved);
        if (m) server.moduleGraph.invalidateModule(m);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('change', reload).on('add', reload).on('unlink', reload);
    },
  };
}

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  plugins: [guide()],
  // the API runs separately in dev: `pnpm start` (PORT, 18097 by default)
  server: { host: true, proxy: { '/api': `http://127.0.0.1:${process.env.PORT || 18097}` } },
  // two three.js: 0.128 here and a newer one in viz/. Pre-bundled for dev they would be told apart by name only and
  // become one, so they, and whatever imports them, are left as they are; the build has no such step
  optimizeDeps: { exclude: ['three', 'three-gpu-pathtracer', 'three-mesh-bvh'] },
  build: {
    // three.js alone is ~600 kB minified; one chunk is fine for a single-page tool.
    chunkSizeWarningLimit: 800,
    // the app, and the S Pen test page (issue #66) at /s-pen.html
    rollupOptions: { input: { main: page('index.html'), sPen: page('s-pen.html') } },
  },
});
