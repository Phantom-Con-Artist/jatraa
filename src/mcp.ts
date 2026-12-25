import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { type Does, isOpen, Link, type Hello, type Seat, type ToolResult } from './link.ts';

/** Programs as people know them. Others are shown by the name they give. */
const NAMES: Record<string, string> = { 'claude-code': 'Claude Code', 'claude-ai': 'Claude', 'codex-mcp-client': 'Codex', 'cursor-vscode': 'Cursor', 'Visual Studio Code': 'VS Code', 'gemini-cli-mcp-client': 'Gemini CLI' };

/** Said in the words of the protocol. Programs such as Codex take a tool that says nothing for a destructive one, and ask at every step or refuse. */
const HINTS: Record<Does, ToolAnnotations> = {
  reads: { readOnlyHint: true, openWorldHint: false },
  changes: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  fetches: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  overwrites: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
};

interface Kit { instructions: string; tools: Record<string, { description: string; does: Does; input: z.ZodRawShape }>; /** Work without the app. */ alone(hello: Hello): Promise<Seat> }

async function kit(kind: Hello['kind']): Promise<Kit> {
  if (kind === 'pages') {
    const [{ INSTRUCTIONS, pagesRoom, TOOLS }, { Session }] = await Promise.all([import('./agent.ts'), import('./session.ts')]);
    return { instructions: INSTRUCTIONS, tools: TOOLS, alone: async (hello) => { const session = new Session(); const seat = await pagesRoom(session).enter({ ...hello, name: 'alone' }); return { call: seat.call, leave: () => session.close() }; } };
  }
  const [{ filmRoom, INSTRUCTIONS, TOOLS }, { Workshop }] = await Promise.all([import('./film/agent.ts'), import('./film/workshop.ts')]);
  return { instructions: INSTRUCTIONS, tools: TOOLS, alone: async (hello) => { const workshop = new Workshop(); const seat = await filmRoom(workshop).enter(hello); return { call: seat.call, leave: () => workshop.close(), get folder() { return seat.folder; } }; } };
}

/** Serves agents. While the Jatraa app is open they work in it, next to the person; otherwise by themselves. */
export async function serve(kind: Hello['kind']): Promise<void> {
  const { instructions, tools, alone: workAlone } = await kit(kind);
  const server = new McpServer({ name: 'jatraa', version: '0.3.0' }, { instructions });
  let link: Link | null = null;
  let alone: Seat | null = null;
  /** The film goes along when the agent moves into the app or out of it. */
  let folder: string | null = null;

  const hello = (): Hello => { const name = server.server.getClientVersion()?.name; return { name: (name && NAMES[name]) ?? name ?? 'An agent', kind, cwd: process.cwd(), folder }; };
  let joining: Promise<void> | null = null;
  let running = 0;
  let moved = false;
  const join = () => joining ??= (async () => {
    if (link?.open) return;
    if (link) { folder = link.folder; link = null; }
    if (alone) {
      // Only one side may write to the film, so this one lets go before the app takes over.
      if (running > 1 || !(await isOpen())) return;
      folder = alone.folder ?? null;
      await alone.leave();
      alone = null;
      moved = true;
    }
    link = await Link.connect(hello());
  })().finally(() => { joining = null; });

  const run = async (tool: string, input: unknown, signal: AbortSignal): Promise<ToolResult> => {
    running++;
    try {
      const wasShared = link !== null;
      await join();
      if (link) {
        const result = await link.call(tool, input, signal);
        if (moved) result.content.unshift({ type: 'text', text: kind === 'film' ? 'The Jatraa app is open now, so you work in it, next to a person.' : 'The Jatraa app is open now, so you share its page with a person. What you did alone is gone.' });
        moved = false;
        return result;
      }
      alone ??= await workAlone(hello());
      const result = await alone.call(tool, input, signal);
      if (wasShared) result.content.unshift({ type: 'text', text: 'The Jatraa app was closed, so you are working alone now.' });
      return result;
    } finally { running--; }
  };

  for (const [name, { description, does, input }] of Object.entries(tools)) {
    server.registerTool(name, { description, annotations: HINTS[does], inputSchema: z.strictObject(input) }, (args: unknown, { signal }: { signal: AbortSignal }) => run(name, args, signal) as any);
  }

  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; link?.close(); await alone?.leave(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  server.server.onclose = stop;
  process.stdin.on('end', stop);
  // Joining early shows the person that their agent is connected before it does anything.
  server.server.oninitialized = () => {
    const attempt = () => { if (!alone) void join().catch(() => {}); }; // a version mismatch is reported by the next call
    attempt();
    setInterval(attempt, 5000).unref();
  };
  await server.connect(new StdioServerTransport());
}
