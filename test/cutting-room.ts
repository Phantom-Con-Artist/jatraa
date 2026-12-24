import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../src/programs.ts';
import { isTrack, type Film, type Layer } from '../src/film/format.ts';
import { openApp } from './window.ts';

/** The real app with a film that has been cut, for tests that edit it by hand. */

const seconds = (ms: number) => String(Number((ms / 1000).toFixed(3)));
/** How a clip comes or goes: in wipe 900. */
const way = (word: string, how: unknown) => { if (!how) return ''; const { type, length, ...more } = how as Record<string, unknown>; return ` ${[word, type, length, ...Object.entries(more).map(([k, v]) => `${k}=${JSON.stringify(v)}`)].filter((x) => x !== undefined).join(' ')}`; };
/** Tracks as text, times in seconds: V1: red 0–4 @2 | green 4–6 @1 ×2. The @ says where in its file a clip begins, and the × how fast it plays. */
export const written = (film: Film): string => film.layers.filter(isTrack).map((t) => `${t.id}: ${(t.layers as Layer[]).map((c) => `${c.id} ${seconds(c.at ?? 0)}–${seconds((c.at ?? 0) + c.length!)}${c.skip ? ` @${seconds(c.skip as number)}` : ''}${c.speed === undefined ? '' : typeof c.speed === 'number' ? ` ×${c.speed}` : ' ×ramp'}${way('in', c.transition)}${way('out', c.ending)}`).join(' | ')}`).join('\n');

/** Clips of one colour each, and a sound. The picture says which is seen, and no edit depends on more. */
export async function footage(dir: string): Promise<Record<string, string>> {
  const files = { red: join(dir, 'red.mp4'), green: join(dir, 'green.mp4'), blue: join(dir, 'blue.mp4'), tune: join(dir, 'tune.mp3'), photo: join(dir, 'photo.png') };
  const clip = (color: string, rate: number, length: number, file: string, sound: boolean) => run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=320x180:r=${rate}:d=${length}`, ...(sound ? ['-f', 'lavfi', '-i', `sine=f=330:d=${length}`, '-c:a', 'aac'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50', '-pix_fmt', 'yuv420p', file]);
  await Promise.all([
    clip('red', 30, 20, files.red, true), clip('0x00c000', 25, 10, files.green, true), clip('blue', 30, 12, files.blue, false),
    run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=20', files.tune]), run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=white:s=640x360', '-frames:v', '1', files.photo]),
  ]);
  return files;
}

export const START = [
  'V1: red 0–4 @2 | green 4–6 @1 | red2 6–9 @10 | photo 9–10 | red3 10–12 @16', 'V2: blue 7–8 @1',
  'A1: red_sound 0–4 @2 | green_sound 4–6 @1 | red2_sound 6–9 @10 | red3_sound 10–12 @16',
].join('\n');

export async function openCuttingRoom() {
  const app = await openApp();
  const { window } = app;
  const files = await footage(app.dir);
  await window.setViewport({ width: 1440, height: 900 });
  await app.shows('New film');
  await window.type('.begin input', 'Cut');
  await app.press('Create film');
  await app.until('the studio is there', () => document.querySelector('.studio.making .timeline'));
  const agent = await app.join('Editor');
  await agent.call('film', { open: 'Cut' });
  for (const file of Object.values(files)) await agent.call('media', { add: file });
  const said = await agent.call('edit', { what: 'A first cut', edits: [
    { clip: 'red', from: '2s', to: '6s' }, { clip: 'green', from: '1s', to: '3s' }, { clip: 'red', from: '10s', to: '13s' }, { clip: 'photo', length: '1s' }, { clip: 'red', from: '16s', to: '18s' },
    { clip: 'blue', from: '1s', to: '2s', at: '7s', how: 'top', on: 'V2' },
  ] });

  const saved = (): Film => JSON.parse(readFileSync(join(app.dir, 'films/Cut/film.json'), 'utf8')) as Film;
  /** Waits until the film on the disk has these tracks. */
  const becomes = async (tracks: string) => {
    let now = '';
    for (let tries = 0; tries < 80; tries++) {
      try { now = written(saved()); if (now === tracks) return; } catch { /* being written */ }
      await new Promise((done) => setTimeout(done, 50));
    }
    throw new Error(`The tracks are\n${now}\nand not\n${tracks}\n${app.problems.join('\n')}${await window.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).join('\n'))}`);
  };
  /** The start with some of its tracks changed. */
  const but = (changes: Record<string, string | null>) => {
    const tracks = new Map(START.split('\n').map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]));
    for (const [id, clips] of Object.entries(changes)) if (clips === null) tracks.delete(id); else tracks.set(id, clips);
    return ['V1', 'V2', 'V3', 'A1', 'A2'].flatMap((id) => (tracks.has(id) ? [`${id}: ${tracks.get(id)}`] : [])).join('\n');
  };
  const undo = async () => { await app.chord('Control', 'z'); await becomes(START); };
  /** Takes back whatever a test before this one has left behind. */
  const back = async () => {
    for (let tries = 0; tries < 8 && written(saved()) !== START; tries++) { await app.chord('Control', 'z'); await new Promise((done) => setTimeout(done, 600)); }
    await becomes(START);
    await window.keyboard.press('v');
    await nothing();
  };
  const perSecond = () => window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--px')) * 1000);
  const clip = (id: string) => `[data-clip="${id}"]`;
  /** Drags a point of something by seconds and by whole tracks, with keys held down. */
  const pull = async (selector: string, [across, down]: [number, number], by: number, { tracks = 0, keys = [], before }: { tracks?: number; keys?: string[]; /** While it is still held. */ before?: () => Promise<unknown> } = {}) => {
    const { x, y } = await app.spot(selector, across, down);
    const second = await perSecond();
    for (const key of keys) await window.keyboard.down(key as never);
    await window.mouse.move(x, y);
    await window.mouse.down();
    await window.mouse.move(x + by * second, y + tracks * 52, { steps: 5 });
    await before?.();
    await window.mouse.up();
    for (const key of keys) await window.keyboard.up(key as never);
  };
  /** Puts the playhead somewhere. */
  const goTo = async (at: number) => {
    const { x, y } = await app.spot('.ruler', 0, 0.7);
    const from = await window.evaluate(() => Number(getComputedStyle(document.querySelector('.tracks')!).getPropertyValue('--from')));
    await window.mouse.click(x + (at - from / 1000) * (await perSecond()), y);
  };
  const selected = () => window.evaluate(() => [...document.querySelectorAll<HTMLElement>('.clip[data-selected]')].map((c) => c.dataset.clip!).join());
  const chosen = (ids: string) => app.until(`${ids} is selected`, (wanted) => [...document.querySelectorAll<HTMLElement>('.clip[data-selected]')].map((c) => c.dataset.clip!).join() === wanted, ids);
  const pick = async (id: string, more = false) => { const { x, y } = await app.spot(clip(id), 0.5, 0.25); if (more) await window.keyboard.down('Shift'); await window.mouse.click(x, y); if (more) await window.keyboard.up('Shift'); };
  const nothing = async () => { await window.keyboard.press('Escape'); await window.keyboard.press('Escape'); await window.keyboard.press('Escape'); };
  /** The colour in the middle of the preview. */
  const colour = () => window.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.frame > canvas')!;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const picture = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
    picture.drawImage(canvas, 0, 0);
    const [r, g, b] = picture.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data as unknown as [number, number, number];
    return r > 200 && g > 200 && b > 200 ? 'white' : r > 180 && g < 90 && b < 90 ? 'red' : g > 120 && r < 90 && b < 90 ? 'green' : b > 180 && r < 90 && g < 90 ? 'blue' : r + g + b < 30 ? 'black' : `${r},${g},${b}`;
  });
  const shown = async (name: string) => { let now = ''; for (let tries = 0; tries < 60; tries++) { now = await colour(); if (now === name) return; await new Promise((done) => setTimeout(done, 50)); } throw new Error(`The preview shows ${now} and not ${name}`); };
  const close = async () => { await agent.leave(); await app.close(); };
  return { app, window, agent, files, said, saved, becomes, but, undo, back, perSecond, clip, pull, goTo, selected, chosen, pick, nothing, colour, shown, close };
}
