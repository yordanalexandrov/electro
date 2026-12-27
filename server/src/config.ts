// Server settings from the environment (spec #27, §4.6). Node listens only on
// localhost; `tailscale serve` puts HTTPS in front of it, and Cloudflare Tunnel may too.
import { fileURLToPath } from 'node:url';
import type { Access } from './access.ts';

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  webDist: string;
  /** undefined when the app is not published through Cloudflare */
  access?: Access;
}

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export function readConfig(env: Record<string, string | undefined>): Config {
  const port = env.PORT ? Number(env.PORT) : 18097;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`PORT „${env.PORT}“ не е порт.`);
  return {
    host: env.HOST || '127.0.0.1',
    port,
    dbPath: env.DB_PATH || here('../../data/electro.db'),
    webDist: env.WEB_DIST || here('../../web/dist'),
    access: readAccess(env.ACCESS_TEAM_DOMAIN, env.ACCESS_AUD),
  };
}

function readAccess(teamDomain?: string, aud?: string): Access | undefined {
  if (!teamDomain && !aud) return undefined;
  if (!teamDomain || !aud) throw new Error('ACCESS_TEAM_DOMAIN и ACCESS_AUD вървят заедно: липсва едното.');
  if (!/^[a-z0-9-]+\.cloudflareaccess\.com$/.test(teamDomain)) {
    throw new Error(`ACCESS_TEAM_DOMAIN „${teamDomain}“ не е от вида екип.cloudflareaccess.com.`);
  }
  return { teamDomain, aud };
}
