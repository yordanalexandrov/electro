import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWTVerifyGetKey } from 'jose';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';

const teamDomain = 'team.cloudflareaccess.com', aud = 'electro-aud', host = 'electro.example.com';
let key: CryptoKey, foreignKey: CryptoKey, keys: JWTVerifyGetKey, app: FastifyInstance;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  foreignKey = (await generateKeyPair('RS256')).privateKey;
  keys = createLocalJWKSet({ keys: [{ ...await exportJWK(pair.publicKey), kid: 'k', alg: 'RS256' }] });
});
afterEach(() => app.close());

const start = (access: boolean, from = keys) => { app = buildApp({ db: openDb(':memory:'), access: access ? { teamDomain, aud, keys: from } : undefined }); };

function token({ iss = `https://${teamDomain}`, to = aud, exp = '1h' as string | number | null, by = key } = {}) {
  const jwt = new SignJWT({ email: 'me@example.com' }).setProtectedHeader({ alg: 'RS256', kid: 'k' }).setIssuer(iss).setAudience(to);
  return (exp === null ? jwt : jwt.setExpirationTime(exp)).sign(by);
}

const get = async (headers: Record<string, string>, url = '/api/projects') => (await app.inject({ url, headers })).statusCode;
const cloudflare = (jwt?: string) => ({ host, 'cf-ray': '1-SOF', ...(jwt && { 'cf-access-jwt-assertion': jwt }) });
const mcp = async (headers: Record<string, string>) => (await app.inject({
  method: 'POST', url: '/mcp', headers: { accept: 'application/json, text/event-stream', ...headers },
  payload: { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude', version: '1' } } },
})).statusCode;

describe('Cloudflare Access', () => {
  it('lets a login in to the API and to MCP', async () => {
    start(true);
    const headers = cloudflare(await token());
    expect(await get(headers)).toBe(200);
    expect(await mcp(headers)).toBe(200);
  });

  it('asks nothing of Tailscale and of this machine', async () => {
    start(true);
    for (const own of ['127.0.0.1:18097', 'localhost:18097', 'electro.example.ts.net']) {
      expect(await get({ host: own }), own).toBe(200);
      expect(await mcp({ host: own }), own).toBe(200);
    }
  });

  it('refuses a request without a login, on every route', async () => {
    start(true);
    for (const url of ['/', '/api/health', '/api/projects', '/mcp', '/no-such']) expect(await get(cloudflare(), url), url).toBe(401);
    expect(await get({ host }), 'a foreign Host, not marked by Cloudflare').toBe(401);
    expect(await get({ host: 'localhost', 'cf-ray': '1-SOF' }), 'a tunnel that rewrites Host').toBe(401);
    expect(await get({ host: 'localhost', 'cf-connecting-ip': '192.0.2.1' })).toBe(401);
  });

  it('refuses a token that is not of this application, is out of date or is not signed by Cloudflare', async () => {
    start(true);
    const bad = {
      aud: await token({ to: 'other' }), iss: await token({ iss: 'https://other.cloudflareaccess.com' }),
      old: await token({ exp: 1 }), endless: await token({ exp: null }), key: await token({ by: foreignKey }), text: 'x',
    };
    for (const [what, jwt] of Object.entries(bad)) expect(await get(cloudflare(jwt)), what).toBe(401);
  });

  it('refuses a foreign page that uses the login of the browser', async () => {
    start(true);
    const headers = cloudflare(await token());
    expect(await get({ ...headers, origin: `https://${host}` })).toBe(200);
    expect(await get({ ...headers, origin: 'https://evil.example' })).toBe(403);
    expect(await mcp({ ...headers, origin: 'https://evil.example' })).toBe(403);
  });

  it('tells keys that cannot be fetched from a bad login', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    start(true, async () => { throw new TypeError('fetch failed'); });
    expect(await get(cloudflare(await token()))).toBe(503);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('lets nothing in through Cloudflare when it is not set up', async () => {
    start(false);
    expect(await get(cloudflare(await token()))).toBe(403);
    expect(await get({ host: 'electro.example.ts.net' })).toBe(200);
  });
});
