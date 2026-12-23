import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** Bundles the app's window into build/. */
const ui = fileURLToPath(new URL('../src/app/ui/', import.meta.url));
const out = fileURLToPath(new URL('../build/', import.meta.url));

await mkdir(out, { recursive: true });
await build({
  entryPoints: [{ in: `${ui}main.tsx`, out: 'ui' }, { in: `${ui}style.css`, out: 'ui' }],
  outdir: out,
  bundle: true,
  minify: true,
  sourcemap: 'linked',
  target: 'chrome140',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'file', '.woff': 'empty' },
  assetNames: 'fonts/[name]',
});
await copyFile(`${ui}index.html`, `${out}index.html`);
