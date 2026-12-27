// Who may call the server through Cloudflare. Over Tailscale and on this machine there is no password, as before.
// What comes through Cloudflare Tunnel must carry the token that Cloudflare Access gives after the login, and it is
// checked here too: a tunnel published by mistake without Access lets nobody in.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { isOwnHost, isSameOrigin } from './mcp/guard.ts';

export interface Access {
  /** `<team>.cloudflareaccess.com` */
  teamDomain: string;
  /** the Application Audience (AUD) Tag of the application in Access */
  aud: string;
  /** the public keys of the team; tests give their own, otherwise they are fetched from `teamDomain` */
  keys?: JWTVerifyGetKey;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** came with a valid token of Cloudflare Access */
    viaAccess: boolean;
  }
}

/** Guards every route of the app, the static files too. Without `access` nothing gets in through Cloudflare. */
export function registerAccess(app: FastifyInstance, access?: Access): void {
  const issuer = access && `https://${access.teamDomain}`;
  // keeps the keys and fetches them again when Cloudflare changes them
  const keys = access && (access.keys ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`)));

  app.decorateRequest('viaAccess', false);
  app.addHook('onRequest', async (req, reply) => {
    if (!cameThroughCloudflare(req) && (!access || isOwnHost(req.headers.host))) return;
    if (!access || !keys) return reply.code(403).send({ error: 'access-off', message: 'Достъпът през Cloudflare не е настроен на сървъра.' });

    const token = req.headers['cf-access-jwt-assertion'];
    if (typeof token !== 'string') return reply.code(401).send({ error: 'no-login', message: 'Няма вход през Cloudflare Access.' });
    try {
      await jwtVerify(token, keys, { issuer, audience: access.aud, algorithms: ['RS256'], requiredClaims: ['exp'] });
    } catch (e) {
      if (!keysUnavailable(e)) return reply.code(401).send({ error: 'bad-login', message: 'Входът през Cloudflare Access е невалиден или е изтекъл.' });
      console.error('Cloudflare Access:', e);
      return reply.code(503).send({ error: 'access-down', message: 'Входът не може да се провери: няма връзка с Cloudflare Access.' });
    }
    // the browser sends the login by itself, also for a request that a foreign page makes
    if (!isSameOrigin(req.headers)) return reply.code(403).send({ error: 'foreign-origin', message: 'Заявката идва от чужд произход.' });
    req.viaAccess = true;
  });
}

/** Cloudflare puts these on every request, so a tunnel that rewrites Host to `localhost` is still seen. */
const cameThroughCloudflare = ({ headers }: FastifyRequest) => 'cf-ray' in headers || 'cf-connecting-ip' in headers;

/** The keys could not be fetched, which says nothing about the token. */
const keysUnavailable = (e: unknown) =>
  !(e instanceof errors.JOSEError) || e instanceof errors.JWKSTimeout || e.code === 'ERR_JOSE_GENERIC';
