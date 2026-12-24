import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildOptions } from 'esbuild';
import { FONTS } from '../src/film/fonts.ts';

/** Bundles the app's window, the page that films, what live pages need, and the fonts into build/. */
const root = fileURLToPath(new URL('../', import.meta.url));
const ui = join(root, 'src/app/ui/');
const out = join(root, 'build/');

await mkdir(join(out, 'film-fonts'), { recursive: true });
const common: BuildOptions = {
  outdir: out,
  bundle: true,
  minify: true,
  sourcemap: 'linked',
  target: 'chrome140',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  loader: { '.woff2': 'file', '.woff': 'empty' },
  assetNames: 'fonts/[name]',
};

/** One style sheet with every film font under its plain name. The files are copied next to it. */
async function fonts() {
  const sheets = await Promise.all(FONTS.map(async ({ family, from }) => {
    const folder = join(root, 'node_modules', from);
    const files = await readdir(folder);
    const wanted = from.startsWith('@fontsource-variable/')
      ? [files.includes('standard.css') ? 'standard' : 'index', files.includes('standard-italic.css') ? 'standard-italic' : 'wght-italic']
      : ['index', '500', '600', '700', '400-italic'];
    const css = await Promise.all(wanted.filter((name) => files.includes(`${name}.css`)).map((name) => readFile(join(folder, `${name}.css`), 'utf8')));
    const copies: Promise<void>[] = [];
    const text = css.join('\n')
      .replace(/font-family: '[^']+'/g, `font-family: '${family}'`)
      .replace(/font-display: swap/g, 'font-display: block')
      .replace(/,\s*url\([^)]+\.woff\)\s*format\('woff'\)/g, '')
      .replace(/url\(\.\/files\/([^)]+)\)/g, (_, file: string) => { copies.push(copyFile(join(folder, 'files', file), join(out, 'film-fonts', file))); return `url(film-fonts/${basename(file)})`; });
    await Promise.all(copies);
    const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map((name) => join(folder, name)).find(existsSync);
    if (license) await copyFile(license, join(out, 'film-fonts', `${family.replace(/ /g, '-')}-LICENSE.txt`));
    return text;
  }));
  await writeFile(join(out, 'film-fonts.css'), sheets.join('\n').replace(/\n{2,}/g, '\n'));
}

await Promise.all([
  build({ ...common, entryPoints: [{ in: `${ui}main.tsx`, out: 'ui' }, { in: `${ui}style.css`, out: 'ui' }] }),
  build({ ...common, entryPoints: [{ in: join(root, 'src/film/host/camera-page.ts'), out: 'camera' }] }),
  build({ ...common, entryPoints: ['stage', 'page', 'keeper'].map((name) => ({ in: join(root, `src/film/web/${name}.ts`), out: `web/${name}` })), format: 'iife', sourcemap: false }),
  fonts(),
  copyFile(`${ui}index.html`, `${out}index.html`),
  copyFile(join(root, 'src/film/host/camera.html'), `${out}camera.html`),
]);
