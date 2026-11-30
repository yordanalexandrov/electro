// Server settings from the environment (spec #27, §4.6). Node listens only on
// localhost; `tailscale serve` puts HTTPS in front of it.
import { fileURLToPath } from 'node:url';

export interface Config {
  host: string;
  port: number;
  dbPath: string;
  webDist: string;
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
  };
}
