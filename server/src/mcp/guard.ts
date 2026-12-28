// Who may call `/mcp`. There is no password, so a page open in a browser that can reach the server must not
// get in: by its Origin (a foreign site), or by a Host that is not of the app (DNS rebinding: a foreign name
// pointed at this address, whose Origin then matches it). Claude Code sends no Origin. A request with a login of
// Cloudflare Access (`access.ts`) comes under the public name of the app, so there only the Origin is checked.
import type { IncomingHttpHeaders } from 'node:http';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { localhostAllowedHostnames, validateHostHeader } from '@modelcontextprotocol/server';

/** The names Tailscale gives: only Tailscale answers for them in DNS, so nobody can point one at this address. */
const TAILSCALE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.ts\.net$/;

export async function guardOrigin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (!req.viaAccess && !isOwnHost(req.headers.host)) return refuse(reply, 'Адресът на заявката не е на приложението.');
  if (!isSameOrigin(req.headers)) return refuse(reply, 'Заявката идва от чужд произход.');
}

/** The Host is this machine or a name in Tailscale. */
export function isOwnHost(host: string | undefined): boolean {
  const name = host?.replace(/:\d+$/, '').toLowerCase() ?? '';
  return validateHostHeader(host, TAILSCALE.test(name) ? [name] : localhostAllowedHostnames()).ok;
}

/** The request has no Origin or comes from a page of the app itself. */
export function isSameOrigin({ host, origin }: IncomingHttpHeaders): boolean {
  return origin === undefined || originHost(origin) === host?.toLowerCase();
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
