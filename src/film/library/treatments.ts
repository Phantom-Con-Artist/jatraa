import type { Effect } from '../format.ts';

/**
 * Ready-made ways to work on a sound. Each is a list of ordinary effects, so that every number can be changed afterwards.
 * They change how a sound is, and hardly how loud it is, so that a mix stays as it was. Only what is far away gets quieter.
 */
export interface Treatment { about: string; /** What it suits. */ for: string; kind: 'voice' | 'music' | 'place' | 'device'; effects: Effect[] }

const eq = (values: Record<string, number>): Effect => ({ type: 'eq', ...values });
const press = (threshold: number, ratio: number, gain: number, more: Record<string, number> = {}): Effect => ({ type: 'compressor', threshold, ratio, gain, ...more });
const room = (seconds: number, amount: number, more: Record<string, number> = {}): Effect => ({ type: 'reverb', seconds, amount, ...more });
/** Both sides the same, as out of a single small loudspeaker. */
const ONE: Effect = { type: 'stereo', width: 0 };

export const TREATMENTS: Record<string, Treatment> = {
  'clear voice': { about: 'every word is understood: no rumble, less mud, a little closer', for: 'speech in most videos', kind: 'voice', effects: [eq({ cutLow: 80, lowMid: -2.5, lowMidAt: 320, lowMidWidth: 1.2, highMid: 3, highMidAt: 3600, highMidWidth: 1.4, high: 1.5, highAt: 10_000 }), { type: 'deesser', amount: 5 }, press(-26, 3, 7.5)] },
  'warm voice': { about: 'soft and near, without edges', for: 'stories, memories, calm films', kind: 'voice', effects: [eq({ cutLow: 65, low: 2.5, lowAt: 180, highMid: -1.5, highMidAt: 3000, high: -2, highAt: 9000 }), press(-26, 2.5, 6, { attack: 15, release: 220, knee: 14 }), { type: 'drive', amount: 6, mix: 0.3 }] },
  podcast: { about: 'even and close, as from a studio', for: 'conversations, interviews', kind: 'voice', effects: [{ type: 'gate', threshold: -52, amount: 9, release: 300 }, eq({ cutLow: 80, low: 2, lowAt: 130, lowMid: -3, lowMidAt: 380, highMid: 2.5, highMidAt: 4500, highMidWidth: 1.5, high: 2, highAt: 10_000 }), press(-30, 4, 12, { attack: 5, release: 110 }), { type: 'deesser', amount: 7 }, { type: 'limiter', ceiling: -2 }] },
  announcer: { about: 'big, dense and right in front', for: 'trailers, openings, advertising', kind: 'voice', effects: [eq({ cutLow: 60, low: 4, lowAt: 150, lowMid: -3, lowMidAt: 420, highMid: 3, highMidAt: 3200, high: 2.5, highAt: 9000 }), press(-32, 5, 14, { attack: 4, release: 90 }), { type: 'drive', amount: 9, mix: 0.35 }, { type: 'deesser', amount: 7 }, { type: 'limiter', ceiling: -2 }] },

  'under a voice': { about: 'leaves room where speech is', for: 'music behind someone who speaks', kind: 'music', effects: [eq({ lowMid: -1.5, lowMidAt: 300, highMid: -5, highMidAt: 2600, highMidWidth: 2, high: -1 }), { type: 'stereo', width: 1.2 }] },
  fuller: { about: 'more weight below and more air above', for: 'thin recordings, small music', kind: 'music', effects: [eq({ low: 3, lowAt: 95, lowMid: -1.5, lowMidAt: 380, high: 2.5, highAt: 8500 }), { type: 'drive', amount: 4, mix: 0.3 }] },
  glue: { about: 'what is heard together moves together', for: 'a track with music or many sounds', kind: 'music', effects: [press(-22, 2, 4, { attack: 30, release: 250, knee: 12 }), { type: 'limiter', ceiling: -1 }] },
  punch: { about: 'beats jump out', for: 'drums, electronic music', kind: 'music', effects: [eq({ low: 1.5, lowAt: 80, highMid: 1.5, highMidAt: 4000 }), press(-28, 4, 8.5, { attack: 28, release: 90, knee: 4 }), { type: 'limiter', ceiling: -1 }] },
  wide: { about: 'spreads to both sides', for: 'pads, atmospheres, music without a voice', kind: 'music', effects: [{ type: 'stereo', width: 1.6 }, eq({ high: 1.5, highAt: 9000 })] },

  'small room': { about: 'a living room', for: 'dry recordings and made sounds that should be in the picture', kind: 'place', effects: [room(0.45, 0.24, { size: 0.15, before: 3 })] },
  hall: { about: 'a big hall, and still clear', for: 'stages, speeches, single notes', kind: 'place', effects: [room(1.9, 0.26, { size: 0.7, before: 28 })] },
  cathedral: { about: 'high stone walls', for: 'choirs, awe, one word by itself', kind: 'place', effects: [eq({ cutLow: 110 }), room(5.5, 0.42, { size: 1, before: 45, tone: 0.4 })] },
  'next door': { about: 'behind a wall: hardly more than the low parts', for: 'neighbours, a party somewhere else', kind: 'place', effects: [eq({ cutHigh: 480, low: 3, lowAt: 160 }), room(0.7, 0.35, { tone: 0.1, before: 0, size: 0.3 })] },
  'far away': { about: 'more air than sound', for: 'calls across a valley, distant music', kind: 'place', effects: [eq({ cutLow: 260, cutHigh: 3600, highMid: -3, highMidAt: 2200 }), room(2.6, 0.55, { tone: 0.35, before: 0, size: 0.9 }), { type: 'limiter', ceiling: -1, gain: -3 }] },
  'under water': { about: 'dull and near', for: 'diving, fainting, being shut in', kind: 'place', effects: [eq({ cutHigh: 420, low: 4, lowAt: 200 }), room(1.2, 0.4, { tone: 0, before: 0, size: 0.4 })] },
  memory: { about: 'comes back from long ago', for: 'flashbacks, dreams', kind: 'place', effects: [eq({ cutLow: 180, high: -5, highAt: 5000 }), { type: 'echo', time: 420, repeat: 0.42, amount: 0.28, tone: 0.3, sides: true } as Effect, room(3.8, 0.38, { size: 0.9, tone: 0.45, before: 30 })] },

  telephone: { about: 'narrow, as over a line', for: 'calls', kind: 'device', effects: [eq({ cutLow: 320, cutHigh: 3300, highMid: 3, highMidAt: 1700, highMidWidth: 1.5 }), press(-30, 5, 14), { type: 'drive', amount: 8, mix: 0.4 }, ONE] },
  radio: { about: 'a small old radio', for: 'kitchens, news of another time', kind: 'device', effects: [eq({ cutLow: 300, cutHigh: 4800, lowMid: 3, lowMidAt: 900, highMid: 3, highMidAt: 2600 }), press(-28, 4, 10.5), { type: 'drive', amount: 13, mix: 0.6 }, ONE] },
  megaphone: { about: 'shouted through a horn', for: 'demonstrations, film sets, station halls', kind: 'device', effects: [eq({ cutLow: 520, cutHigh: 3400, highMid: 7, highMidAt: 1800, highMidWidth: 1 }), { type: 'drive', amount: 22 }, ONE, { type: 'echo', time: 170, repeat: 0.2, amount: 0.14, tone: 0.3 }] },
  'walkie-talkie': { about: 'pressed, broken, urgent', for: 'police, space, the woods', kind: 'device', effects: [eq({ cutLow: 480, cutHigh: 2700, highMid: 5, highMidAt: 1500 }), press(-36, 10, 13, { attack: 1, release: 60 }), { type: 'drive', amount: 22 }, ONE] },
  'old record': { about: 'thin and a little worn', for: 'history, nostalgia', kind: 'device', effects: [eq({ cutLow: 170, cutHigh: 5200, lowMid: 3, lowMidAt: 750, highMid: 1.5, highMidAt: 2400 }), { type: 'drive', amount: 10, mix: 0.45 }, ONE] },
  headphones: { about: 'only the high parts leak out of someone else’s', for: 'trains, waiting rooms', kind: 'device', effects: [eq({ cutLow: 1500, cutHigh: 9000 }), room(0.4, 0.3, { size: 0.2, tone: 0.6 }), { type: 'limiter', ceiling: -1, gain: 5 }] },
};

export const TREATMENT_KINDS: Array<[kind: Treatment['kind'], title: string]> = [['voice', 'Voices'], ['music', 'Music'], ['place', 'Places'], ['device', 'Out of a device']];

/** What takes noise and hum away belongs to the recording, and stays whatever else is done. */
export const CLEANING: ReadonlySet<string> = new Set(['denoise', 'dehum']);
/** The effects of a sound with a treatment in place of the one before. With an amount below 1 only so much of it is heard. */
export function treated(now: readonly Effect[], name: string | null, amount = 1): Effect[] {
  const own = name === null ? [] : structuredClone(TREATMENTS[name]!.effects);
  return [...now.filter((e) => CLEANING.has(e.type)), ...own.map((e) => (amount < 1 ? { ...e, mix: Number((amount * share(e)).toFixed(3)) } : e))];
}
const share = (e: Effect): number => (typeof e.mix === 'number' ? e.mix : 1);
const bare = ({ mix: _, id: _i, ...values }: Effect): string => JSON.stringify(Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1)));
/** Which treatment a sound has, and how much of it. Null when it has none, or when someone has changed its numbers. */
export function treatmentOf(effects: readonly Effect[] = []): { name: string; amount: number } | null {
  const own = effects.filter((e) => !CLEANING.has(e.type));
  for (const [name, { effects: usual }] of Object.entries(TREATMENTS)) {
    if (own.length !== usual.length || own.some((e, i) => bare(e) !== bare(usual[i]!))) continue;
    const amount = share(own[0]!) / share(usual[0]!);
    if (own.every((e, i) => Math.abs(share(e) / share(usual[i]!) - amount) < 0.01)) return { name, amount: Number(amount.toFixed(2)) };
  }
  return null;
}
