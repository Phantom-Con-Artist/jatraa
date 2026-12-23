import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { callTool, INSTRUCTIONS, TOOLS, type ToolResult } from './agent.ts';
import { Link } from './link.ts';
import { Session, type Agent } from './session.ts';

const NAMES: Record<string, string> = { 'claude-code': 'Claude Code', 'claude-ai': 'Claude' };

/** Serves agents. They share the page in the Jatraa app while it is open, and otherwise get one of their own. */
export async function serve(): Promise<void> {
  const server = new McpServer({ name: 'jatraa', version: '0.2.0' }, { instructions: INSTRUCTIONS });
  let link: Link | null = null;
  let alone: { session: Session; agent: Agent } | null = null;

  let joining: Promise<void> | null = null;
  const join = () => joining ??= (async () => {
    if (link?.open) return;
    const name = server.server.getClientVersion()?.name;
    link = await Link.connect((name && NAMES[name]) ?? name ?? 'An agent');
  })().finally(() => { joining = null; });

  const run = async (tool: string, input: unknown, signal: AbortSignal): Promise<ToolResult> => {
    const wasShared = link !== null;
    await join();
    if (link) {
      const moved = alone !== null;
      await alone?.session.close();
      alone = null;
      const result = await link.call(tool, input, signal);
      if (moved) result.content.unshift({ type: 'text', text: 'The Jatraa app is open now, so you share its page with a person. What you did alone is gone.' });
      return result;
    }
    if (!alone) {
      const session = new Session();
      alone = { session, agent: session.join('alone') };
    }
    const result = await callTool(alone.session, alone.agent, tool, input, signal);
    if (wasShared) result.content.unshift({ type: 'text', text: 'The Jatraa app was closed, so you are working alone now.' });
    return result;
  };

  for (const [name, { description, input }] of Object.entries(TOOLS)) {
    server.registerTool(name, { description, inputSchema: input }, (args: unknown, { signal }: { signal: AbortSignal }) => run(name, args, signal) as any);
  }

  const stop = async () => { link?.close(); await alone?.session.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  server.server.onclose = stop;
  process.stdin.on('end', stop);
  // Joining early shows the person that their agent is connected before it does anything.
  server.server.oninitialized = () => {
    const attempt = () => void join().catch(() => {}); // a version mismatch is reported by the next call
    attempt();
    setInterval(attempt, 5000).unref();
  };
  await server.connect(new StdioServerTransport());
}
