import { formatColor } from './color.ts';
import { formatPath } from './path.ts';
import type { Scene } from './scene.ts';

/** A worked-out value the way films write it. */
export function written(value: unknown): unknown {
  if (typeof value === 'number') return Number(value.toFixed(3));
  if (Array.isArray(value)) {
    if (value.length === 4 && value.every((v) => typeof v === 'number')) return formatColor(value as [number, number, number, number]);
    if (value.length && typeof value[0] === 'object' && value[0] !== null && 'pts' in value[0]) return formatPath(value as never);
    return value.map(written);
  }
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, written(v)]));
  return value;
}

/** What every property of some layers is at a moment. */
export function valuesAt(scene: Scene, T: number, ids: string[]): Record<string, Record<string, unknown>> {
  return Object.fromEntries(ids.flatMap((id) => {
    const place = scene.places.get(id);
    if (!place) return [];
    const read = (name: string) => { try { return written(scene.valueAt(place, name, T)); } catch (error) { return `(${(error as Error).message})`; } };
    const names = [...Object.keys(place.plan.still), ...place.plan.moving.map(([n]) => n)];
    const effects = place.plan.effects.flatMap((e) => [...Object.keys(e.still), ...e.moving.map(([n]) => n)].map((n) => `${e.id}.${n}`));
    return [[id, Object.fromEntries([...names, ...effects].map((n) => [n, read(n)]))]];
  }));
}
