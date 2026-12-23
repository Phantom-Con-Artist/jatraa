import { spawn } from 'node:child_process';
import { existsSync, openSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Opens the app's window and leaves it running. If it is open already, that window shows the page. */
export async function launch(page?: string): Promise<void> {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  if (!existsSync(`${root}build/index.html`)) await import('../../scripts/build-ui.ts');
  // Outside Electron, its package is the path of the program.
  const electron = createRequire(import.meta.url)('electron') as unknown as string;
  const log = join(tmpdir(), `jatraa-${userInfo().username}.log`);
  const output = openSync(log, 'w');
  const app = spawn(electron, [root, ...(page ? [page] : [])], { detached: true, stdio: ['ignore', output, output] });
  const failed = await new Promise<boolean>((done) => {
    app.once('error', () => done(true));
    app.once('exit', (code) => done(code !== 0));
    setTimeout(() => done(false), 1500);
  });
  if (failed) throw new Error(`The window did not open.\n${readFileSync(log, 'utf8').trim()}`);
  app.unref();
}
