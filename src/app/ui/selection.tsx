import type { Move, Timeline } from '../../timeline.ts';
import { remote, ui, useFilm, useOther, useView } from './client.ts';
import { IconButton, TimeField } from './controls.tsx';
import { EasingEditor } from './easing-editor.tsx';
import { earliest, setTiming } from './edits.ts';
import { ms } from './format.ts';
import * as Icon from './icons.tsx';
import { diffMoves } from '../../diff.ts';
import { endOf, isJump, keyed, propsOf, rowsOf } from './model.ts';

const SOURCES: Record<string, string> = { 'css-animation': 'CSS animation', 'css-transition': 'CSS transition', 'web-animation': 'Web Animation' };
const tidy = (value: number | string) => (typeof value === 'number' ? Number(value.toFixed(2)) : value);

/** The selected element, its motion and the means to change it. */
export function SelectionCard() {
  const selected = ui.use((s) => s.selected);
  const timeline = useFilm()?.timeline;
  if (!selected || !timeline) return null;
  const row = rowsOf(timeline).find((r) => r.selector === selected.selector);
  const bar = row?.bars.find((b) => b.key === selected.key) ?? row?.bars[0];
  return (
    <section className="selection" aria-label="Selection">
      <header>
        <h2 className="mono" title={selected.selector}>{selected.selector}</h2>
        {row?.text && <span className="text">{row.text}</span>}
        <IconButton label="Clear the selection" hint="Esc" onClick={() => ui.set({ selected: null })}><Icon.Close /></IconButton>
      </header>
      {!row && <p className="soft">It does not move between {ms(timeline.fromUs)} and {ms(timeline.toUs)} ms. You can still write a note about it.</p>}
      {row && row.bars.length > 1 && (
        <div className="moves">
          {row.bars.map((b) => (
            <button key={b.key} type="button" aria-pressed={b === bar} onClick={() => ui.set({ selected: { selector: row.selector, key: b.key } })}>
              <span>{propsOf(b.move)}</span><time>{ms(b.move.startUs, 1)}{isJump(b.move) ? '' : ` to ${ms(endOf(b.move, timeline), 1)}`}</time>
            </button>
          ))}
        </div>
      )}
      {row && bar && <MoveEditor key={bar.key} selector={row.selector} id={bar.key} move={bar.move} timeline={timeline} />}
    </section>
  );
}

function MoveEditor({ selector, id, move, timeline }: { selector: string; id: string; move: Move; timeline: Timeline }) {
  const view = useView();
  const other = useOther();
  const held = ui.use((s) => (s.held?.key === id ? s.held : null));
  const wish = remote.use((s) => s.state!.items.find((i) => i.type === 'note' && !i.done && i.selector === selector && i.wish?.props === propsOf(move)));
  const declared = move.precision === 'declared';
  const twin = other?.timeline && keyed(other.timeline).get(id);
  // Always told from the older version to the newer one.
  const proposing = view === 'proposed' || (view === 'current' && !!remote.get().state!.shots.proposed);
  const older = view === 'previous' || (view === 'current' && proposing);
  const difference = !twin || twin === move ? [] : older ? diffMoves(move, twin) : diffMoves(twin, move);
  const edit = (timing: Parameters<typeof setTiming>[3]) => void setTiming(selector, id, move, timing);
  const { spring } = move.easing;

  return (
    <>
      <dl className="values">
        {move.changes.slice(0, 6).map((c) => <div key={c.prop}><dt>{c.prop}</dt><dd>{tidy(c.from)} <span aria-label="to">→</span> {tidy(c.to)}</dd></div>)}
      </dl>
      {isJump(move) ? <p className="soft">It jumps there at {ms(move.startUs)} ms, without motion in between.</p> : (
        <>
          <fieldset className="timing" disabled={view === 'previous'}>
            <label>Starts <TimeField us={held?.startUs ?? move.startUs} min={earliest(move)} label="Start" onCommit={(startUs) => edit({ startUs })} /></label>
            <label>Lasts <TimeField us={held?.durationUs ?? move.durationUs} min={1} label="Duration" onCommit={(durationUs) => edit({ durationUs })} /></label>
            <span>ms</span>
          </fieldset>
          <fieldset disabled={view === 'previous'}>
            <EasingEditor easing={move.easing.name} curve={move.curve} names={!declared} onCommit={(easing) => edit({ easing })} />
          </fieldset>
        </>
      )}
      <p className="soft facts">
        {[
          declared ? `${SOURCES[move.source]}${move.name ? ` ${move.name}` : ''}, read exactly.` : 'Run by a script, measured on every frame.',
          declared && earliest(move) > 0 && `Waits ${ms(move.delayUs ?? 0)} ms after it is triggered.`,
          move.iterations === 'infinite' ? 'Repeats forever.' : move.iterations !== 1 && `Repeats ${move.iterations} times.`,
          spring && `Spring with stiffness ${spring.stiffness} and damping ${spring.damping}.`,
          move.overshoot && `Goes ${Number((move.overshoot * 100).toFixed(1))}% past its target.`,
          move.interruptedUs !== undefined && `Interrupted at ${ms(move.interruptedUs)} ms.`,
        ].filter(Boolean).join(' ')}
      </p>
      {difference.length > 0 && <p className="difference"><b>{proposing ? 'Proposed: ' : 'Changed: '}</b>{difference.join(', ')}</p>}
      {!declared && !isJump(move) && <p className="soft">{wish ? `Requested in #${wish.id}. The motion changes once an agent edits the script.` : 'Changes here become a request, since only an edit in the script can make them.'}</p>}
    </>
  );
}
