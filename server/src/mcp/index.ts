// The MCP server (spec #140): Claude Code reads the Projects through it. Streamable HTTP without sessions:
// every request gets a fresh McpServer with the tools of `tools/index.ts`. Like the HTTP API it has no
// password of its own; it is reached only through Tailscale.
import type { FastifyInstance } from 'fastify';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { Db } from '../db.ts';
import { guardOrigin } from './guard.ts';
import { INSTRUCTIONS } from './instructions.ts';
import { createProjectReader } from './projects.ts';
import type { ToolContext } from './tool.ts';
import { TOOLS } from './tools/index.ts';

/** Serves MCP at `/mcp` of the app. */
export function registerMcp(app: FastifyInstance, { db }: { db: Db }): void {
  const ctx: ToolContext = { projects: createProjectReader(db) };
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: 'electro', title: 'Ремонт', version: '1.0.0' }, { instructions: INSTRUCTIONS });
    for (const tool of TOOLS) tool.register(server, ctx);
    return server;
  });
  const serve = toNodeHandler(handler);

  app.all('/mcp', { onRequest: guardOrigin }, async (req, reply) => {
    // the handler of the SDK writes the response itself
    reply.hijack();
    await serve(req.raw, reply.raw, req.body);
  });
  app.addHook('onClose', () => handler.close());
}
