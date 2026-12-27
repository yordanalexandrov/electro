// For the tests of the MCP tools: the built app over an in-memory database on a free local port, with an
// MCP client connected to it as Claude Code would be. The same app answers the HTTP API, so a test reads
// what a tool did the way the browser sees it.
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { buildApp, type AppOptions } from '../app.ts';
import { openDb } from '../db.ts';

export interface ToolAnswer {
  /** the tool refused */
  refused: boolean;
  /** the answer as Claude reads it */
  text: string;
  /** the answer parsed; undefined for a refusal */
  data: any;
  /** the pictures in the answer, as PNG files */
  pictures: Buffer[];
}

export interface McpTest {
  app: FastifyInstance;
  client: Client;
  /** http://127.0.0.1:<port>/mcp */
  url: string;
  call(tool: string, args?: Record<string, unknown>): Promise<ToolAnswer>;
  /** a request to the HTTP API; the parsed body, null when it is empty */
  api(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, payload?: object): Promise<any>;
  close(): Promise<void>;
}

/** `options` go to `buildApp`: a clock, or a database of the test's own. */
export async function startMcp(options: Partial<AppOptions> = {}): Promise<McpTest> {
  const app = buildApp({ db: openDb(':memory:'), ...options });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const url = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}/mcp`;
  const client = new Client({ name: 'test', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  } catch (e) {
    await app.close();
    throw e;
  }
  return {
    app, client, url,
    async call(name, args = {}) {
      const res = await client.callTool({ name, arguments: args });
      const text = res.content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n');
      const pictures = res.content.flatMap((c) => (c.type === 'image' && c.mimeType === 'image/png' ? [Buffer.from(c.data, 'base64')] : []));
      const refused = res.isError === true;
      return { refused, text, data: refused ? undefined : JSON.parse(text), pictures };
    },
    async api(method, path, payload) {
      const res = await app.inject({ method, url: path, payload });
      if (res.statusCode >= 400) throw new Error(`${method} ${path}: ${res.statusCode} ${res.body}`);
      return res.body ? res.json() : null;
    },
    async close() {
      await client.close();
      await app.close();
    },
  };
}
