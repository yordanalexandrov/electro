import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { openDb, type Db } from './db.ts';
import { createVersions } from './versions.ts';

let app: FastifyInstance;
let db: Db;
let clock: number;
const MIN = 60_000;

beforeEach(async () => {
  clock = Date.parse('2026-12-01T10:00:00Z');
  db = openDb(':memory:');
  app = buildApp({ db, now: () => new Date(clock) });
  await app.ready();
});
afterEach(() => app.close());

const wall = { id: 'W1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' };

async function req(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object) {
  const res = await app.inject({ method, url, payload });
  return { status: res.statusCode, body: res.statusCode === 204 ? undefined : res.json() };
}

async function project(name = 'Баня') {
  const { body } = await req('POST', '/api/projects', { name, from: 'empty' });
  const { body: full } = await req('GET', `/api/projects/${body.id}`);
  return full as { id: string; rev: number; data: Record<string, unknown> };
}

const versions = async (id: string) => (await req('GET', `/api/projects/${id}/versions`)).body;
const withWalls = (data: object, walls: object[]) => ({ ...data, layout: { walls } });

describe('Именувана Версия', () => {
  it('„Запази версия“ keeps the current state under the given name, listed without data', async () => {
    const p = await project();
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });

    const { status, body } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'преди ремонта' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ kind: 'named', label: 'преди ремонта', rev: 2 });

    const [newest] = await versions(p.id);
    expect(newest).toEqual({ id: body.id, kind: 'named', label: 'преди ремонта', rev: 2, createdAt: '2026-12-01T10:00:00.000Z' });
    const { body: one } = await req('GET', `/api/projects/${p.id}/versions/${body.id}`);
    expect(one.data.layout.walls).toEqual([wall]);
  });

  it('needs a name', async () => {
    const p = await project();
    expect((await req('POST', `/api/projects/${p.id}/versions`, { label: ' ' })).status).toBe(400);
    expect(await versions(p.id)).toEqual([]);
  });
});

describe('Автоматична Версия при запис', () => {
  it('keeps the state before a PUT when the newest Версия is older than 10 minutes', async () => {
    const p = await project();
    const one = withWalls(p.data, [wall]);
    const two = withWalls(p.data, [wall, { ...wall, id: 'W2' }]);

    // no Версия yet: the state before the first write is kept
    expect((await req('PUT', `/api/projects/${p.id}`, { data: one, baseRev: 1 })).status).toBe(200);
    expect(await versions(p.id)).toMatchObject([{ kind: 'auto', label: null, rev: 1 }]);

    // within 10 minutes of it: nothing new
    clock += 9 * MIN;
    await req('PUT', `/api/projects/${p.id}`, { data: two, baseRev: 2 });
    expect(await versions(p.id)).toHaveLength(1);

    // past 10 minutes: the state before this write, which is rev 3
    clock += 2 * MIN;
    await req('PUT', `/api/projects/${p.id}`, { data: one, baseRev: 3 });
    const list = await versions(p.id);
    expect(list).toMatchObject([{ kind: 'auto', rev: 3 }, { kind: 'auto', rev: 1 }]);
    const { body: kept } = await req('GET', `/api/projects/${p.id}/versions/${list[0].id}`);
    expect(kept.data.layout.walls).toHaveLength(2);
  });

  it('counts an Именувана Версия as the newest one', async () => {
    const p = await project();
    await req('POST', `/api/projects/${p.id}/versions`, { label: 'начало' });
    clock += 5 * MIN;
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });
    expect(await versions(p.id)).toMatchObject([{ kind: 'named' }]);
  });
});

describe('Автоматична Версия при Конфликт', () => {
  it('keeps the document a 409 turned away, named after the device that sent it', async () => {
    const p = await project();
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });
    const mine = withWalls(p.data, [{ ...wall, id: 'W7' }]);

    const { status } = await req('PUT', `/api/projects/${p.id}`, { data: mine, baseRev: 1, device: 'телефона' });
    expect(status).toBe(409);
    const [newest] = await versions(p.id);
    expect(newest).toMatchObject({ kind: 'auto', label: 'преди Конфликт, от телефона', rev: 1 });
    const { body } = await req('GET', `/api/projects/${p.id}/versions/${newest.id}`);
    expect(body.data.layout.walls).toEqual([{ ...wall, id: 'W7' }]);

    // the same turned-away document again (a retry) is not kept twice
    await req('PUT', `/api/projects/${p.id}`, { data: mine, baseRev: 1, device: 'телефона' });
    expect((await versions(p.id)).filter((v: { label: string | null }) => v.label?.includes('Конфликт'))).toHaveLength(1);
  });

  it('„Презапиши с моето“: `keep` keeps the state it overwrites, whatever the 10 minutes say', async () => {
    const p = await project();
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });
    const mine = withWalls(p.data, []);

    const res = await req('PUT', `/api/projects/${p.id}`, { data: mine, baseRev: 2, keep: 'преди Конфликт, презаписано от компютъра' });
    expect(res).toEqual({ status: 200, body: { rev: 3 } });
    const [newest] = await versions(p.id);
    expect(newest).toMatchObject({ kind: 'auto', label: 'преди Конфликт, презаписано от компютъра', rev: 2 });
    const { body } = await req('GET', `/api/projects/${p.id}/versions/${newest.id}`);
    expect(body.data.layout.walls).toEqual([wall]);
  });
});

describe('PATCH and DELETE a Версия', () => {
  it('naming an Автоматична Версия makes it Именувана', async () => {
    const p = await project();
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });
    const [auto] = await versions(p.id);

    const { status, body } = await req('PATCH', `/api/projects/${p.id}/versions/${auto.id}`, { label: 'празна' });
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: auto.id, kind: 'named', label: 'празна' });
    expect(await versions(p.id)).toMatchObject([{ id: auto.id, kind: 'named', label: 'празна' }]);
    expect((await req('PATCH', `/api/projects/${p.id}/versions/${auto.id}`, { label: '' })).status).toBe(400);
  });

  it('deletes a Версия', async () => {
    const p = await project();
    const { body: v } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'А' });
    expect((await req('DELETE', `/api/projects/${p.id}/versions/${v.id}`)).status).toBe(204);
    expect(await versions(p.id)).toEqual([]);
    expect((await req('DELETE', `/api/projects/${p.id}/versions/${v.id}`)).status).toBe(404);
  });

  it('„Изтрий завинаги“ on the Project takes its Версии with it, and only its own', async () => {
    const a = await project('А');
    const b = await project('Б');
    await req('POST', `/api/projects/${a.id}/versions`, { label: 'А' });
    await req('POST', `/api/projects/${b.id}/versions`, { label: 'Б' });
    await req('DELETE', `/api/projects/${a.id}?forever=1`);
    // the Project is gone from the API, so its history is read from the store
    const store = createVersions(db, () => new Date(clock));
    expect(store.list(a.id)).toEqual([]);
    expect(store.list(b.id)).toHaveLength(1);
  });

  it('answers 404 for a Версия of another Project', async () => {
    const a = await project('А');
    const b = await project('Б');
    const { body: v } = await req('POST', `/api/projects/${a.id}/versions`, { label: 'А' });
    expect((await req('GET', `/api/projects/${b.id}/versions/${v.id}`)).status).toBe(404);
    expect((await req('PATCH', `/api/projects/${b.id}/versions/${v.id}`, { label: 'x' })).status).toBe(404);
    expect((await req('DELETE', `/api/projects/${b.id}/versions/${v.id}`)).status).toBe(404);
  });
});

describe('Възстановяване на Версия', () => {
  it('makes the Версия the next rev and keeps the current state as an Автоматична Версия first', async () => {
    const p = await project();
    const { body: start } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'празна' });
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });

    const { status, body } = await req('POST', `/api/projects/${p.id}/versions/${start.id}/restore`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ id: p.id, rev: 3, data: { layout: { walls: [] } } });
    expect(await req('GET', `/api/projects/${p.id}`)).toMatchObject({ body: { rev: 3, data: { layout: { walls: [] } } } });

    // nothing is lost: the state it replaced is the newest Версия, and the restored one is still there
    const list = await versions(p.id);
    expect(list[0]).toMatchObject({ kind: 'auto', label: 'преди възстановяване на „празна“', rev: 2 });
    const { body: before } = await req('GET', `/api/projects/${p.id}/versions/${list[0].id}`);
    expect(before.data.layout.walls).toEqual([wall]);
    expect(list.map((v: { id: string }) => v.id)).toContain(start.id);
  });

  it('keeps the Project`s current name', async () => {
    const p = await project('Баня');
    const { body: v } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'А' });
    await req('PATCH', `/api/projects/${p.id}`, { name: 'Голяма баня' });
    const { body } = await req('POST', `/api/projects/${p.id}/versions/${v.id}/restore`);
    expect(body).toMatchObject({ name: 'Голяма баня', data: { name: 'Голяма баня' } });
  });

  // a socket, a switch and a lamp as every schema before v6 kept them
  const oldWall = { id: 'W1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1 };
  const oldDevices = [
    { id: 'D1', type: 'socket', name: 'К1', wallId: 'W1', t: 0.5, side: 1, z: 0.3 },
    { id: 'D2', type: 'switch', name: 'Кл1', wallId: 'W1', t: 0.8, side: 1, z: 1.1 },
    { id: 'D3', type: 'light', name: 'Л1', wallId: null, x: 1, y: 1, z: null },
  ];
  const kept = {
    3: { v: 3, name: 'Баня', H: 2.7, walls: [oldWall], devices: oldDevices, cables: [], seq: {} },
    4: { v: 4, name: 'Баня', layout: { H: 2.7, walls: [oldWall] }, devices: oldDevices, cables: [], seq: {} },
    5: { v: 5, name: 'Баня', layout: { H: 2.7, walls: [oldWall] }, devices: oldDevices, cables: [], seq: {}, accepted: [], settings: { disabledWarnings: [] } },
  };
  const migrated = {
    v: 21, layout: { H: 2.7, walls: [wall] },
    devices: [
      { id: 'D1', type: 'frame', modules: [{ kind: 'socket' }] },
      { id: 'D2', type: 'frame', modules: [{ kind: 'switch', keys: [{ group: null }] }] },
      { id: 'D3', type: 'light', power: 15, ip: 'IP20' },
    ],
  };

  it.each([3, 4, 5] as const)('opens and restores a Версия kept in schema v%i in the current one', async (v) => {
    const p = await project();
    const old = createVersions(db, () => new Date(clock)).named(p.id, 1, JSON.stringify(kept[v]), `в схема v${v}`);

    expect((await req('GET', `/api/projects/${p.id}/versions/${old.id}`)).body.data).toMatchObject(migrated);
    const { status, body } = await req('POST', `/api/projects/${p.id}/versions/${old.id}/restore`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ rev: 2, data: migrated });
    expect((await req('GET', `/api/projects/${p.id}`)).body.data).toMatchObject(migrated);
  });

  it('answers 404 for an unknown Версия and 410 in an Изтрит Проект', async () => {
    const p = await project();
    expect((await req('POST', `/api/projects/${p.id}/versions/nope/restore`)).status).toBe(404);
    const { body: v } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'А' });
    await req('DELETE', `/api/projects/${p.id}`);
    expect((await req('POST', `/api/projects/${p.id}/versions/${v.id}/restore`)).status).toBe(410);
  });
});

describe('Нов Вариант от тази Версия', () => {
  it('makes a separate Project from the Версия that remembers the Project and the Версия, and leaves the Project as it is', async () => {
    const src = await project('Рила');
    await req('PUT', `/api/projects/${src.id}`, { data: withWalls(src.data, [wall]), baseRev: 1 });
    const { body: v } = await req('POST', `/api/projects/${src.id}/versions`, { label: 'със стена' });
    await req('PUT', `/api/projects/${src.id}`, { data: withWalls(src.data, []), baseRev: 2 });

    const { status, body } = await req('POST', '/api/projects', { from: 'version', versionId: v.id });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Рила (вариант)', rev: 1 });
    expect(body.id).not.toBe(src.id);
    const { body: variant } = await req('GET', `/api/projects/${body.id}`);
    expect(variant.data.layout.walls).toEqual([wall]);
    expect(variant.data.origin).toEqual({ projectId: src.id, name: 'Рила', at: '2026-12-01T10:00:00.000Z', versionId: v.id, versionName: 'със стена' });
    expect(await versions(body.id)).toEqual([]);

    const { body: after } = await req('GET', `/api/projects/${src.id}`);
    expect(after).toMatchObject({ rev: 3, data: { layout: { walls: [] } } });
    expect(after.data.origin).toBeUndefined();
  });

  it('takes the name it is given, and names an unnamed Версия by its time', async () => {
    const src = await project('Рила');
    await req('PUT', `/api/projects/${src.id}`, { data: withWalls(src.data, [wall]), baseRev: 1 });
    const [auto] = await versions(src.id);
    const { body } = await req('POST', '/api/projects', { from: 'version', versionId: auto.id, name: 'Рила без баня' });
    expect(body.name).toBe('Рила без баня');
    expect((await req('GET', `/api/projects/${body.id}`)).body.data.origin.versionName).toBe('Версия от 01.12.2026 12:00');
  });

  it('answers 404 for an unknown Версия', async () => {
    expect((await req('POST', '/api/projects', { from: 'version', versionId: 'nope' })).status).toBe(404);
  });
});

describe('Автоматична Версия при печат на Пакета', () => {
  it('keeps the state as an Автоматична Версия when it changed since the newest Версия, and answers with it', async () => {
    const p = await project();
    await req('POST', `/api/projects/${p.id}/versions`, { label: 'празна' });
    await req('PUT', `/api/projects/${p.id}`, { data: withWalls(p.data, [wall]), baseRev: 1 });

    const { status, body } = await req('POST', `/api/projects/${p.id}/print`);
    expect(status).toBe(200);
    expect(body).toMatchObject({ kind: 'auto', label: 'печат на Пакет за изпълнение', rev: 2 });
    expect((await versions(p.id))[0].id).toBe(body.id);
    const { body: kept } = await req('GET', `/api/projects/${p.id}/versions/${body.id}`);
    expect(kept.data.layout.walls).toEqual([wall]);
  });

  it('makes nothing when nothing changed since the newest Версия, and answers with that one', async () => {
    const p = await project();
    const { body: named } = await req('POST', `/api/projects/${p.id}/versions`, { label: 'за оферта' });

    const { status, body } = await req('POST', `/api/projects/${p.id}/print`);
    expect(status).toBe(200);
    expect(body).toEqual(named);
    expect(await versions(p.id)).toHaveLength(1);
  });

  it('names the Автоматична Версия for the CSV of the сметка when that is what it is for', async () => {
    const p = await project();
    const { body } = await req('POST', `/api/projects/${p.id}/print`, { what: 'bom' });
    expect(body).toMatchObject({ kind: 'auto', label: 'изтегляне на Количествена сметка', rev: 1 });
  });

  it('names the Автоматична Версия before a Повторен внос when that is what it is for', async () => {
    const p = await project();
    const { body } = await req('POST', `/api/projects/${p.id}/print`, { what: 'import' });
    expect(body).toMatchObject({ kind: 'auto', label: 'преди Повторен внос', rev: 1 });
  });

  it('makes one for a Project with no Версии yet', async () => {
    const p = await project();
    const { body } = await req('POST', `/api/projects/${p.id}/print`);
    expect(body).toMatchObject({ kind: 'auto', rev: 1 });
    expect(await versions(p.id)).toHaveLength(1);
  });

  it('answers 404 for an unknown Project and 410 for an Изтрит Проект', async () => {
    expect((await req('POST', '/api/projects/nope/print')).status).toBe(404);
    const p = await project();
    await req('DELETE', `/api/projects/${p.id}`);
    expect((await req('POST', `/api/projects/${p.id}/print`)).status).toBe(410);
  });
});
