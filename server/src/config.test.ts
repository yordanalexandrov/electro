import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

describe('readConfig', () => {
  it('listens only on 127.0.0.1:18097 by default, so Node is never on the Tailscale address', () => {
    expect(readConfig({})).toMatchObject({ host: '127.0.0.1', port: 18097 });
  });

  it('takes HOST, PORT and DB_PATH from the environment', () => {
    expect(readConfig({ HOST: '0.0.0.0', PORT: '3000', DB_PATH: '/data/x.db' })).toMatchObject({ host: '0.0.0.0', port: 3000, dbPath: '/data/x.db' });
  });

  it('takes Cloudflare Access only whole', () => {
    const ACCESS_TEAM_DOMAIN = 'team.cloudflareaccess.com', ACCESS_AUD = 'aud';
    expect(readConfig({ ACCESS_TEAM_DOMAIN, ACCESS_AUD }).access).toEqual({ teamDomain: ACCESS_TEAM_DOMAIN, aud: ACCESS_AUD });
    // docker compose gives empty strings for what is not set
    expect(readConfig({ ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' }).access).toBeUndefined();
    expect(() => readConfig({ ACCESS_TEAM_DOMAIN })).toThrow();
    expect(() => readConfig({ ACCESS_AUD })).toThrow();
    expect(() => readConfig({ ACCESS_TEAM_DOMAIN: `https://${ACCESS_TEAM_DOMAIN}`, ACCESS_AUD })).toThrow();
  });

  it('refuses a PORT that is not a port', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow();
  });
});
