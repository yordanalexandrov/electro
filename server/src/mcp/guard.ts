// Who may call `/mcp`. There is no password, so a page open in a browser that can reach the server must not
// get in: by its Origin (a foreign site), or by a Host that is not of the app (DNS rebinding: a foreign name
// pointed at this address, whose Origin then matches it). Claude Code sends no Origin.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { localhostAllowedHostnames, validateHostHeader } from '@modelcontextprotocol/server';

/** The names Tailscale gives: only Tailscale answers for them in DNS, so nobody can point one at this address. */
const TAILSCALE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/;

export async function guardOrigin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const { host, origin } = req.headers;
  const name = host?.replace(/:\d+$/, '').toLowerCase() ?? '';
  if (!validateHostHeader(host, TAILSCALE.test(name) ? [name] : localhostAllowedHostnames()).ok) {
    return refuse(reply, 'Адресът на заявката не е на приложението.');
  }
  if (origin !== undefined && originHost(origin) !== host!.toLowerCase()) return refuse(reply, 'Заявката идва от чужд произход.');
}

/** `host:port` of an Origin, null when it is not one (`null` from a sandboxed page). */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

async function refuse(reply: FastifyReply, message: string): Promise<void> {
  await reply.code(403).send({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });
}
