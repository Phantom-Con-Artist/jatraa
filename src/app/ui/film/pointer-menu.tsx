import { useLayoutEffect, useRef } from 'react';
import { ClipItems, TrackItems } from './clips.tsx';
import { FileItems } from './files.tsx';
import { JointItems } from './joints.tsx';
import { view } from './store.ts';

/** What can be done with what was clicked with the other button. */
export function PointerMenu() {
  const menu = view.use((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box || !menu) return;
    box.showPopover();
    const { width, height } = box.getBoundingClientRect();
    box.style.left = `${Math.max(4, Math.min(menu.x, innerWidth - width - 6))}px`;
    box.style.top = `${Math.max(4, menu.y + height > innerHeight - 6 ? menu.y - height : menu.y)}px`;
    // A popover that closes by itself would do so when the button that opened it is let go.
    const close = () => view.set({ menu: null });
    const press = (event: Event) => { if (!box.contains(event.target as Node)) close(); };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); } close(); };
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('wheel', press, { capture: true, passive: true });
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', close);
    return () => { window.removeEventListener('pointerdown', press, true); window.removeEventListener('wheel', press, true); window.removeEventListener('keydown', key, true); window.removeEventListener('blur', close); };
  }, [menu]);
  if (!menu) return null;
  return (
    <div ref={ref} popover="manual" className="menu spot" role="menu" onClick={() => view.set({ menu: null })} onContextMenu={(event) => event.preventDefault()}>
      {menu.joint ? <JointItems own={menu.joint} /> : menu.clip ? <ClipItems id={menu.clip} /> : menu.track ? <TrackItems id={menu.track} T={menu.T} /> : menu.file ? <FileItems id={menu.file} /> : null}
    </div>
  );
}
