import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isBuiltin, SourceMap } from 'node:module';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Loader, Message, Plugin, PluginBuild } from 'esbuild';
import type { Kept } from './kept.ts';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const RUNTIME = join(ROOT, 'src/film/web/component.tsx');

export interface Bundle {
  js: string;
  /** Where something in the bundle was written. */
  whereIs(line: number, column: number): string | null;
}
/** Told to whoever wrote the code, with the place. */
export class CodeError extends Error {}

const LOADERS: Record<string, Loader> = { '.ts': 'ts', '.tsx': 'tsx', '.js': 'jsx', '.jsx': 'jsx', '.mjs': 'jsx', '.css': 'css', '.json': 'json', '.txt': 'text', '.glsl': 'text', '.vert': 'text', '.frag': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.jpg': 'dataurl', '.jpeg': 'dataurl', '.webp': 'dataurl', '.gif': 'dataurl', '.avif': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl', '.otf': 'dataurl', '.wasm': 'dataurl' };
const loaderFor = (path: string, type = ''): Loader => LOADERS[extname(path.replace(/[?#].*$/, '')).toLowerCase()] ?? (type.includes('css') ? 'css' : type.includes('json') ? 'json' : 'jsx');

/** Code that is written in the film itself has no file. */
const plainly = (file: string): string => file.replace(/^(\w+:)*(?=code\.tsx$)/, '').replace(/^code\.tsx$/, 'code').replace(/^(web|jatraa):(?=https?:)/, '');
const explain = ({ text, location }: Message): string => {
  const missing = /^Could not resolve "(.+)"$/.exec(text)?.[1];
  const place = location ? `${plainly(location.file)}:${location.line}:${location.column + 1}` : '';
  return `${place ? `${place}: ` : ''}${missing ? (/^[./]/.test(missing) ? `there is no file ${missing}` : `"${missing}" could not be found`) : text}${location?.lineText ? `\n  ${location.lineText.trim().slice(0, 160)}` : ''}`;
};

/**
 * Turns a component of the film into one script for its page. React and Jatraa’s own module are there
 * already. Other packages come from node_modules in the film’s folder, or are fetched once and kept.
 */
export async function bundle({ code, file, plain = false, folder, kept, uses }: { code?: string; file?: string; /** A script that puts itself into the page, and no component. */ plain?: boolean; folder: string; kept: Kept; /** Told of each file of the film that it is made of. */ uses: (path: string) => void }): Promise<Bundle> {
  const { build } = await import('esbuild');
  const base = join(folder, 'code');
  const own: Plugin = {
    name: 'jatraa',
    setup(b: PluginBuild) {
      b.onResolve({ filter: /^jatraa:/ }, ({ path }) => ({ path, namespace: 'jatraa' }));
      b.onLoad({ filter: /^jatraa:entry$/, namespace: 'jatraa' }, () => ({ contents: plain ? `import ${JSON.stringify(resolve(folder, file!))};` : `import * as layer from ${JSON.stringify(file ? resolve(folder, file) : 'jatraa:code.tsx')};\nimport { mount } from ${JSON.stringify(RUNTIME)};\nmount(layer);`, resolveDir: existsSync(base) ? base : folder, loader: 'js' }));
      b.onLoad({ filter: /^jatraa:code\.tsx$/, namespace: 'jatraa' }, () => ({ contents: code ?? '', resolveDir: existsSync(base) ? base : folder, loader: 'tsx' }));
      // One React for all: the film's own when it has one, otherwise the one that comes with Jatraa.
      b.onResolve({ filter: /^(react|react-dom|scheduler)(\/.*)?$/ }, async ({ path, kind, pluginData }) => {
        if (pluginData === 'jatraa') return undefined;
        for (const resolveDir of [base, folder, ROOT]) { if (resolveDir !== ROOT && !existsSync(join(resolveDir, 'node_modules', 'react'))) continue; const found = await b.resolve(path, { resolveDir, kind, pluginData: 'jatraa' }); if (!found.errors.length) return found; }
        return undefined;
      });
      b.onResolve({ filter: /^(jatraa|remotion)$/ }, () => ({ path: RUNTIME }));
      b.onResolve({ filter: /^https?:\/\// }, ({ path }) => ({ path, namespace: 'web' }));
      b.onResolve({ filter: /.*/, namespace: 'web' }, ({ path, importer }) => (/^[./]/.test(path) ? { path: new URL(path, importer).href, namespace: 'web' } : undefined));
      b.onLoad({ filter: /.*/, namespace: 'web' }, async ({ path }) => {
        try {
          const got = await kept.get(path);
          if (got.status >= 400) return { errors: [{ text: `${path} answered ${got.status}` }] };
          return { contents: 'path' in got ? await readFile(got.path) : got.body, loader: loaderFor(path, got.type), resolveDir: folder };
        } catch (error) { return { errors: [{ text: `${path}: ${(error as Error).message}` }] }; }
      });
      b.onResolve({ filter: /^[^./]/ }, async ({ path, resolveDir, kind, namespace, pluginData }) => {
        if (pluginData === 'jatraa' || isAbsolute(path) || path.startsWith('jatraa:') || kind === 'url-token') return undefined;
        const found = resolveDir ? await b.resolve(path, { resolveDir, kind, pluginData: 'jatraa', namespace }) : null;
        if (found && !found.errors.length) return found;
        if (isBuiltin(path)) return { errors: [{ text: `"${path}" belongs to Node, and a page runs in a browser` }] };
        return { path: `https://esm.sh/${path}${path.includes('?') ? '&' : '?'}external=react,react-dom,remotion&target=es2022`, namespace: 'web' };
      });
      b.onLoad({ filter: /.*/, namespace: 'file' }, ({ path }) => { if (!path.includes('/node_modules/') && path.startsWith(resolve(folder))) uses(path); return undefined; });
    },
  };
  try {
    const { outputFiles } = await build({
      entryPoints: { code: 'jatraa:entry' }, plugins: [own], outdir: '/', write: false, bundle: true, format: 'iife', target: 'chrome150', jsx: 'automatic', sourcemap: 'external', minifySyntax: true, legalComments: 'none', logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}', global: 'globalThis' }, loader: LOADERS, absWorkingDir: folder, logLimit: 6,
    });
    const text = (ending: string) => outputFiles.find((f) => f.path.endsWith(ending))?.text ?? '';
    const css = text('.css');
    const lead = css ? `document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(css)} }));\n` : '';
    const map = new SourceMap(JSON.parse(text('.js.map') || '{"version":3,"sources":[],"mappings":""}') as ConstructorParameters<typeof SourceMap>[0]);
    return {
      js: lead + text('.js'),
      whereIs(line, column) {
        const entry = map.findEntry(line - 1 - (css ? 1 : 0), column - 1) as { originalSource?: string; originalLine?: number; originalColumn?: number };
        if (!entry.originalSource || entry.originalLine === undefined) return null;
        const source = plainly(entry.originalSource.replace(/^.*(?=(jatraa|web):)/, ''));
        // A fault in what a component uses says little. React itself is not where to look.
        if (source.includes('node_modules/') || resolve(folder, source).startsWith(join(ROOT, 'src'))) return null;
        return `${isAbsolute(source) ? relative(folder, source) : source}:${entry.originalLine + 1}:${(entry.originalColumn ?? 0) + 1}`;
      },
    };
  } catch (error) {
    const { errors } = error as { errors?: Message[] };
    if (!errors) throw error;
    throw new CodeError(errors.slice(0, 4).map(explain).join('\n'));
  }
}
