import { useSyncExternalStore } from 'react';

/** An observable object. Components re-render only when the part they select changes. */
export function createStore<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  return {
    get: () => state,
    set(change: Partial<T>) { state = { ...state, ...change }; for (const listener of listeners) listener(); },
    subscribe,
    use: <U>(select: (state: T) => U): U => useSyncExternalStore(subscribe, () => select(state)),
  };
}
