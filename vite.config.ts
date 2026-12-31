import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
// @ts-expect-error plain JS module shared with the production server
import { relay } from './server/relay.mjs';
// @ts-expect-error plain JS module shared with the production server
import { createPush } from './server/push.mjs';
// @ts-expect-error plain JS module shared with the production server
import { policy } from './server/policy.mjs';

/** `STATIC=1 vite build` makes a copy for a plain file host such as GitHub Pages: no relay, no push, and the policy in the page because no headers can be set. */
const STATIC = process.env.STATIC === '1';

/** Lists every file the app needs to open, for the service worker. Its name changes with any of them, so a release is noticed. Lesson pictures are kept as they are seen. */
const files = (): Plugin => ({ name: 'files', apply: 'build', generateBundle(_, out) {
  const h = createHash('sha256'), list = Object.keys(out).filter((f) => f.startsWith('assets/') && !f.endsWith('.map')).sort(); for (const f of Object.keys(out).sort()) { const o = out[f]; h.update(f).update(o.type === 'chunk' ? o.code : o.source); }
  this.emitFile({ type: 'asset', fileName: 'files-sw.js', source: `self.RADAR_FILES = ${JSON.stringify({ v: h.digest('hex').slice(0, 12), files: ['./', ...list] })};\n` });
} });

export default defineConfig({
  base: './', // works at the root of a site and in a folder of one
  plugins: [react(), files(), { name: 'policy', apply: 'build', transformIndexHtml: () => (STATIC ? [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy.replace(/; frame-ancestors [^;]*/, '') }, injectTo: 'head-prepend' }] : []) }, { name: 'relay', configureServer(s) { s.middlewares.use('/relay', (q, r) => relay(q, r)); const push = createPush(); s.middlewares.use('/push/', (q, r) => push.handle(q, r)); } }],
  define: { __SERVER__: JSON.stringify(!STATIC), __VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version), __BUILT__: JSON.stringify(new Date().toISOString().slice(0, 16)) },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
