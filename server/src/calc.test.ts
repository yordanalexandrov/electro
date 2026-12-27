// The calculations of @electro/shared on the server (#141).
import { execFile } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Project } from '@electro/shared';
import { bom } from '@electro/shared/bom.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';

const run = promisify(execFile);

describe('the sample flat as the server stores it', () => {
  let app: FastifyInstance;
  let P: Project;
  beforeEach(async () => {
    app = buildApp({ db: openDb(':memory:') });
    const { id } = (await app.inject({ method: 'POST', url: '/api/projects', payload: { name: 'Пример', from: 'sample' } })).json();
    P = (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json().data;
  });
  afterEach(() => app.close());

  it('goes through the Проверки', () => {
    const r = checkReport(P);
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => `${w.check.id} ${w.name}`)).toEqual(['В10в Табло Табло', 'В10а Верига Q2 Контакти', 'В10а Верига Q3 Печка', 'В10а Верига Q4 Бойлер']);
    expect(r.unresolved).toEqual([]);
  });

  it('gives its Количествена сметка', () => {
    const lines = bom(P, 'total').flatMap((g) => g.lines);
    const qty = (key: string) => lines.find((l) => l.key === key)?.qty.value;
    // the главен прекъсвач, the ДТЗ, an автомат for each of the four Вериги, and the four кутии РК1–РК4
    expect(lines.filter((l) => l.key.startsWith('breaker:')).map((l) => [l.key, l.qty.value])).toEqual([
      ['breaker:main:40:2P', 1], ['breaker:rcd:40:30:A:2P', 1],
      ['breaker:mcb:B10:1P+N', 1], ['breaker:mcb:B16:1P+N', 1], ['breaker:mcb:B20:1P+N', 1], ['breaker:mcb:B32:1P+N', 1],
    ]);
    expect(qty('box:junction:plaster:100x100')).toBe(4);
    expect(qty('cable:СВТ:3x1.5')).toBe(57);
  });
});

describe('@electro/shared in plain Node', () => {
  // vitest compiles TypeScript itself; the server runs the sources as they are, by type stripping.
  // Each module in a process of its own, as the first one loaded: the calculations import each other in circles.
  const dir = fileURLToPath(new URL('../../shared/src/', import.meta.url));
  const modules = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));

  it('loads every module first, without a build step', async () => {
    expect(modules).toContain('validate.ts');
    const cwd = fileURLToPath(new URL('.', import.meta.url));
    await Promise.all(modules.map((f) => run(process.execPath, ['--input-type=module', '-e', `await import('@electro/shared/${f}')`], { cwd })));
  }, 60_000);
});
