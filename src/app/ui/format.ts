/** Time in milliseconds, with as many decimals as it needs. */
export const ms = (us: number, digits = 3): string => String(Number((us / 1000).toFixed(digits)));

/** Reads "895.123", "1.2s", "895ms" or "895123us" as microseconds. */
export function parseTime(text: string): number | null {
  const match = /^\s*([\d.]+)\s*(us|µs|ms|s)?\s*$/.exec(text);
  const value = Number(match?.[1]);
  if (!match || !Number.isFinite(value)) return null;
  return Math.round(value * ({ us: 1, 'µs': 1, s: 1e6 }[match[2] ?? 'ms'] ?? 1000));
}

/** "#bars > div:nth-of-type(2)" becomes "#bars div 2". */
export function shortName(selector: string): string {
  const parts = selector.split(' > ').map((p) => p.replace(/:nth-of-type\((\d+)\)/g, ' $1'));
  return parts.length > 2 ? `${parts[0]} … ${parts.at(-1)}` : parts.join(' ');
}

/** A page address as a person would write it. */
export function prettyAddress(url: string): string {
  return url.startsWith('file://') ? decodeURI(url.slice(7)) : url.replace(/\/$/, '');
}

/** The same with the start of a long path left out, since its end says which file it is. */
export function shortAddress(url: string, longest = 54): string {
  const full = prettyAddress(url);
  if (!url.startsWith('file://') || full.length <= longest) return full;
  const parts = full.split('/');
  let short = parts.pop()!;
  while (parts.length && short.length + parts.at(-1)!.length + 3 <= longest) short = `${parts.pop()}/${short}`;
  return `…/${short}`;
}

export const ago = (at: number): string => {
  const minutes = Math.floor((Date.now() - at) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  return new Date(at).toLocaleString(undefined, minutes < 1440 ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' });
};
