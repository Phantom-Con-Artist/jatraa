import type { ReactNode } from 'react';

const icon = (content: ReactNode, filled = false) => () => (
  <svg className="icon" viewBox="0 0 16 16" width="16" height="16" fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{content}</svg>
);

export const Play = icon(<path d="M4.5 2.8v10.4a.6.6 0 0 0 .92.5l8-5.2a.6.6 0 0 0 0-1l-8-5.2a.6.6 0 0 0-.92.5z" />, true);
export const Pause = icon(<><rect x="4" y="3" width="3" height="10" rx=".8" /><rect x="9" y="3" width="3" height="10" rx=".8" /></>, true);
export const FrameBack = icon(<><path d="M10.5 4 6 8l4.5 4" /><path d="M3.8 4v8" /></>);
export const FrameForward = icon(<><path d="M5.5 4 10 8l-4.5 4" /><path d="M12.2 4v8" /></>);
export const Loop = icon(<><path d="M3 8V6.8A2.3 2.3 0 0 1 5.3 4.5H13" /><path d="m11 2.5 2 2-2 2" /><path d="M13 8v1.2a2.3 2.3 0 0 1-2.3 2.3H3" /><path d="m5 13.5-2-2 2-2" /></>);
export const Reload = icon(<><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.4v2.8h-2.8" /></>);
export const Folder = icon(<path d="M2.2 12.2V4a.8.8 0 0 1 .8-.8h3l1.5 1.7H13a.8.8 0 0 1 .8.8v6.5a.8.8 0 0 1-.8.8H3a.8.8 0 0 1-.8-.8z" />);
export const Plus = icon(<path d="M8 3.2v9.6M3.2 8h9.6" />);
export const Close = icon(<path d="m4 4 8 8M12 4l-8 8" />);
export const Check = icon(<path d="m3.2 8.4 3.1 3.1 6.5-7" />);
export const Reply = icon(<><path d="M6.2 4 2.8 7.3l3.4 3.3" /><path d="M3 7.3h6a4 4 0 0 1 4 4v.9" /></>);
export const Clock = icon(<><circle cx="8" cy="8" r="5.4" /><path d="M8 4.9V8l2 1.4" /></>);
export const Element = icon(<><path d="M2.8 5.4V3.6a.8.8 0 0 1 .8-.8h1.8M10.6 2.8h1.8a.8.8 0 0 1 .8.8v1.8M13.2 10.6v1.8a.8.8 0 0 1-.8.8h-1.8M5.4 13.2H3.6a.8.8 0 0 1-.8-.8v-1.8" /><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none" /></>);
export const Pointer = icon(<path d="m3.4 2.8 9.2 3.9-3.9 1.5-1.6 4z" />);
export const Click = icon(<><path d="m6.6 6.6 6.6 2.7-2.8 1.1-1.1 2.8z" /><path d="M5.2 2.2v1.6M2.2 5.2h1.6M3 3l1.1 1.1M7.6 2.9l-.8.9" /></>);
export const Hover = icon(<><path d="m5.6 5.6 6.6 2.7-2.8 1.1-1.1 2.8z" /><path d="M2.6 7.4V3.6a1 1 0 0 1 1-1h8.8a1 1 0 0 1 1 1v2" strokeDasharray="1.8 2.2" /></>);
export const Undo = icon(<><path d="M5.8 3.4 2.8 6.3l3 3" /><path d="M3 6.3h6.6a3.2 3.2 0 0 1 0 6.4H6.2" /></>);
export const Redo = icon(<><path d="m10.2 3.4 3 2.9-3 3" /><path d="M13 6.3H6.4a3.2 3.2 0 0 0 0 6.4h3.4" /></>);
export const Send = icon(<path d="M8 12.8V3.4M4.2 7 8 3.2 11.8 7" />);
export const ZoomIn = icon(<><circle cx="7" cy="7" r="4.3" /><path d="m10.3 10.3 3 3M7 5.2v3.6M5.2 7h3.6" /></>);
export const ZoomOut = icon(<><circle cx="7" cy="7" r="4.3" /><path d="m10.3 10.3 3 3M5.2 7h3.6" /></>);
export const Fit = icon(<><path d="M2.6 3.4v9.2M13.4 3.4v9.2" /><path d="M5 8h6M6.4 6.2 4.8 8l1.6 1.8M9.6 6.2 11.2 8l-1.6 1.8" /></>);

/** Animators' paper hangs on three pegs, one round between two flat ones, so that drawings line up. */
export const Pegs = () => (
  <svg className="pegs" viewBox="0 0 34 10" width="34" height="10" fill="currentColor" aria-hidden="true">
    <rect x="0" y="3" width="10" height="4" rx="1.4" /><circle cx="17" cy="5" r="3.4" /><rect x="24" y="3" width="10" height="4" rx="1.4" />
  </svg>
);
