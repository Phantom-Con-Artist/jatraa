import type { Effect } from '../format.ts';

/**
 * Colour gradings for a whole film. Each is a list of ordinary effects for an adjust layer, so
 * every number can be changed afterwards; the layer's opacity says how much of it shows.
 */
export interface Look { about: string; /** What it suits. */ for: string; kind: 'natural' | 'film' | 'mood' | 'one colour' | 'graphic'; effects: Effect[]; /** The share that usually looks best. */ amount?: number }

const grade = (values: Record<string, unknown>): Effect => ({ type: 'grade', ...values });
const grain = (amount: number, size = 1.6): Effect => ({ type: 'grain', amount, size });
/** Lights that bend towards white softly instead of clipping, as on film. On linear light. */
const SOFT = [[0, 0], [0.18, 0.18], [0.45, 0.445], [0.75, 0.71], [1, 0.9]];
const SOFTER = [[0, 0], [0.18, 0.19], [0.4, 0.395], [0.7, 0.62], [1, 0.8]];

export const LOOKS: Record<string, Look> = {
  clean: { about: 'hardly there: a little more contrast and life', for: 'graphics, products, interfaces', kind: 'natural', effects: [grade({ contrast: 1.06, saturation: 1.05 })] },
  'soft day': { about: 'open shadows, gentle light, a touch of cream', for: 'people, homes, health', kind: 'natural', effects: [grade({ exposure: 0.24, contrast: 0.92, black: 0.005, highlightsHue: 40, highlightsColor: 0.22, saturation: 0.97, curve: SOFT })] },
  crisp: { about: 'cool whites and clear edges', for: 'technology, medicine, news', kind: 'natural', effects: [grade({ temperature: -10, contrast: 1.12, saturation: 0.98, highlightsHue: 210, highlightsColor: 0.15 }), { type: 'sharpen', amount: 0.35 }] },
  'golden hour': { about: 'late sun: warm lights that spill a little', for: 'travel, food, memories', kind: 'natural', amount: 0.85, effects: [grade({ temperature: 28, tint: 4, contrast: 1.05, shadowsHue: 265, shadowsColor: 0.1, highlightsHue: 38, highlightsColor: 0.5, saturation: 1.06, curve: SOFT }), { type: 'glow', radius: 70, strength: 0.18, threshold: 0.6, color: '#ffd9a0' }] },

  'warm print': { about: 'a cinema print: cream lights, blue in the shadows, soft whites', for: 'stories, brands with a past', kind: 'film', amount: 0.85, effects: [grade({ temperature: 9, contrast: 1.14, black: 0.004, shadowsHue: 212, shadowsColor: 0.16, highlightsHue: 40, highlightsColor: 0.45, saturation: 0.95, curve: SOFT }), grain(0.03)] },
  'teal and orange': { about: 'cool shadows against warm skin and light. Used a lot: have a reason', for: 'action, trailers', kind: 'film', amount: 0.7, effects: [grade({ contrast: 1.12, shadowsHue: 192, shadowsColor: 0.32, midtonesHue: 200, midtonesColor: 0.08, highlightsHue: 32, highlightsColor: 0.55, orangeSat: 1.12, greenSat: 0.75, curve: SOFT }), grain(0.02)] },
  'bleach bypass': { about: 'silver left in the film: hard, thin colours', for: 'war, sport, grit', kind: 'film', effects: [grade({ contrast: 1.38, saturation: 0.48, exposure: 0.08, highlightsHue: 205, highlightsColor: 0.12, curve: SOFT }), grain(0.05, 1.8)] },
  'cross process': { about: 'slide film in the wrong bath: green shadows, yellow lights', for: 'music, fashion, the nineties', kind: 'film', amount: 0.8, effects: [grade({ contrast: 1.26, shadowsHue: 165, shadowsColor: 0.3, highlightsHue: 58, highlightsColor: 0.7, saturation: 1.14, blueShift: -12, curve: SOFT }), grain(0.03)] },
  'faded album': { about: 'an old photograph: milky blacks, tired colours', for: 'memories, history', kind: 'film', effects: [grade({ exposure: 0.05, contrast: 0.82, black: 0.028, white: 0.92, temperature: 12, shadowsHue: 330, shadowsColor: 0.1, highlightsHue: 48, highlightsColor: 0.4, saturation: 0.72, curve: SOFTER }), grain(0.05, 2), { type: 'vignette', amount: 0.18, size: 0.8, softness: 0.8 }] },
  'three strip': { about: 'early colour film: reds, greens and blues that shout', for: 'musicals, sweets, humour', kind: 'film', amount: 0.85, effects: [grade({ contrast: 1.16, saturation: 1.22, redShift: -4, redSat: 1.18, greenShift: 10, greenLight: -0.03, aquaShift: 14, blueShift: 6, blueSat: 1.12, yellowSat: 1.1, curve: SOFT }), grain(0.02)] },

  'cool night': { about: 'blue darkness, lamps stay warm', for: 'cities, tension, calm endings', kind: 'mood', effects: [grade({ exposure: -0.35, temperature: -22, contrast: 1.14, shadowsHue: 222, shadowsColor: 0.35, highlightsHue: 40, highlightsColor: 0.3, saturation: 0.88 }), { type: 'vignette', amount: 0.25, size: 0.75, softness: 0.8 }] },
  'day for night': { about: 'daylight turned into moonlight', for: 'night scenes made from bright pictures', kind: 'mood', effects: [grade({ exposure: -1.5, temperature: -38, contrast: 1.12, saturation: 0.52, overallHue: 218, overallColor: 0.16 }), { type: 'vignette', amount: 0.35, size: 0.7, softness: 0.9 }] },
  neon: { about: 'magenta and cyan, lights that bleed', for: 'clubs, games, the future', kind: 'mood', amount: 0.85, effects: [grade({ contrast: 1.2, shadowsHue: 285, shadowsColor: 0.4, midtonesHue: 310, midtonesColor: 0.16, highlightsHue: 185, highlightsColor: 0.3, saturation: 1.24 }), { type: 'glow', radius: 60, strength: 0.4, threshold: 0.55 }] },
  desert: { about: 'white heat, dust, dry yellows', for: 'heat, exhaustion, adventure', kind: 'mood', amount: 0.9, effects: [grade({ exposure: 0.22, temperature: 30, contrast: 1.18, saturation: 0.72, yellowSat: 1.2, blueSat: 0.5, greenShift: -18, highlightsHue: 46, highlightsColor: 0.6, curve: SOFTER }), grain(0.04)] },
  forest: { about: 'deep greens, quiet light', for: 'nature, tea, slowness', kind: 'mood', effects: [grade({ exposure: -0.08, contrast: 1.08, greenShift: 12, greenSat: 0.86, greenLight: -0.035, yellowShift: 10, yellowSat: 0.82, shadowsHue: 160, shadowsColor: 0.16, highlightsHue: 52, highlightsColor: 0.25, saturation: 0.95, curve: SOFT })] },
  dread: { about: 'sick greens, hardly any light', for: 'thrillers, warnings', kind: 'mood', effects: [grade({ exposure: -0.35, contrast: 1.2, temperature: -8, tint: -18, saturation: 0.62, shadowsHue: 150, shadowsColor: 0.22 }), grain(0.05), { type: 'vignette', amount: 0.45, size: 0.65, softness: 0.8 }] },
  dream: { about: 'soft, light, everything glows', for: 'beauty, sleep, childhood', kind: 'mood', amount: 0.8, effects: [grade({ exposure: 0.18, contrast: 0.84, black: 0.012, saturation: 0.92, shadowsHue: 280, shadowsColor: 0.14, highlightsHue: 340, highlightsColor: 0.3, curve: SOFT }), { type: 'glow', radius: 90, strength: 0.35, threshold: 0.35 }] },

  noir: { about: 'black and white with deep blacks', for: 'crime, portraits, big words', kind: 'one colour', effects: [grade({ contrast: 1.36, saturation: 0, curve: SOFT }), grain(0.06, 1.8), { type: 'vignette', amount: 0.35, size: 0.7, softness: 0.8 }] },
  silver: { about: 'black and white, long soft greys', for: 'architecture, quiet portraits', kind: 'one colour', effects: [grade({ exposure: 0.16, contrast: 1.06, saturation: 0, curve: SOFT }), grain(0.03)] },
  sepia: { about: 'brown and cream', for: 'history, letters', kind: 'one colour', effects: [grade({ exposure: -0.1, contrast: 1.45, saturation: 0 }), { type: 'duotone', dark: '#140c07', light: '#f6e3c4', amount: 0.9 }, grain(0.05, 2)] },
  cyanotype: { about: 'Prussian blue on white paper', for: 'plans, botany, craft', kind: 'one colour', effects: [grade({ exposure: -0.15, contrast: 1.6, saturation: 0 }), { type: 'duotone', dark: '#08213f', light: '#f3f6f2', amount: 1 }, grain(0.04, 2.4)] },

  pastel: { about: 'light, milky, friendly', for: 'children, sweets, software', kind: 'graphic', effects: [grade({ exposure: 0.62, contrast: 0.78, black: 0.02, saturation: 0.84, curve: SOFT })] },
  poster: { about: 'flat and loud, like a printed sheet', for: 'illustration, sport, offers', kind: 'graphic', effects: [grade({ contrast: 1.32, saturation: 1.34 })] },
  'cheap video': { about: 'a tired cassette: colours slide apart', for: 'the eighties, jokes', kind: 'graphic', amount: 0.9, effects: [{ type: 'split', amount: 5 }, { type: 'streak', length: 7, angle: 0 }, grade({ contrast: 0.92, black: 0.02, saturation: 1.22, tint: 10, shadowsHue: 262, shadowsColor: 0.2 }), grain(0.09, 2.4)] },
};
