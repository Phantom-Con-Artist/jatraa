/** How sheets of small pictures are laid out: 32 moments of a clip on each, evenly spaced. The engine makes them and the timeline cuts them up. */
export const SHEET_HEIGHT = 90;
export const SHEET_COLUMNS = 8;
export const PER_SHEET = 32;
export const MOST_LEVEL = 12;
/** Milliseconds between two pictures. Every level has every second picture of the one below. */
export const stepOf = (level: number): number => 125 * 2 ** level;
/** The coarsest level whose pictures are at most this far apart. */
export const levelFor = (ms: number): number => Math.max(0, Math.min(MOST_LEVEL, Math.floor(Math.log2(ms / 125) + 1e-9)));
