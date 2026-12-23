import { chmodSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { callTool, type ToolResult } from './agent.ts';
import type { Session } from './session.ts';

/**
 * How agents reach the open app: one JSON message per line over a local socket that
 * only this user can open. Whoever connects here is an agent, never the human.
 */
const PROTOCOL = 1;

type FromAgent = { hello: { name: string; protocol: number } } | { id: number; tool: string; input: unknown } | { cancel: number };
type FromApp = { welcome: true } | { refused: string } | ({ id: number } & ToolResult);

export function socketPath(): string {
  if (process.env.JATRAA_SOCKET) return process.env.JATRAA_SOCKET;
  const { uid, username } = userInfo();
  if (process.platform === 'win32') return `\\\\.\\pipe\\jatraa-${username}`;
  return process.env.XDG_RUNTIME_DIR ? join(process.env.XDG_RUNTIME_DIR, 'jatraa', 'app.sock') : join(tmpdir(), `jatraa-${uid}`, 'app.sock');
}

const send = (socket: Socket, message: FromAgent | FromApp) => { if (socket.writable) socket.write(`${JSON.stringify(message)}\n`); };

function receive<T>(socket: Socket, handle: (message: T) => void): void {
  socket.setEncoding('utf8');
  createInterface({ input: socket }).on('line', (line) => {
    let message: T;
    try { message = JSON.parse(line) as T; } catch { socket.destroy(); return; }
    handle(message);
  }).on('error', () => {});
}

/** Lets agents join the session. */
export async function listen(session: Session, path = socketPath()): Promise<Server> {
  if (process.platform !== 'win32') {
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const { uid, mode } = lstatSync(dir);
    if (uid !== userInfo().uid) throw new Error(`${dir} belongs to someone else`);
    if (mode & 0o077) chmodSync(dir, 0o700);
    if (await answers(path)) throw new Error('Jatraa is already open');
    rmSync(path, { force: true }); // left behind by a crash
  }
  const server = createServer((socket) => {
    let agent: ReturnType<Session['join']> | undefined;
    const running = new Map<number, AbortController>();
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      for (const abort of running.values()) abort.abort();
      if (agent) session.leave(agent);
    });
    receive<FromAgent>(socket, (message) => {
      if ('hello' in message) {
        if (message.hello.protocol !== PROTOCOL) { send(socket, { refused: 'The Jatraa app and this Jatraa server are different versions. Restart both.' }); return; }
        agent ??= session.join(message.hello.name);
        send(socket, { welcome: true });
      } else if ('cancel' in message) {
        running.get(message.cancel)?.abort();
      } else if (agent) {
        const { id, tool, input } = message;
        const abort = new AbortController();
        running.set(id, abort);
        void callTool(session, agent, tool, input, abort.signal).then((result) => { running.delete(id); send(socket, { id, ...result }); });
      }
    });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject).listen(path, resolve); });
  return server;
}

const answers = (path: string) => new Promise<boolean>((resolve) => {
  const socket = connect(path, () => { socket.destroy(); resolve(true); });
  socket.on('error', () => resolve(false));
});

/** An agent's end of the line to the open app. */
export class Link {
  #socket: Socket;
  #calls = new Map<number, (result: ToolResult) => void>();
  #next = 1;
  open = true;

  private constructor(socket: Socket) {
    this.#socket = socket;
    socket.on('close', () => {
      this.open = false;
      for (const finish of this.#calls.values()) finish({ content: [{ type: 'text', text: 'The Jatraa app was closed. Call again to work without it.' }], isError: true });
    });
  }

  /** Resolves to null when the app is not open. */
  static connect(name: string, path = socketPath()): Promise<Link | null> {
    return new Promise((resolve, reject) => {
      const socket = connect(path);
      socket.on('error', () => socket.destroy());
      socket.on('close', () => resolve(null)); // not running, or gone before it answered
      socket.on('connect', () => send(socket, { hello: { name, protocol: PROTOCOL } }));
      const link = new Link(socket);
      receive<FromApp>(socket, (message) => {
        if ('welcome' in message) resolve(link);
        else if ('refused' in message) { socket.destroy(); reject(new Error(message.refused)); }
        else {
          const { id, ...result } = message;
          link.#calls.get(id)?.(result);
          link.#calls.delete(id);
        }
      });
    });
  }

  call(tool: string, input: unknown, signal?: AbortSignal): Promise<ToolResult> {
    const id = this.#next++;
    return new Promise((resolve) => {
      this.#calls.set(id, resolve);
      signal?.addEventListener('abort', () => send(this.#socket, { cancel: id }), { once: true });
      send(this.#socket, { id, tool, input });
    });
  }

  close(): void { this.#socket.destroy(); }
}
