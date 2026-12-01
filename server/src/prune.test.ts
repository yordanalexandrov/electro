import { beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { openDb, type Db } from './db.ts';
import { prune } from './prune.ts';
import { createVersions, type Versions } from './versions.ts';

let db: Db;
let clock: number;
let versions: Versions;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse('2026-01-01T12:00:00Z');

beforeEach(() => {
  db = openDb(':memory:');
  clock = START;
  versions = createVersions(db, () => new Date(clock));
});

/** an Автоматична Версия made at `at`; each one holds a different document */
let n = 0;
function autoAt(at: number, projectId = 'P1') {
  clock = at;
  return versions.auto(projectId, ++n, JSON.stringify({ n }))!.id;
}

const ids = (projectId = 'P1') => versions.list(projectId).map((v) => v.id).sort();

describe('чистене на Версии', () => {
  it('keeps every Автоматична Версия of the last 7 days', () => {
    const kept = [autoAt(START), autoAt(START + 1 * HOUR), autoAt(START + 3 * DAY), autoAt(START + 3 * DAY + HOUR)];
    prune(db, new Date(START + 7 * DAY));
    expect(ids()).toEqual(kept.sort());
  });

  it('past 7 days keeps only the newest Автоматична Версия of each day', () => {
    // 2026-01-01 and 2026-01-02 (UTC), both more than 7 days before `now`
    autoAt(Date.parse('2026-01-01T08:00:00Z'));
    const lastOfFirst = autoAt(Date.parse('2026-01-01T23:30:00Z'));
    autoAt(Date.parse('2026-01-02T00:10:00Z'));
    const lastOfSecond = autoAt(Date.parse('2026-01-02T17:00:00Z'));
    const recent = autoAt(Date.parse('2026-01-20T09:00:00Z'));

    const pruned = prune(db, new Date('2026-01-20T10:00:00Z'));
    expect(ids()).toEqual([lastOfFirst, lastOfSecond, recent].sort());
    expect(pruned.versions).toBe(2);
  });

  it('removes every Автоматична Версия older than 90 days, the newest of its day too', () => {
    autoAt(Date.parse('2026-01-01T08:00:00Z'));
    const day90 = autoAt(Date.parse('2026-01-02T08:00:00Z'));

    prune(db, new Date('2026-04-02T07:00:00Z'));
    expect(ids()).toEqual([day90]);
  });

  it('keeps an Именувана Версия however old, and it does not count as the newest of its day', () => {
    autoAt(Date.parse('2026-01-01T08:00:00Z'));
    const lastAuto = autoAt(Date.parse('2026-01-01T09:00:00Z'));
    clock = Date.parse('2026-01-01T10:00:00Z');
    const named = versions.named('P1', 99, '{}', 'преди ремонта').id;
    const renamed = autoAt(Date.parse('2026-01-01T11:00:00Z'));
    versions.rename('P1', renamed, 'с име');

    prune(db, new Date('2026-02-01T12:00:00Z'));
    expect(ids()).toEqual([lastAuto, named, renamed].sort());

    prune(db, new Date('2027-01-01T12:00:00Z'));
    expect(ids()).toEqual([named, renamed].sort());
  });

  it('looks at each Project on its own', () => {
    const a = autoAt(Date.parse('2026-01-01T08:00:00Z'), 'A');
    const b = autoAt(Date.parse('2026-01-01T07:00:00Z'), 'B');
    prune(db, new Date('2026-02-01T12:00:00Z'));
    expect([...ids('A'), ...ids('B')]).toEqual([a, b]);
  });
});

describe('чистене на Изтрити Проекти', () => {
  let app: FastifyInstance;
  beforeEach(async () => {
    app = buildApp({ db, now: () => new Date(clock) });
    await app.ready();
    return () => app.close();
  });

  async function req(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
    const res = await app.inject({ method, url, payload });
    return res.statusCode === 204 ? undefined : res.json();
  }

  /** a Project with an Именувана Версия, deleted at `at` */
  async function deletedAt(at: number, name: string) {
    clock = at;
    const { id } = await req('POST', '/api/projects', { name, from: 'empty' });
    await req('POST', `/api/projects/${id}/versions`, { label: 'първа' });
    await req('DELETE', `/api/projects/${id}`);
    return id as string;
  }
  const names = async () => ((await req('GET', '/api/projects')) as { name: string }[]).map((p) => p.name).sort();

  it('removes an Изтрит Проект not opened for 90 days, with its Версии', async () => {
    const old = await deletedAt(START, 'стар');
    const now = START + 91 * DAY;

    const pruned = prune(db, new Date(now));
    expect(pruned.projects).toBe(1);
    expect(await names()).toEqual([]);
    expect(versions.list(old)).toEqual([]);
  });

  it('keeps an Изтрит Проект opened or deleted in the last 90 days, and every Project not deleted', async () => {
    await deletedAt(START, 'отворен');
    const opened = (await req('GET', '/api/projects')) as { id: string }[];
    await deletedAt(START + 10 * DAY, 'изтрит наскоро');
    clock = START + 20 * DAY;
    await req('GET', `/api/projects/${opened[0].id}`);
    await req('POST', '/api/projects', { name: 'жив', from: 'empty' });

    prune(db, new Date(START + 95 * DAY));
    expect(await names()).toEqual(['жив', 'изтрит наскоро', 'отворен']);
  });

  it('counts the deletion like an opening, so an Изтрит Проект always has 90 days to come back', async () => {
    clock = START;
    const { id } = await req('POST', '/api/projects', { name: 'отворен отдавна', from: 'empty' });
    await req('GET', `/api/projects/${id}`);
    clock = START + 200 * DAY;
    await req('DELETE', `/api/projects/${id}`);

    prune(db, new Date(START + 289 * DAY));
    expect(await names()).toEqual(['отворен отдавна']);
    prune(db, new Date(START + 291 * DAY));
    expect(await names()).toEqual([]);
  });
});
