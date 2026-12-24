import { mainColors, lightOf, type Shade } from '../palette.ts';
import { drawn, type Region } from './look.ts';
import type { Projector } from './projector.ts';
import { scopesOf, type Levels } from './scopes.ts';

export interface Colors { main: Shade[]; points: Array<{ at: [number, number]; color: string }>; light: { mean: number; dark: number; bright: number }; crushed: number; blown: number; levels: Levels }

const hex = (d: ArrayLike<number>, i: number) => `#${[0, 1, 2].map((c) => d[i + c]!.toString(16).padStart(2, '0')).join('')}`;

/** The colours of a frame or a part of it: the main ones, those at given points, and how light it is. */
export async function colorsIn(projector: Projector, { T, points = [], region, most = 6 }: { T: number; points?: Array<[number, number]>; region?: Region; most?: number }): Promise<Colors> {
  const { film } = projector.scene!;
  const width = points.length ? film.width : Math.min(film.width, 480);
  const canvas = await drawn(projector, T, width, { samples: 1 });
  const k = canvas.width / film.width;
  const ctx = canvas.getContext('2d')!;
  const cut = region ? [Math.round((region[0] + film.width / 2) * k), Math.round((region[1] + film.height / 2) * k), Math.max(1, Math.round(region[2] * k)), Math.max(1, Math.round(region[3] * k))] : [0, 0, canvas.width, canvas.height];
  const { data } = ctx.getImageData(cut[0]!, cut[1]!, cut[2]!, cut[3]!);
  const steps = new Uint32Array(101);
  let [sum, n] = [0, 0];
  const jump = Math.max(1, Math.floor(data.length / 4 / 60_000)) * 4;
  for (let i = 0; i < data.length; i += jump) { const l = lightOf(data[i]!, data[i + 1]!, data[i + 2]!); sum += l; n++; steps[Math.round(l * 100)]!++; }
  const share = (p: number) => { let c = 0; for (let i = 0; i <= 100; i++) { c += steps[i]!; if (c >= n * p) return i / 100; } return 1; };
  return {
    main: mainColors(data, most),
    points: points.map(([x, y]) => { const p = ctx.getImageData(Math.max(0, Math.min(canvas.width - 1, Math.floor((x + film.width / 2) * k))), Math.max(0, Math.min(canvas.height - 1, Math.floor((y + film.height / 2) * k))), 1, 1).data; return { at: [x, y], color: hex(p, 0) }; }),
    light: { mean: Number((sum / n).toFixed(3)), dark: share(0.02), bright: share(0.98) },
    crushed: Number((steps[0]! / n).toFixed(3)), blown: Number((steps[100]! / n).toFixed(3)),
    levels: scopesOf(data, cut[2]!, cut[3]!).levels,
  };
}

/** The main colours of a picture file. */
export async function pictureColors(url: string, most = 6): Promise<Shade[]> {
  const picture = await createImageBitmap(await (await fetch(url)).blob(), { resizeWidth: 240, resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(picture, 0, 0);
  return mainColors(ctx.getImageData(0, 0, canvas.width, canvas.height).data, most);
}

/** How much the picture changes from frame to frame, 0 to 1: where it stands still, and where it jumps. */
export async function energyOf(projector: Projector, { from, to }: { from: number; to: number }): Promise<{ at: number[]; change: number[] }> {
  const { film } = projector.scene!;
  const frame = 1000 / film.fps;
  const step = Math.max(1, Math.ceil((to - from) / frame / 900)) * frame;
  const [at, change]: [number[], number[]] = [[], []];
  let before: Uint8ClampedArray | null = null;
  for (let T = Math.round(from / frame) * frame; T < Math.min(to, film.length) - 0.01; T += step) {
    const canvas = await drawn(projector, T, 128, { samples: 1 });
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    if (before) {
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += Math.abs(data[i]! - before[i]!) * 0.3 + Math.abs(data[i + 1]! - before[i + 1]!) * 0.59 + Math.abs(data[i + 2]! - before[i + 2]!) * 0.11;
      at.push(Number(T.toFixed(1)));
      change.push(Number((sum / (data.length / 4) / 255).toFixed(4)));
    }
    before = data;
  }
  return { at, change };
}
