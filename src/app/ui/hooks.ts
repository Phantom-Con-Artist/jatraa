import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => { const { width, height } = entry!.contentRect; setSize({ width, height }); });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

/** Follows a drag wherever the pointer goes, from a pointerdown until release. */
export function follow(event: { currentTarget: Element; pointerId: number }, move: (event: PointerEvent) => void, end?: (event: PointerEvent) => void) {
  const target = event.currentTarget as HTMLElement;
  target.setPointerCapture(event.pointerId);
  const stop = (e: Event) => {
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', stop);
    target.removeEventListener('pointercancel', stop);
    end?.(e as PointerEvent);
  };
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', stop);
  target.addEventListener('pointercancel', stop);
}

/** Wheel events that may be stopped from scrolling. React cannot attach such listeners itself. */
export function useWheel(ref: React.RefObject<HTMLElement | null>, handler: (event: WheelEvent) => void) {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const listen = (event: WheelEvent) => latest.current(event);
    const element = ref.current!;
    element.addEventListener('wheel', listen, { passive: false });
    return () => element.removeEventListener('wheel', listen);
  }, [ref]);
}
