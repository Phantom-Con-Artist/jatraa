import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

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

/** A drag that starts only once the pointer has really moved. Escape takes it back. */
export function drag(event: { currentTarget: Element; pointerId: number; clientX: number; clientY: number }, { move, end, click, cancel }: { move(dx: number, dy: number, event: PointerEvent): void; end?(): void; click?(event: PointerEvent): void; cancel?(): void }) {
  const { clientX, clientY, pointerId } = event;
  const { cursor } = getComputedStyle(event.currentTarget);
  const root = document.documentElement;
  let state: 'still' | 'moving' | 'over' = 'still';
  const moved = (e: PointerEvent) => {
    if (e.pointerId !== pointerId || state === 'over') return;
    const [dx, dy] = [e.clientX - clientX, e.clientY - clientY];
    if (state === 'still') {
      if (Math.hypot(dx, dy) < 3) return;
      state = 'moving';
      // What is dragged may be drawn anew on the way, so something that stays holds the pointer.
      root.setPointerCapture(pointerId);
      root.style.cursor = cursor;
    }
    move(dx, dy, e);
  };
  const stop = (e: PointerEvent) => {
    if (e.pointerId !== pointerId) return;
    const was = state;
    state = 'over';
    root.style.cursor = '';
    window.removeEventListener('pointermove', moved);
    window.removeEventListener('pointerup', stop);
    window.removeEventListener('pointercancel', stop);
    window.removeEventListener('keydown', escape, true);
    if (was === 'moving') { if (e.type === 'pointercancel') cancel?.(); else end?.(); } else if (was === 'still' && e.type === 'pointerup') click?.(e);
  };
  const escape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || state === 'over') return;
    e.preventDefault();
    e.stopPropagation();
    if (state === 'moving') cancel?.();
    state = 'over';
    root.style.cursor = '';
  };
  window.addEventListener('pointermove', moved);
  window.addEventListener('pointerup', stop);
  window.addEventListener('pointercancel', stop);
  window.addEventListener('keydown', escape, true);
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

/** Draws on a canvas in points of the window, sharp on every screen. */
export function useCanvas(ref: RefObject<HTMLCanvasElement | null>, width: number, height: number, draw: (context: CanvasRenderingContext2D) => void, when: unknown[]) {
  useLayoutEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context || !width) return;
    const dpr = window.devicePixelRatio;
    context.canvas.width = Math.round(width * dpr);
    context.canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(context);
  }, [width, height, ...when]);
}
