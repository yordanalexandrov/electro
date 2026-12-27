// The MCP server (spec #140): Claude Code works with the Projects through it. Streamable HTTP without sessions:
// every request gets a fresh McpServer with the tools of `tools/index.ts`. Like the HTTP API it has no
// password of its own; it is reached through Tailscale, or through Cloudflare with a login (`access.ts`).
import type { FastifyInstance } from 'fastify';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import type { ClaudeProjects } from '../projects.ts';
import { guardOrigin } from './guard.ts';
import { INSTRUCTIONS } from './instructions.ts';
import type { ToolContext } from './tool.ts';
import { TOOLS } from './tools/index.ts';

/** Serves MCP at `/mcp` of the app. */
export function registerMcp(app: FastifyInstance, projects: ClaudeProjects): void {
  const ctx: ToolContext = { projects };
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
