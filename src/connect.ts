/** What starts Jatraa for an agent. */
export interface Setup { command: string; args: string[]; env: Record<string, string> }
/** A program that agents run in: what to paste, and where. */
export interface Client { id: string; name: string; where: string; text: string }

/** For every program known, how it gets Jatraa as an MCP server. The window and the command line both show this. */
export function clients({ command, args, env }: Setup, { name = 'jatraa', windows = false }: { name?: string; windows?: boolean } = {}): Client[] {
  const plain = windows ? /^[\w.\\/:@=+-]+$/ : /^[\w./:@=+-]+$/;
  const quote = (word: string) => (plain.test(word) ? word : windows ? `"${word}"` : `'${word.replaceAll("'", "'\\''")}'`);
  const run = [command, ...args].map(quote).join(' ');
  const variables = (flag: string) => Object.entries(env).map(([key, value]) => `${flag} ${key}=${quote(value)} `).join('');
  const server = { command, args, ...(Object.keys(env).length ? { env } : {}) };
  const settings = (key: string, value: object = server) => JSON.stringify({ [key]: { [name]: value } }, null, 2);

  const terminal = 'Run this once in a terminal, then start a new session.';
  const home = windows ? '%USERPROFILE%\\' : '~/';
  return [
    // The name comes before the variables, or Claude Code would read it as one more of them.
    { id: 'claude', name: 'Claude Code', where: terminal, text: `claude mcp add --scope user ${name} ${variables('-e')}-- ${run}` },
    { id: 'codex', name: 'Codex', where: `${terminal} Codex asks before Jatraa changes a film or adds a file. “Allow and don't ask me again” lets it work by itself.`, text: `codex mcp add ${name} ${variables('--env')}-- ${run}` },
    { id: 'cursor', name: 'Cursor', where: `Add this to ${home}${windows ? '.cursor\\mcp.json' : '.cursor/mcp.json'}.`, text: settings('mcpServers') },
    // Quotes inside quotes do not survive the terminals of Windows.
    windows
      ? { id: 'vscode', name: 'VS Code', where: 'Add this to your mcp.json. The command “MCP: Open User Configuration” opens it.', text: settings('servers', { type: 'stdio', ...server }) }
      : { id: 'vscode', name: 'VS Code', where: 'Run this once in a terminal, then use Copilot in agent mode.', text: `code --add-mcp ${quote(JSON.stringify({ name, ...server }))}` },
    { id: 'gemini', name: 'Gemini CLI', where: terminal, text: `gemini mcp add --scope user ${variables('-e')}${name} ${run}` },
    { id: 'opencode', name: 'opencode', where: terminal, text: `opencode mcp add ${name} --global ${variables('--env')}-- ${run}` },
    { id: 'desktop', name: 'Claude Desktop', where: 'Add this to claude_desktop_config.json (Settings, Developer, Edit Config), then start Claude again.', text: settings('mcpServers') },
    { id: 'zed', name: 'Zed', where: 'Add this to your settings file. The command “zed: open settings file” opens it.', text: settings('context_servers') },
    { id: 'other', name: 'Another agent', where: 'Most agents take this in their MCP settings.', text: settings('mcpServers') },
  ];
}

/** Something to begin with. */
export const FIRST_WORDS = 'Use Jatraa to make a 10 second film that introduces my project. One idea, bold type, one move nobody expects, and sound on the hit. Show me stills before you animate.';
