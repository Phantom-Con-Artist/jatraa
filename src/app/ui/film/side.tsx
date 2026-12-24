import { Button, Icon, Item, Menu } from './bits.tsx';
import { addFiles } from './deeds.ts';
import { Files } from './files.tsx';
import { attempt, studio, view } from './store.ts';
import { Talk } from './talk.tsx';

/** The left side: the conversation, or everything the film can use. */
export function Side() {
  const side = view.use((s) => s.side);
  const log = studio.use((s) => s.log);
  const waiting = log.some((e) => e.kind === 'ask' && e.answer === undefined);
  const adding = studio.use((s) => s.adding !== null);
  const talk = side === 'talk';
  return (
    <section className="side" aria-label={talk ? 'Direction' : 'Files'}>
      <div className="head tabs" role="tablist">
        <button type="button" role="tab" aria-selected={talk} onClick={() => view.set({ side: 'talk' })}>Direction{!talk && waiting && <i className="dot" title="An agent has a question" />}</button>
        <button type="button" role="tab" aria-selected={!talk} onClick={() => view.set({ side: 'files' })}>Files{talk && adding && <i className="dot" title="Files are being added" />}</button>
        <span className="grow" />
        {talk ? (
          <Menu icon="more" label="More" side="end">
            <Item icon="keep" onClick={() => void attempt('keep', { name: `Version ${log.filter((e) => e.kind === 'point').length + 1}` })}>Keep this version</Item>
            <Item icon="link" onClick={() => view.set({ dialog: 'connect' })}>Connect an agent…</Item>
            <hr />
            <Item on={view.get().follow} onClick={() => view.set({ follow: !view.get().follow })}>Follow the agent’s work</Item>
          </Menu>
        ) : <Button icon="plus" label="Add files" onClick={() => void addFiles(undefined, null)} />}
        <Button icon="left" label="Hide this side" onClick={() => view.set({ hidden: { ...view.get().hidden, talk: true } })} />
      </div>
      <div className="talk" hidden={!talk}><Talk /></div>
      {!talk && <Files />}
    </section>
  );
}
