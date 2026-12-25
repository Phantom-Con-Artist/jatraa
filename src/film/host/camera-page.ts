import { check } from '../draw/check.ts';
import { expect, type Claimed } from '../draw/expect.ts';
import { colorsIn, energyOf, pictureColors } from '../draw/pixels.ts';
import { compared, drawn, look, shown, type LookParams } from '../draw/look.ts';
import { findCovers, seenAt, trackOf } from '../draw/measure.ts';
import { Projector, type PageThen } from '../draw/projector.ts';
import { valuesAt } from '../values.ts';
import type { Film } from '../format.ts';

async function dataUrl(canvas: OffscreenCanvas): Promise<string> {
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 })).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
}
/** Sizes are right once fonts and pictures are here. */
async function ready(T: number) { projector.gl.release(await projector.exact({ T, scale: 0.05, samples: 1 })); }

/** The hidden page that films for agents and for files. It asks its host for work, one piece at a time. */
export interface Work { id: number; what: string; params: any }
type Answer = Blob | Uint8Array | object;

const base = location.href.replace(/camera\.html.*$/, '');
const key = location.search.slice(1);
const projector = new Projector(new OffscreenCanvas(16, 16));
projector.assets.base = base;
projector.deep = true;
/** How many ms the frames for a file have taken since the film was loaded. */
let busy = 0;

const works: Record<string, (params: any) => Promise<Answer>> = {
  async load({ film }: { film: Film }) { projector.load(film); projector.waited = busy = 0; return { ok: true }; },
  async image({ T, width, type = 'image/png', quality = 0.92, ...rest }) { return (await drawn(projector, T, width, rest)).convertToBlob({ type, quality }); },
  async look(params: LookParams) { return (await look(projector, params)).convertToBlob({ type: params.type ?? 'image/webp', quality: 0.9 }); },
  /** The same moment before and after an edit. */
  async compare({ before, T, width = 516 }: { before: Film; T: number; width?: number }) {
    const { film } = projector.scene!;
    const now = await shown(projector, T, width, { samples: 1 });
    projector.load(before);
    const old = await shown(projector, T, width, { samples: 1 });
    projector.load(film);
    const { canvas, share } = compared(old, now, ['before', `after, ${(T / 1000).toFixed(3)} s`]);
    return { share, picture: await dataUrl(canvas) };
  },
  async seen({ T, parts, covers }: { T: number; parts?: boolean; covers?: boolean }) { await ready(T); const list = seenAt(projector, T, { parts }); if (covers) findCovers(projector, T, list); return list; },
  /** What is in pages at a moment. */
  async page({ T, layers, within }: { T: number; layers: string[]; within?: string }) { await ready(T); const all: PageThen[] = []; for (const id of layers) { const page = await projector.pageAt(T, id, within); if (page) all.push(page); } return all; },
  async tracks({ layers, times }: { layers: string[]; times: number[] }) { await ready(times[0] ?? 0); await projector.scout(times); return trackOf(projector, layers, times); },
  async check(params) { return check(projector, params); },
  async expect({ list }: { list: Claimed[] }) { return expect(projector, list); },
  async colors(params) { return colorsIn(projector, params); },
  async palette({ url, most }: { url: string; most?: number }) { return pictureColors(url.startsWith('/') || url.startsWith('http') ? url : base + url, most); },
  async energy(params) { return energyOf(projector, params); },
  async values({ T, layers }: { T: number; layers: string[] }) { return valuesAt(projector.scene!, T, layers); },
  /** One frame as raw bytes for the encoder. */
  async frame({ T, scale, samples, most, pixels, reveal, next, bare = pixels.startsWith('rgba') }: { T: number; scale: number; samples?: number; most?: number; reveal?: string; next?: number[]; pixels: 'yuv420p' | 'yuv420p10le' | 'rgba' | 'rgba64le'; bare?: boolean }) {
    const began = performance.now();
    const alpha = pixels.startsWith('rgba');
    const picture = await projector.exact({ T, scale, samples, most, bare, reveal, next });
    const bytes = alpha ? projector.read(picture, { deep: pixels === 'rgba64le', alpha }) : projector.readVideo(picture, pixels === 'yuv420p10le');
    projector.gl.release(picture);
    busy += performance.now() - began;
    return bytes;
  },
  /** What went wrong while drawing since the film was loaded. */
  async problems() { return { problems: Object.fromEntries([...projector.scene!.problems, ...projector.problems, ...projector.live.problems, ...[...projector.assets.problems].map(([key, why]) => [key.slice(0, 60), why] as const)]), remarks: Object.fromEntries(projector.live.remarks) }; },
  async rest() { projector.rest(); return {}; },
  /** What draws, how many MB it holds on the graphics card, from how many moments the latest frame was made, and which share of the time for frames went into waiting for the card. */
  async about() {
    const { gl } = projector.gl;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown', most: projector.gl.maxSize, held: Math.round(projector.held / 1e6), moments: projector.moments, waits: busy ? projector.waited / busy : 0 };
  },
};

async function hand(work: Work, answer: Answer | Error) {
  if (answer instanceof Error) { await fetch(`${base}failed-${key}/${work.id}`, { method: 'POST', body: answer.message }); return; }
  const binary = answer instanceof Blob || answer instanceof Uint8Array;
  await fetch(`${base}done-${key}/${work.id}`, { method: 'POST', body: answer instanceof Uint8Array ? new Blob([answer as BlobPart]) : binary ? (answer as Blob) : JSON.stringify(answer), headers: { 'content-type': answer instanceof Blob ? answer.type : binary ? 'application/octet-stream' : 'application/json' } });
}

/** After so many ms without work the page gives back what it holds on the graphics card. */
const PAUSE = 8000;

async function run() {
  let sending: Promise<void> = Promise.resolve();
  for (;;) {
    const pause = setTimeout(() => projector.rest(), PAUSE);
    const work = (await (await fetch(`${base}next-${key}`)).json()) as Work;
    clearTimeout(pause);
    let answer: Answer | Error;
    try {
      if (work.what !== 'frame' && work.what !== 'load') await projector.live.refresh(); // someone may have changed a file
      answer = await works[work.what]!(work.params);
      if (projector.gl.gl.isContextLost()) throw new Error('The graphics card stopped responding');
    } catch (error) { answer = error as Error; }
    // The next piece is drawn while this one is on its way, but no more than one waits.
    await sending;
    sending = hand(work, answer);
  }
}
void run().catch(() => close());
