// Starts the server: the API and the built frontend in one Node process.
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildApp } from './app.ts';
import { readConfig } from './config.ts';
import { openDb } from './db.ts';

const config = readConfig(process.env);
mkdirSync(dirname(config.dbPath), { recursive: true });
const app = buildApp({
  db: openDb(config.dbPath),
  webDist: existsSync(config.webDist) ? config.webDist : undefined,
  access: config.access,
});
await app.listen({ host: config.host, port: config.port });
console.log(`electro: http://${config.host}:${config.port} (база ${config.dbPath})`);
