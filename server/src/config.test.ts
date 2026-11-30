import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

describe('readConfig', () => {
  it('listens only on 127.0.0.1:18097 by default, so Node is never on the Tailscale address', () => {
    expect(readConfig({})).toMatchObject({ host: '127.0.0.1', port: 18097 });
  });

  it('takes HOST, PORT and DB_PATH from the environment', () => {
    expect(readConfig({ HOST: '0.0.0.0', PORT: '3000', DB_PATH: '/data/x.db' })).toMatchObject({ host: '0.0.0.0', port: 3000, dbPath: '/data/x.db' });
  });

  it('refuses a PORT that is not a port', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow();
  });
});
