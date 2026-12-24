/** Loudness as faders, meters and lines show it. */

/** The least and the most that a fader can be set to, in dB. At the least nothing is heard at all. */
export const [SILENT, MOST] = [-80, 12];
/** Where a loudness lies between the bottom and the top of a fader, from 0 to 1. Around 0 dB there is most room, as that is where it matters. */
export const placeOf = (db: number): number => (db <= SILENT + 1 ? 0 : Math.min(1, 10 ** ((db - MOST) / 60)));
export const loudAt = (place: number): number => (place < 0.03 ? SILENT : Math.min(MOST, MOST + 60 * Math.log10(place)));
/** Where a level lies on a meter. Its top is the loudest a file can hold. */
export const heightOf = (level: number): number => (level <= 0.0005 ? 0 : Math.min(1, level ** (20 / 45)));
export const inDb = (level: number): number => 20 * Math.log10(Math.max(1e-6, level));
/** −3.5, or −∞ where nothing is heard. */
export const written = (db: number, digits = 1): string => (db <= SILENT + 1 ? '−∞' : `${db > 0.04 ? '+' : db < -0.04 ? '−' : ''}${Math.abs(db).toFixed(digits)}`);
/** To a tenth of a dB, and to 0 when that is close. */
export const tidyDb = (db: number): number => (Math.abs(db) < 0.25 ? 0 : Number(db.toFixed(1)));
