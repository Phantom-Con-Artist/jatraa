#!/usr/bin/env node
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { pageAddress } from './address.ts';
import { BrowserCapture, launchBrowser } from './browser.ts';
import { describe } from './describe.ts';
import { contactSheet, keyTimes } from './sheet.ts';
import { toUs } from './timeline.ts';

const USAGE = `jatraa app [page]
jatraa describe <page> [--from ms] [--to ms] [--json]
jatraa sheet <page> [--from ms] [--to ms] [--at ms,ms,...] [--selector css] [--trail] [--out file.png]
jatraa connect [agent]
jatraa mcp [pages]

app opens the window that you share with your agents, and mcp is what agents connect to:
to make films, or with "pages" to inspect the animation of web pages. connect prints what to paste
for your agent: claude, codex, cursor, vscode, gemini, opencode, desktop, zed or other.
<page> is a web address or an HTML file. describe and sheet also take:
  --click <selector>@<ms>   click during the recording
  --fps <n>  --width <px>  --height <px>`;

process.on('uncaughtException', (error) => {
  console.error(`jatraa: ${error.message}`);
  process.exit(1);
});

const { values, positionals: [command, target] } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string', default: '0' }, to: { type: 'string', default: '3000' }, at: { type: 'string' },
    json: { type: 'boolean' }, selector: { type: 'string' }, trail: { type: 'boolean' }, out: { type: 'string', default: 'out/sheet.png' },
    click: { type: 'string', multiple: true }, fps: { type: 'string', default: '60' }, width: { type: 'string', default: '1280' }, height: { type: 'string', default: '720' },
    help: { type: 'boolean' },
  },
});

const number = (value: string, name: string) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a number, not "${value}"`);
  return n;
};

/** Tells about Chrome's first download: counting up on a terminal, once anywhere else. */
let shown: number | undefined;
const downloading = (fraction: number) => {
  const percent = Math.round(fraction * 100);
  if (percent === shown || (shown !== undefined && !process.stderr.isTTY)) return;
  shown = percent;
  if (process.stderr.isTTY) process.stderr.write(`\rDownloading Chrome for the first time, ${percent}%${percent === 100 ? '\n' : ''}`);
  else console.error('Downloading Chrome for the first time. This can take a few minutes.');
};

if (command === 'mcp') {
  await (await import('./mcp.ts')).serve(target === 'pages' ? 'pages' : 'film');
} else if (command === 'connect' && !values.help) {
  const { clients } = await import('./connect.ts');
  const packed = process.versions.electron !== undefined;
  const all = clients({ command: packed ? process.execPath : 'node', args: [fileURLToPath(import.meta.url), 'mcp'], env: packed ? { ELECTRON_RUN_AS_NODE: '1' } : {} }, { windows: process.platform === 'win32' });
  const one = all.find((c) => c.id === target);
  if (target && !one) throw new Error(`There is no agent "${target}" here. There are ${all.map((c) => c.id).join(', ')}`);
  // For one agent, only what is to be pasted goes to the output, so that it can be passed on.
  if (one) { console.error(`${one.name}: ${one.where}\n`); console.log(one.text); } else console.log(all.map((c) => `${c.name}: ${c.where}\n\n${c.text}`).join('\n\n\n'));
} else if (command === 'app' && !values.help) {
  await (await import('./app/launch.ts')).launch(target && pageAddress(target));
} else if ((command === 'describe' || command === 'sheet') && target && !values.help) {
  const url = pageAddress(target);
  const options = { fps: number(values.fps, 'fps'), width: number(values.width, 'width'), height: number(values.height, 'height') };
  const browser = await launchBrowser(downloading);
  try {
    const capture = await BrowserCapture.open(url, options, browser);
    for (const click of values.click ?? []) {
      const split = click.lastIndexOf('@');
      if (split < 1) throw new Error('--click looks like "#button@500"');
      await capture.act({ type: 'click', selector: click.slice(0, split) }, toUs(number(click.slice(split + 1), 'click time')));
    }
    const record = () => capture.record(toUs(number(values.from, 'from')), toUs(number(values.to, 'to')));
    if (command === 'describe') {
      const timeline = await record();
      console.log(values.json ? JSON.stringify(timeline, null, 2) : describe(timeline));
    } else {
      const times = values.at ? values.at.split(',').map((t) => toUs(number(t, 'at'))).sort((a, b) => a - b) : keyTimes(await record());
      const image = await contactSheet(capture, times, { selector: values.selector, trail: values.trail });
      await mkdir(dirname(resolve(values.out)), { recursive: true });
      await writeFile(values.out, image);
      console.log(resolve(values.out));
    }
  } finally {
    await browser.close();
  }
} else {
  console.log(USAGE);
  if (!values.help) process.exitCode = 1;
}
