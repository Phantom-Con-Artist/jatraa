import { z } from 'zod';
import { pageAddress } from './address.ts';
import { describeAction, type Action } from './capture.ts';
import { describe } from './describe.ts';
import type { Content, Does, Room, ToolResult } from './link.ts';
import type { Agent, Looking, Session } from './session.ts';
import { MAX_FRAMES } from './sheet.ts';
import { formatMs, toUs } from './timeline.ts';

/** Lets agents work on the page of a session. */
export const pagesRoom = (session: Session): Room => ({
  enter({ name }) { const agent = session.join(name); return { call: (tool, input, signal) => callTool(session, agent, tool, input, signal), leave: () => session.leave(agent) }; },
});

export const INSTRUCTIONS = `Jatraa shows you animation as text and still images, on a clock you control.
Time only moves when you ask, and is in milliseconds; fractions down to 0.001 (one microsecond) work.
Usual order: open, describe, then sheet for anything you need to see. Zoom a sheet with selector and close-together times.
"declared" values come from the animation's own definition. "sampled" ones were measured on each frame, with timing and easing fitted.

When the Jatraa app is open you share its page with a person, so start with status. They watch what you look at.
Your patches are then proposals, which they accept or reject. What they write, decide or change comes with your next result, under SINCE YOUR LAST CALL.
Use ask when a decision is theirs to make, and wait when you need them before going on. Keep notes short; they are read next to the timeline.
A patch never edits files. Once a change is accepted, or a request needs a source edit, edit the source yourself, then call reload with the numbers of the changes you put there.`;

interface Context { session: Session; agent: Agent; signal: AbortSignal }

interface Tool<S extends z.ZodRawShape> {
  description: string;
  input: S;
  does: Does;
  /** Only makes sense with a person at the other end. */
  needsHuman?: boolean;
  run(context: Context, input: z.infer<z.ZodObject<S>>): Promise<Content[]>;
}

const tool = <S extends z.ZodRawShape>(definition: Tool<S>) => definition;
const text = (value: string): Content[] => [{ type: 'text', text: value }];
const ms = z.number().min(0).max(600_000);
const span = (fromMs: number, toMs: number) => `${fromMs} to ${toMs}ms`;

export const TOOLS = {
  status: tool({
    does: 'reads',
    description: 'What is open and where things stand: page, actions, changes and their decisions, open notes, and what the human is looking at.',
    input: {},
    run: async ({ session }) => text(session.report()),
  }),

  open: tool({
    does: 'fetches',
    description: 'Open a page (web address or file path) with its clock stopped at 0ms. In the shared app this changes the page for the human too, and brings back earlier notes and changes for it.',
    input: { url: z.string(), width: z.number().int().min(100).max(3840).default(1280), height: z.number().int().min(100).max(3840).default(720), fps: z.number().int().min(1).max(1000).default(60).describe('How often page scripts get a frame') },
    run: async ({ session, agent }, { url, ...size }) => {
      const page = { url: pageAddress(url), ...size };
      await session.watchAgent(agent, `opening ${page.url}`, null, () => session.open('ai', page));
      session.logAgent(`Opened ${page.url}`);
      return text(`Opened, stopped at 0ms.\n${session.report()}`);
    },
  }),

  describe: tool({
    does: 'reads',
    description: 'Describe all motion in a time range: what moves, from and to, when, easing, overshoot, staggers and events.',
    input: { fromMs: ms.default(0), toMs: ms.default(3000), format: z.enum(['text', 'json']).default('text') },
    run: async ({ session, agent }, { fromMs, toMs, format }) => {
      const looking = { fromUs: toUs(fromMs), toUs: toUs(toMs) };
      const timeline = await session.watchAgent(agent, `reading the motion from ${span(fromMs, toMs)}`, looking, () => session.describe(looking.fromUs, looking.toUs));
      session.logAgent(`Read the motion from ${span(fromMs, toMs)}`);
      if (format === 'json') return text(JSON.stringify(timeline));
      const { pending } = session;
      return text(`${pending.length ? `With your open proposals ${pending.map((id) => `#${id}`).join(', ')} applied.\n` : ''}${describe(timeline)}`);
    },
  }),

  sheet: tool({
    does: 'reads',
    description: 'Contact sheet of labelled frames. Without timesMs it picks the key moments in the range. trail overlays the frames in one image to show the path.',
    input: { timesMs: z.array(ms).min(1).max(MAX_FRAMES).optional(), fromMs: ms.default(0), toMs: ms.default(3000), selector: z.string().optional().describe('Zoom in on this element'), trail: z.boolean().default(false), columns: z.number().int().min(1).max(8).optional() },
    run: async ({ session, agent }, { timesMs, fromMs, toMs, ...options }) => {
      const times = timesMs?.map(toUs).sort((a, b) => a - b) ?? null;
      const looking: Looking = { fromUs: times?.[0] ?? toUs(fromMs), toUs: times?.at(-1) ?? toUs(toMs), ...(times && { timesUs: times }), ...(options.selector && { selector: options.selector }) };
      const of = options.selector ? ` of ${options.selector}` : '';
      const { timesUs, image } = await session.watchAgent(agent, `looking at frames${of}`, looking, () => session.sheet(times, looking.fromUs, looking.toUs, options));
      session.logAgent(`Looked at ${timesUs.length === 1 ? 'one frame' : `${timesUs.length} frames`}${of}`, image);
      return [{ type: 'image', data: image.toString('base64'), mimeType: 'image/png' }, ...text(`Frames: ${timesUs.map(formatMs).join(', ')}`)];
    },
  }),

  inspect: tool({
    does: 'reads',
    description: 'Exact position, size, style and running animations of matching elements at one moment.',
    input: { selector: z.string(), atMs: ms },
    run: async ({ session, agent }, { selector, atMs }) => {
      const at = toUs(atMs);
      const found = await session.watchAgent(agent, `inspecting ${selector}`, { fromUs: at, toUs: at, timesUs: [at], selector }, () => session.inspect(selector, at));
      session.logAgent(`Inspected ${selector} at ${formatMs(at)}`);
      return text(JSON.stringify(found, null, 1));
    },
  }),

  act: tool({
    does: 'fetches',
    description: 'Do something on the page at a chosen time, then describe or sheet the range after it. Snaps to the nearest frame and is repeated whenever time goes back.',
    input: { type: z.enum(['click', 'hover', 'type', 'press', 'scroll']), atMs: ms, selector: z.string().optional(), text: z.string().optional(), key: z.string().optional(), y: z.number().optional() },
    run: async ({ session, agent }, { type, atMs, selector, text: typed, key, y }) => {
      const need = <T>(value: T | undefined, name: string): T => {
        if (value === undefined) throw new Error(`${type} needs ${name}`);
        return value;
      };
      const action: Action = type === 'press' ? { type, key: need(key, 'key') }
        : type === 'scroll' ? { type, y: need(y, 'y') }
        : type === 'type' ? { type, selector: need(selector, 'selector'), text: need(typed, 'text') }
        : { type, selector: need(selector, 'selector') };
      const at = toUs(atMs);
      const done = await session.watchAgent(agent, describeAction(action), { fromUs: at, toUs: at, ...(selector && { selector }) }, () => session.act('ai', action, at));
      session.logAgent(`Added an action: ${describeAction(action)} at ${formatMs(done.atUs)}`);
      return text(`Done at ${formatMs(done.atUs)}`);
    },
  }),

  patch: tool({
    does: 'changes',
    description: 'Try new timing, easing or keyframes on CSS animations, transitions and Web Animations, or add css, and see what it does to the motion. With a human present it becomes a proposal for them to decide on. Script-driven motion can only be changed in its source.',
    input: {
      selector: z.string().optional().describe('Elements whose animations to change; may end in ::before or ::after'),
      name: z.string().optional().describe('Only this animation name, transition property or id'),
      durationMs: ms.optional(), delayMs: z.number().optional(), easing: z.string().optional().describe('A CSS easing, such as cubic-bezier(0.2, 0.8, 0.2, 1)'),
      keyframes: z.array(z.record(z.string(), z.union([z.string(), z.number()]))).optional(), css: z.string().optional(),
      why: z.string().optional().describe('One short reason, shown to the human'),
      replaces: z.number().int().optional().describe('Number of your earlier change this one improves on'),
      clear: z.boolean().default(false).describe('Take back all your open patches instead'),
      checkUntilMs: ms.optional().describe('Play up to here to confirm the patch matches something'),
    },
    run: async ({ session, agent }, { clear, checkUntilMs, why, replaces, ...patch }) => {
      if (clear) return text(`Took back ${session.withdraw()} change(s)`);
      const change = await session.watchAgent(agent, 'trying a change', { ...session.range, ...(patch.selector && { selector: patch.selector }) }, () => session.propose(agent, patch, { why, replaces, untilUs: checkUntilMs === undefined ? undefined : toUs(checkUntilMs) }));
      if (!change) return text('Nothing matched, so nothing was kept. The motion may be script-driven, start later than the range covers, or need an action first.');
      const effect = change.effect.length ? `What it changes:\n${change.effect.map((e) => `  ${e}`).join('\n')}` : 'No motion changes in the current range.';
      return text(`${session.shared ? `Proposed as #${change.id}. The human decides; you can keep working meanwhile` : `Kept as #${change.id}`}.\n${effect}`);
    },
  }),

  reload: tool({
    does: 'fetches',
    description: 'Load the page again after its source changed and say how the motion differs. Local files are noticed by themselves in the shared app.',
    input: { applied: z.array(z.number().int()).default([]).describe('Numbers of accepted changes you have now written into the source. If the source matches what was approved, their patches are dropped') },
    run: async ({ session, agent }, { applied }) => {
      const difference = await session.watchAgent(agent, 'loading the page again', null, () => session.reload('ai', applied));
      if (!difference) return text('Loaded again. Describe it to see the motion.');
      if (!difference.length) return text(applied.length ? 'The source now moves exactly as approved, without the patch.' : 'Loaded again. The motion is the same as before.');
      return text(`${applied.length ? 'The source does not match what was approved, so nothing was dropped' : 'Loaded again. What changed'}:\n${difference.map((d) => `  ${d}`).join('\n')}`);
    },
  }),

  note: tool({
    does: 'changes',
    description: 'Write a short note for the human, pinned to a time and element, or reply to one of theirs.',
    needsHuman: true,
    input: { text: z.string().min(1), atMs: ms.optional(), selector: z.string().optional(), replyTo: z.number().int().optional(), done: z.boolean().default(false).describe('Also mark the note you reply to as dealt with') },
    run: async ({ session }, { text: words, atMs, selector, replyTo, done }) => {
      if (done && replyTo === undefined) throw new Error('done needs replyTo');
      if (done) session.setDone('ai', replyTo!, true);
      const note = session.note('ai', { text: words, ...(atMs !== undefined && { atUs: toUs(atMs) }), ...(selector && { selector }), ...(replyTo !== undefined && { replyTo }) });
      return text(`Noted as #${note.id}`);
    },
  }),

  ask: tool({
    does: 'changes',
    description: 'Ask the human a question and wait for the answer. Offer options when the choices are clear; they can always answer in their own words.',
    needsHuman: true,
    input: { question: z.string().min(1), options: z.array(z.string()).max(5).default([]), waitSeconds: z.number().min(0).max(1500).optional() },
    run: async ({ session, agent, signal }, { question, options, waitSeconds }) => {
      const asked = session.ask(agent, question, options);
      const until = Date.now() + (waitSeconds ?? patience(agent)) * 1000;
      while (asked.answer === undefined && Date.now() < until && !signal.aborted) {
        await session.wait(agent, until - Date.now(), signal);
        if (session.news(agent, { peek: true }).length) break; // they did something else first, which may matter more
      }
      return text(asked.answer === undefined ? `No answer to #${asked.id} yet. Carry on with something else, or call wait.` : `They answered: ${asked.answer}`);
    },
  }),

  wait: tool({
    does: 'reads',
    description: 'Wait until the human writes, decides or changes something. Returns at once if there is news you have not seen.',
    needsHuman: true,
    input: { seconds: z.number().min(1).max(1500).optional().describe('How long at most. Use less than 60 if your client stops slow tools') },
    run: async ({ session, agent, signal }, { seconds }) => {
      await session.wait(agent, (seconds ?? patience(agent)) * 1000, signal);
      return text(session.news(agent, { peek: true }).length ? 'The human responded.' : 'Nothing yet. Call wait again to keep waiting.');
    },
  }),
};

export type ToolName = keyof typeof TOOLS;

/** Claude Code lets tools run for many minutes; other clients often stop them after one. */
const patience = (agent: Agent) => (/claude code/i.test(agent.name) ? 600 : 50);

/** Runs a tool and adds whatever the human did in the meantime. */
export async function callTool(session: Session, agent: Agent, name: string, input: unknown, signal: AbortSignal): Promise<ToolResult> {
  let result: ToolResult;
  try {
    const definition = TOOLS[name as ToolName] as Tool<z.ZodRawShape> | undefined;
    if (!definition) throw new Error(`There is no tool called ${name}`);
    if (definition.needsHuman && !session.shared) throw new Error('Nobody is there: the Jatraa app is not open. Talk to the person in your own chat instead.');
    result = { content: await definition.run({ session, agent, signal }, z.object(definition.input).parse(input ?? {})) };
  } catch (error) {
    result = { content: text(error instanceof Error ? error.message : String(error)), isError: true };
  }
  const news = session.news(agent);
  if (news.length) result.content.push({ type: 'text', text: `SINCE YOUR LAST CALL\n${news.map((n) => `  ${n}`).join('\n')}` });
  return result;
}
