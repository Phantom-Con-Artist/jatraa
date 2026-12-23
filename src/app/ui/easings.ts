export type Bezier = [x1: number, y1: number, x2: number, y2: number];

export const CSS_EASINGS: Record<string, Bezier> = {
  linear: [0, 0, 1, 1], ease: [0.25, 0.1, 0.25, 1], 'ease-in': [0.42, 0, 1, 1], 'ease-out': [0, 0, 0.58, 1], 'ease-in-out': [0.42, 0, 0.58, 1],
};

/** The curves GSAP names, as the closest cubic-bezier. */
export const NAMED_EASINGS: Record<string, Bezier> = {
  'sine.in': [0.12, 0, 0.39, 0], 'sine.out': [0.61, 1, 0.88, 1], 'sine.inOut': [0.37, 0, 0.63, 1],
  'power1.in': [0.11, 0, 0.5, 0], 'power1.out': [0.5, 1, 0.89, 1], 'power1.inOut': [0.45, 0, 0.55, 1],
  'power2.in': [0.32, 0, 0.67, 0], 'power2.out': [0.33, 1, 0.68, 1], 'power2.inOut': [0.65, 0, 0.35, 1],
  'power3.in': [0.5, 0, 0.75, 0], 'power3.out': [0.25, 1, 0.5, 1], 'power3.inOut': [0.76, 0, 0.24, 1],
  'power4.in': [0.64, 0, 0.78, 0], 'power4.out': [0.22, 1, 0.36, 1], 'power4.inOut': [0.83, 0, 0.17, 1],
  'expo.in': [0.7, 0, 0.84, 0], 'expo.out': [0.16, 1, 0.3, 1], 'expo.inOut': [0.87, 0, 0.13, 1],
  'circ.in': [0.55, 0, 1, 0.45], 'circ.out': [0, 0.55, 0.45, 1], 'circ.inOut': [0.85, 0, 0.15, 1],
  'back.in': [0.36, 0, 0.66, -0.56], 'back.out': [0.34, 1.56, 0.64, 1], 'back.inOut': [0.68, -0.6, 0.32, 1.6],
};

/** The curve behind an easing, or null when it takes more than one bezier to draw. */
export function bezierOf(easing: string): Bezier | null {
  const numbers = /^cubic-bezier\(([^)]*)\)$/.exec(easing.trim())?.[1]?.split(',').map(Number);
  if (numbers) return numbers.length === 4 && numbers.every(Number.isFinite) ? numbers as Bezier : null;
  return CSS_EASINGS[easing] ?? NAMED_EASINGS[easing] ?? null;
}

export const toCss = (bezier: Bezier): string => `cubic-bezier(${bezier.map((n) => Number(n.toFixed(2))).join(', ')})`;

/** The name of a curve, if it is a well-known one. */
export function nameOf(easing: string): string | null {
  if (easing in CSS_EASINGS || easing in NAMED_EASINGS) return easing;
  const bezier = bezierOf(easing);
  return bezier && (Object.entries({ ...CSS_EASINGS, ...NAMED_EASINGS }).find(([, b]) => toCss(b) === toCss(bezier))?.[0] ?? null);
}
