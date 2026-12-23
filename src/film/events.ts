import { isSpring } from './ease.ts';
import { isAnimated, walk, type Film, type Layer } from './format.ts';
import { unitTiming } from './scene.ts';

/** Something that begins or arrives, in film time. */
export interface Happening { T: number; layer: string; kind: 'enters' | 'leaves' | 'departs' | 'lands' | 'parts begin' | 'parts done'; what: string }

/** Everything that happens in a film, in order. Bent time inside groups is ignored. */
export function happenings(film: Film): Happening[] {
  const list: Happening[] = [];
  const starts = new Map<string | null, { at: number; end: number }>([[null, { at: 0, end: film.length }]]);
  for (const { layer, parent } of walk(film.layers)) {
    const outer = starts.get(parent?.id ?? null)!;
    const at = outer.at + (layer.at ?? 0);
    const end = Math.min(outer.end, layer.length === undefined ? outer.end : at + layer.length);
    starts.set(layer.id, { at, end });
    if (layer.type === 'sound' || layer.hidden) continue;
    const add = (T: number, kind: Happening['kind'], what = '') => { if (T >= -1 && T <= film.length + 1) list.push({ T: Number(T.toFixed(1)), layer: layer.id, kind, what }); };
    if (layer.type !== 'camera' && layer.type !== 'adjust') {
      if (layer.at) add(at, 'enters');
      if (layer.length !== undefined && end < film.length - 1) add(end, 'leaves');
    }
    const properties: Array<[string, unknown]> = [...Object.entries(layer), ...(layer.effects ?? []).flatMap((e) => Object.entries(e).map(([k, v]): [string, unknown] => [`${e.id ?? e.type}.${k}`, v]))];
    for (const [name, value] of properties) {
      if (!isAnimated(value) || !value.keys || value.keys.length < 2) continue;
      for (const [i, key] of value.keys.entries()) {
        const before = value.keys[i - 1];
        const changed = before && JSON.stringify(before.v) !== JSON.stringify(key.v);
        if (changed) add(at + key.t, 'lands', name);
        const after = value.keys[i + 1];
        if (after && JSON.stringify(after.v) !== JSON.stringify(key.v) && !changed) add(at + key.t, 'departs', name);
      }
    }
    for (const unit of layer.units ?? []) {
      const n = unit.by === 'child' ? layer.layers?.length ?? 1 : unit.by === 'copy' ? 5 : unit.by === 'line' ? String(layer.text ?? '').split('\n').length : unit.by === 'word' ? String(layer.text ?? '').split(/\s+/).length : [...String(layer.text ?? '').replace(/\s/g, '')].length;
      const timing = unitTiming(unit, Math.max(1, n), end - at);
      add(at + timing.at, 'parts begin', unit.by);
      add(at + timing.end, 'parts done', unit.by);
    }
  }
  return list.sort((a, b) => a.T - b.T);
}

/** Which eases a film uses to bring things in, and how often: sameness shows here. */
export function easesOf(film: Film): Map<string, number> {
  const count = new Map<string, number>();
  const visit = (value: unknown) => {
    if (isAnimated(value)) { for (const key of (value.keys ?? []).slice(1)) { const name = isSpring(key.ease) ? 'spring' : typeof key.ease === 'string' ? key.ease : key.ease ? 'own curve' : 'power2.inOut'; count.set(name, (count.get(name) ?? 0) + 1); } return; }
    if (Array.isArray(value)) value.forEach(visit); else if (typeof value === 'object' && value !== null) Object.values(value).forEach(visit);
  };
  const own = (layer: Layer) => { visit({ ...layer, layers: undefined, units: undefined }); for (const u of layer.units ?? []) { const name = typeof u.ease === 'string' ? u.ease : u.ease ? 'own curve' : 'settle'; count.set(name, (count.get(name) ?? 0) + 1); } };
  for (const { layer } of walk(film.layers)) own(layer);
  return count;
}
