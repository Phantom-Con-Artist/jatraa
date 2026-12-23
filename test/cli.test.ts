import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { folder } from './helpers.ts';

const cwd = fileURLToPath(new URL('./pages', import.meta.url));
const jatraa = (...args: string[]) => new Promise<{ code: number; out: string; err: string }>((done) => {
  execFile(process.execPath, ['../../src/cli.ts', ...args], { cwd }, (error, out, err) => done({ code: Number(error?.code ?? 0), out, err }));
});

test('motion can be described and looked at from the command line', async () => {
  const image = join(folder(), 'new/sheet.png');
  const [described, sheet] = await Promise.all([
    jatraa('describe', 'click.html', '--to', '1500', '--click', '#open@500'),
    jatraa('sheet', 'three.html', '--at', '0,500,1000.5', '--out', image),
  ]);
  assert.match(described.out, /#panel .*opacity 0 → 1/);
  assert.equal(sheet.out.trim(), image, sheet.err);
  assert.equal(readFileSync(image).subarray(1, 4).toString(), 'PNG');
});

test('mistakes are told in one plain line', async () => {
  const [file, time, nothing] = await Promise.all([jatraa('describe', 'missing.html'), jatraa('describe', 'three.html', '--to', 'soon'), jatraa()]);
  assert.deepEqual([file.code, file.err], [1, 'jatraa: There is no file at missing.html\n']);
  assert.deepEqual([time.code, time.err], [1, 'jatraa: to must be a number, not "soon"\n']);
  assert.equal(nothing.code, 1);
  assert.match(nothing.out, /^jatraa app \[page\]/);
});
