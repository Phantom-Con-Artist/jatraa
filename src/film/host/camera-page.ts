import { Projector } from '../draw/projector.ts';
import type { Film } from '../format.ts';

/** The hidden page that films for agents and for files. It asks its host for work, one piece at a time. */
export interface Work { id: number; what: string; params: any }
type Answer = Blob | Uint8Array | object;

const base = location.href.replace(/camera\.html.*$/, '');
const projector = new Projector(new OffscreenCanvas(16, 16));
projector.assets.base = base;

/** A drawn moment as a canvas, for labels and for image files. */
async function shot({ T, width, samples, most, only, bare }: { T: number; width: number; samples?: number; most?: number; only?: string[]; bare?: boolean }): Promise<OffscreenCanvas> {
  const { film } = projector.scene!;
  const picture = await projector.exact({ T, scale: width / film.width, samples, most, only: only ? new Set(only) : null, bare });
  const bytes = projector.read(picture, { alpha: !!bare });
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(bytes.buffer as ArrayBuffer), picture.width, picture.height), 0, 0);
  projector.gl.release(picture);
  return canvas;
}

const works: Record<string, (params: any) => Promise<Answer>> = {
  async load({ film }: { film: Film }) { projector.load(film); return { ok: true }; },
  async image(params) { return (await shot(params)).convertToBlob({ type: params.type ?? 'image/png', quality: params.quality ?? 0.92 }); },
  /** One frame as raw bytes for the encoder. */
  async frame({ T, scale, samples, most, pixels, bare = pixels.startsWith('rgba') }: { T: number; scale: number; samples?: number; most?: number; pixels: 'yuv420p' | 'yuv420p10le' | 'rgba' | 'rgba64le'; bare?: boolean }) {
    const alpha = pixels.startsWith('rgba');
    const picture = await projector.exact({ T, scale, samples, most, bare });
    const bytes = alpha ? projector.read(picture, { deep: pixels === 'rgba64le', alpha }) : projector.readVideo(picture, pixels === 'yuv420p10le');
    projector.gl.release(picture);
    return bytes;
  },
  /** What went wrong while drawing since the film was loaded. */
  async problems() { return { problems: Object.fromEntries([...projector.scene!.problems, ...projector.problems, ...[...projector.assets.problems].map(([key, why]) => [key.slice(0, 60), why] as const)]) }; },
  async about() {
    const { gl } = projector.gl;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown', most: projector.gl.maxSize };
  },
};

async function run() {
  for (;;) {
    const work = (await (await fetch(`${base}next`)).json()) as Work;
    let answer: Answer;
    try {
      answer = await works[work.what]!(work.params);
      if (projector.gl.gl.isContextLost()) throw new Error('The graphics card stopped responding');
    } catch (error) {
      await fetch(`${base}failed/${work.id}`, { method: 'POST', body: (error as Error).message });
      continue;
    }
    const binary = answer instanceof Blob || answer instanceof Uint8Array;
    await fetch(`${base}done/${work.id}`, { method: 'POST', body: answer instanceof Uint8Array ? new Blob([answer as BlobPart]) : binary ? (answer as Blob) : JSON.stringify(answer), headers: { 'content-type': answer instanceof Blob ? answer.type : binary ? 'application/octet-stream' : 'application/json' } });
  }
}
void run().catch(() => close());
