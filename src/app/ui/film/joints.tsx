import { useMemo, type PointerEvent as Press } from 'react';
import { tidy, type Edit } from '../../../film/draft.ts';
import type { Ease } from '../../../film/ease.ts';
import { applyEdits } from '../../../film/edit.ts';
import { PASSAGES, PASSAGE_NOTES, TRANSITION, type Film, type Passage, type Spec } from '../../../film/format.ts';
import { easeOf, heldIn, nameOf, type Joint } from '../../../film/transitions.ts';
import { Button, Icon, inSeconds, Item } from './bits.tsx';
import { at } from './clips.tsx';
import { EaseField } from './curves.tsx';
import { alone, deeds, jointNow, type Passing } from './deeds.ts';
import { Fold, Row } from './inspector.tsx';
import { useTrial } from './library.tsx';
import { openMenu } from './menu.ts';
import { player } from './player.ts';
import { pull } from './pull.ts';
import { draft, studio, view } from './store.ts';
import { Shot } from './talk.tsx';

/** Where one clip becomes the next: on the timeline, in the menu at the pointer, and with all its values. */

export const pickJoint = (joint: Passing) => view.set({ joint, selected: [], keys: [], gap: null });
const editOf = ({ id, side }: Passing, how: Edit): Edit => ({ transition: id, ...(side === 'ending' ? { edge: 'end' } : {}), ...how, ...alone() });
/** from street to answer */
const between = ({ a, b }: Joint): string => (a && b ? `from ${a.id} to ${b.id}` : b ? `into ${b.id}` : `out of ${a!.id}`);

// On the timeline

interface JointProps { joint: Joint; from: number; to: number; /** For how long a picture stands still. */ held: number; sound: boolean; picked: boolean; wide: number; onRoll: ((event: Press<HTMLElement>, click: () => void) => void) | null }
export function JointView({ joint, from, to, held, sound, picked, wide, onRoll }: JointProps) {
  const own: Passing = joint.b ? { id: joint.b.id, side: 'transition' } : { id: joint.a!.id, side: 'ending' };
  const name = nameOf(joint, sound);
  const press = (event: Press<HTMLElement>) => {
    if (event.button !== 0 || view.get().tool === 'blade') return; // the clip below cuts
    event.stopPropagation();
    if (onRoll) onRoll(event, () => pickJoint(own)); else pickJoint(own);
  };
  return (
    <div className="joint at long" data-joint={own.id} data-side={own.side} data-way={joint.a && joint.b ? 'across' : joint.b ? 'in' : 'out'} data-selected={picked || undefined} data-held={held > 0 || undefined} style={at(from, to - from)}
      title={[`${name} ${between(joint)}, ${inSeconds(to - from)}`, ...(held > 0 ? [`${sound ? 'Silent' : 'Stands still'} for ${inSeconds(held)}, as there is no more to play beyond the cut`] : []), 'Drag its edges to change its length'].join('\n')}
      onPointerDown={press} onDoubleClick={() => view.set({ tab: 'layer', hidden: { ...view.get().hidden, inspector: false } })} onContextMenu={(event) => { pickJoint(own); openMenu(event, { joint: own }); }}>
      {wide > 52 && <span>{name}</span>}
      {joint.from < joint.cut && <i className="edge" data-side="from" onPointerDown={(event) => stretch(event, own, 'from')} />}
      {joint.to > joint.cut && <i className="edge" data-side="to" onPointerDown={(event) => stretch(event, own, 'to')} />}
    </div>
  );
}

/** Makes a transition longer or shorter. One that lies around its cut grows on both sides. */
function stretch(event: Press<HTMLElement>, own: Passing, side: 'from' | 'to') {
  if (event.button !== 0 || view.get().tool === 'blade') return;
  event.stopPropagation();
  const { joint, from, to } = jointNow(studio.get().film!, own)!;
  const both = joint.a && joint.b && (joint.how.align ?? 'center') === 'center';
  const long = Math.round((joint.to - joint.from) / player.frame);
  pickJoint(own);
  const now = (film: Film) => jointNow(film, own);
  const lasts = (film: Film) => { const j = now(film); return j ? inSeconds(j.to - j.from) : ''; };
  pull(event, {
    edges: [side === 'from' ? from : to], without: new Set([joint.a?.id, joint.b?.id].filter((id) => id !== undefined)),
    make: (by) => [editOf(own, { length: tidy(Math.max(1, long + Math.round(by / player.frame) * (side === 'to' ? 1 : -1) * (both ? 2 : 1)) * player.frame) })],
    line: (_by, film) => now(film)?.[side] ?? null, say: (_by, film) => lasts(film), what: (_by, film) => `The ${nameOf(joint, joint.b?.type === 'sound' || joint.a?.type === 'sound')} ${between(joint)} takes ${lasts(film)}`,
  });
}

// The menu at the pointer

export function JointItems({ own }: { own: Passing }) {
  const film = studio.use((s) => s.film!);
  const found = jointNow(film, own);
  const heard = [...film.layers].some((t) => t.track === 'sound' && t.layers?.some((l) => l.id === own.id));
  const long = found ? found.joint.to - found.joint.from : 0;
  const kind = found ? String(found.joint.how.type ?? 'dissolve') : null;
  const set = (how: Edit, words: string) => { deeds.pass(own, how, words); pickJoint(own); };
  return (
    <>
      {!heard && <div className="two">{PASSAGES.map((name) => <Item key={name} on={kind === name} title={PASSAGE_NOTES[name].about} onClick={() => set({ type: name }, `${name} at ${own.id}`)}>{name}</Item>)}</div>}
      {heard && !found && <Item note="Ctrl T" onClick={() => set({}, `Crossfade at ${own.id}`)}>Crossfade</Item>}
      {found && <>
        {!heard && <hr />}
        <div className="speeds"><span>Seconds</span>{[0.25, 0.5, 1, 2].map((s) => <button key={s} type="button" aria-pressed={Math.abs(long - s * 1000) < player.frame / 2} onClick={() => set({ length: s * 1000 }, `The ${nameOf(found.joint, heard)} ${between(found.joint)} takes ${s} s`)}>{s}</button>)}</div>
        <hr />
        <Item icon="trash" note="Delete" onClick={() => deeds.plain(own)}>Make a plain cut of it</Item>
      </>}
    </>
  );
}

// All its values

const WORDS: Record<string, string> = { align: 'lies', softness: 'soft edge', size: 'patches', count: 'edges', angle: 'way', x: 'middle x', y: 'middle y' };
const PLACES: Array<[string, string]> = [['center', 'around the cut'], ['before', 'before the cut'], ['after', 'after the cut']];

export function JointPane({ own, film }: { own: Passing; film: Film }) {
  const found = jointNow(film, own)!;
  const { joint, track, from, to } = found;
  const { a, b, how } = joint;
  const clip = (b ?? a)!;
  const heard = track.track === 'sound';
  const kind = String(how.type ?? 'dissolve') as Passage;
  const name = nameOf(joint, heard);
  const held = heldIn(film, joint);
  const still = [...(held.a ? [`the last picture of ${a!.id} for ${inSeconds(held.a)}`] : []), ...(held.b ? [`the first picture of ${b!.id} for ${inSeconds(held.b)}`] : [])];
  const cuts = track.layers.filter((l) => l !== clip && track.layers.some((o) => o !== l && Math.abs((o.at ?? 0) + (o.length ?? 0) - (l.at ?? 0)) < 1)).length;
  const specOf = (field: string): Spec => (field === 'align' ? { ...TRANSITION.align!, options: PLACES } as unknown as Spec : field === 'length' ? { ...TRANSITION.length!, step: player.frame, min: player.frame } : field === 'color' && kind === 'flash' ? { ...TRANSITION.color!, rest: '#ffffff' } : field === 'size' && kind === 'blur' ? { ...TRANSITION.size!, about: 'how far out of focus' } : TRANSITION[field]!);
  const label = (field: string) => (field === 'size' && kind === 'blur' ? 'blur' : field === 'size' && kind === 'pixels' ? 'squares' : WORDS[field] ?? field);
  const fields = ['length', ...(a && b ? ['align'] : []), ...(heard ? [] : PASSAGE_NOTES[kind].uses)];
  return (
    <div className="layer-pane joint-pane" key={`${own.id} ${own.side}`}>
      <div className="head name-row"><Icon name="joint" /><b>{name}</b><span className="quiet">{between(joint)}</span><span className="grow" /><Button icon="trash" label="Make a plain cut of it" hint="Delete" onClick={() => deeds.plain(own)} /></div>
      <Fold id="joint" title="Transition">
        {fields.map((field) => (
          <Row key={field} item={{ address: `${clip.id}.${own.side}.${field}`, name: field === 'align' ? 'lies' : field, label: label(field), spec: specOf(field), raw: how[field] }} film={film} layers={[clip]} T={from}
            how={(value) => [editOf(own, { [field]: value })]} />
        ))}
        {still.length > 0 && !heard && <p className="quiet hint">There is no more of the file there, so {still.join(' and ')} stands still. Trim or slip the clip by as much to have it move.</p>}
        {heard && <p className="quiet hint">{a && b ? 'The two sounds stay as loud together as each is alone.' : 'It fades as softly as it can.'}</p>}
      </Fold>
      {!heard && <Fold id="passages" title="Kinds"><Kinds own={own} kind={kind} from={from} to={to} /></Fold>}
      <Fold id="joint ease" title="Pace" start={false}><EaseField ease={easeOf(how) as Ease} onTry={(ease) => draft([editOf(own, { ease })])} onSet={(ease) => deeds.pass(own, { ease }, `Pace of the ${name}`)} onCancel={() => draft(null)} /></Fold>
      {b && cuts > 0 && <Button look="line" className="wide" onClick={() => deeds.everywhere(track.id, how)}>The same at every cut of {track.id}</Button>}
    </div>
  );
}

/** Every kind on the two clips themselves. Resting on one plays it, a click keeps it. */
function Kinds({ own, kind, from, to }: { own: Passing; kind: Passage; from: number; to: number }) {
  // As the engine has it: the pictures do not change with every step of a drag.
  const film = studio.use((s) => s.base ?? s.film!);
  const trying = useTrial();
  const T = from + (to - from) * 0.4;
  const films = useMemo(() => new Map(PASSAGES.map((name): [Passage, Film] => { try { return [name, applyEdits(film, [editOf(own, { type: name })]).film]; } catch { return [name, film]; } })), [film, own.id, own.side]);
  return (
    <div className="looks passages" onPointerLeave={trying.stop}>
      {PASSAGES.map((name) => (
        <button key={name} type="button" className="look" aria-pressed={kind === name} title={PASSAGE_NOTES[name].about} onPointerEnter={() => trying.start([editOf(own, { type: name })], from - 300, to + 300)} onClick={() => { trying.stop(); if (name !== kind) deeds.pass(own, { type: name }, `${name} at ${own.id}`); }}>
          <Shot film={films.get(name)!} T={T} width={84} rank={3} /><span>{name}</span>
        </button>
      ))}
    </div>
  );
}
