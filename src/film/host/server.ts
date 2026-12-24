import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname } from 'node:path';

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.json': 'application/json', '.map': 'application/json', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.txt': 'text/plain; charset=utf-8', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
export type Handler = (request: IncomingMessage, response: ServerResponse, rest: string[], query: URLSearchParams) => void | Promise<void>;

/** Raised for something the caller asked for that is not there. */
export class NotFound extends Error {}

export async function readBody(request: IncomingMessage, most = 1 << 30): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request as AsyncIterable<Buffer>) { size += part.length; if (size > most) throw new Error('too much data'); parts.push(part); }
  return Buffer.concat(parts, size);
}

export async function sendFile(response: ServerResponse, path: string, request?: IncomingMessage, type = TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream') {
  const info = await stat(path).catch(() => null);
  if (!info?.isFile()) throw new NotFound('there is no such file');
  const headers: Record<string, string | number> = { 'content-type': type, 'cache-control': 'no-cache', 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request?.headers.range ?? '');
  const from = range?.[1] ? Number(range[1]) : 0;
  const to = range?.[2] ? Math.min(info.size - 1, Number(range[2])) : info.size - 1;
  if (range && from <= to) headers['content-range'] = `bytes ${from}-${to}/${info.size}`;
  response.writeHead(range ? 206 : 200, { ...headers, 'content-length': Math.max(0, to - from + 1) });
  if (info.size === 0) { response.end(); return; }
  createReadStream(path, { start: from, end: to }).on('error', () => response.destroy()).pipe(response);
}

/** Serves this computer only, and only those who know the secret in the address. */
export class LocalServer {
  readonly url: string;
  readonly #server: Server;
  readonly #handlers = new Map<string, Handler>();

  private constructor(server: Server, secret: string) {
    this.#server = server;
    this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/${secret}/`;
  }

  static async start(): Promise<LocalServer> {
    const secret = randomBytes(18).toString('base64url');
    let own: LocalServer | null = null;
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const [, key, name, ...rest] = url.pathname.split('/').map((p) => { try { return decodeURIComponent(p); } catch { return ''; } });
      response.setHeader('access-control-allow-origin', '*');
      response.setHeader('access-control-allow-headers', '*');
      const handler = key === secret && own ? own.#handlers.get(name ?? '') : undefined;
      if (request.method === 'OPTIONS') { response.writeHead(204).end(); return; }
      if (!handler) { response.writeHead(404).end(); return; }
      // Handlers may throw at once or later: neither may ever stop the program or leave a caller waiting.
      (async () => handler(request, response, rest, url.searchParams))().catch((error: Error) => {
        if (response.headersSent) response.destroy(); else response.writeHead(error instanceof NotFound ? 404 : 500, { 'content-type': 'text/plain; charset=utf-8' }).end(error.message);
      });
    });
    server.keepAliveTimeout = 60_000;
    await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    server.unref();
    own = new LocalServer(server, secret);
    return own;
  }

  on(name: string, handler: Handler) { this.#handlers.set(name, handler); }
  off(name: string) { this.#handlers.delete(name); }
  close() { this.#server.closeAllConnections(); this.#server.close(); }
}
