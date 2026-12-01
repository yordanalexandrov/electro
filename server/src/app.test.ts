import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { openDb } from './db.ts';

let app: FastifyInstance;

beforeEach(async () => {
  app = buildApp({ db: openDb(':memory:') });
  await app.ready();
});
afterEach(() => app.close());

describe('/api/health', () => {
  it('reports the schema version the server writes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true, schema: 4 });
  });
});

async function create(body: object) {
  const res = await app.inject({ method: 'POST', url: '/api/projects', payload: body });
  return { status: res.statusCode, body: res.json() };
}

describe('POST /api/projects', () => {
  it('creates an empty Project that reads back at rev 1 in the current schema', async () => {
    const { status, body } = await create({ name: 'Баня', from: 'empty' });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Баня', rev: 1 });

    const res = await app.inject({ method: 'GET', url: `/api/projects/${body.id}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      id: body.id, name: 'Баня', rev: 1,
      data: { v: 4, name: 'Баня', layout: { walls: [] }, devices: [], cables: [] },
    });
  });

  it('imports JSON from an older schema, migrated to the current one', async () => {
    const v3 = { v: 3, name: 'Стар', H: 2.7, walls: [wall], devices: [], cables: [], seq: {} };
    const { status, body } = await create({ from: 'json', data: v3 });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: 'Стар', rev: 1 });
    expect(await get(body.id)).toMatchObject({ data: { v: 4, layout: { H: 2.7, walls: [wall] } } });
  });

  it('imports the Project the POC kept in localStorage, which has no `v`, as a new Project (#35)', async () => {
    const poc = { name: 'Рила', H: 2.6, walls: [wall], doors: [], rooms: [], furniture: [], devices: [], cables: [], seq: {} };
    const { status, body } = await create({ from: 'json', name: poc.name, data: poc });
    expect(status).toBe(201);
    expect(await get(body.id)).toMatchObject({ name: 'Рила', rev: 1, data: { v: 4, layout: { H: 2.6, walls: [wall] } } });
  });

  it('refuses invalid JSON with 400 and the list of errors, and creates nothing', async () => {
    const { status, body } = await create({ from: 'json', data: { v: 4, layout: { walls: [{ id: 'W1' }] } } });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid');
    expect(body.errors).toContainEqual({ path: 'layout.walls[0].x1', message: 'Липсва задължително поле.' });
    expect((await app.inject({ method: 'GET', url: '/api/projects' })).json()).toEqual([]);
  });

  it('refuses an unknown source with 400', async () => {
    expect((await create({ from: 'nope' })).status).toBe(400);
    expect((await create({ from: 'version' })).status).toBe(400); // without versionId
  });

  it('creates the sample flat', async () => {
    const { status, body } = await create({ from: 'sample' });
    expect(status).toBe(201);
    const { data } = await get(body.id);
    expect(data.layout.walls).toHaveLength(8);
    expect(data.cables).toHaveLength(25);
  });

  it('names the Project from the request over the one in the JSON', async () => {
    const { body } = await create({ name: 'Вариант Б', from: 'json', data: { v: 4, name: 'Вариант А', layout: { walls: [] } } });
    expect(body.name).toBe('Вариант Б');
    expect((await get(body.id)).data.name).toBe('Вариант Б');
  });
});

const wall = { id: 'W1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1 };

async function put(id: string, payload: object) {
  const res = await app.inject({ method: 'PUT', url: `/api/projects/${id}`, payload });
  return { status: res.statusCode, body: res.json() };
}

async function get(id: string) {
  return (await app.inject({ method: 'GET', url: `/api/projects/${id}` })).json();
}

describe('PUT /api/projects/:id', () => {
  it('saves the document and raises rev on every write', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, layout: { H: 2.5, walls: [wall] } };

    expect(await put(p.id, { data, baseRev: 1 })).toEqual({ status: 200, body: { rev: 2 } });
    expect(await put(p.id, { data, baseRev: 2 })).toEqual({ status: 200, body: { rev: 3 } });
    expect(await get(p.id)).toMatchObject({ rev: 3, data: { layout: { H: 2.5, walls: [wall] } } });
  });

  it('answers a stale baseRev with 409 and the current state, and keeps it', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const theirs = { ...(await get(p.id)).data, layout: { walls: [wall] } };
    await put(p.id, { data: theirs, baseRev: 1 });

    const mine = { ...theirs, name: 'Моята баня' };
    const { status, body } = await put(p.id, { data: mine, baseRev: 1 });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: 'conflict', rev: 2, data: { name: 'Баня', layout: { walls: [wall] } } });
    expect(await get(p.id)).toMatchObject({ rev: 2, name: 'Баня' });
  });

  it('answers a write from an older schema with 409 „нужно презареждане“, even with the right baseRev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const v3 = { v: 3, name: 'Баня', H: 2.6, walls: [wall], devices: [], cables: [], seq: {} };

    const { status, body } = await put(p.id, { data: v3, baseRev: 1 });
    expect(status).toBe(409);
    expect(body).toMatchObject({ error: 'reload', schema: 4 });
    expect(await get(p.id)).toMatchObject({ rev: 1, data: { layout: { walls: [] } } });
  });

  it('answers 404 for a missing Project and 400 for a write without baseRev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    expect((await app.inject({ method: 'GET', url: '/api/projects/nope' })).statusCode).toBe(404);
    expect((await put('nope', { data, baseRev: 1 })).status).toBe(404);
    expect((await put(p.id, { data })).status).toBe(400);
  });

  it('refuses a document without `v` with 400, not as an old client', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const { status, body } = await put(p.id, { data: {}, baseRev: 1 });
    expect(status).toBe(400);
    expect(body.error).toBe('invalid');
  });

  it('refuses an invalid document with 400 and the list of errors', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = { ...(await get(p.id)).data, devices: [{ id: 'D1', type: 'socket', name: 'К1', wallId: 'W9', t: 0.5, z: 0.3 }] };

    const { status, body } = await put(p.id, { data, baseRev: 1 });
    expect(status).toBe(400);
    expect(body).toEqual({ error: 'invalid', errors: [{ path: 'devices[0].wallId', message: 'Няма стена „W9“.' }] });
    expect(await get(p.id)).toMatchObject({ rev: 1 });
  });
});

describe('PATCH /api/projects/:id', () => {
  it('renames the Project in the list and in the document, as a new rev', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: 'Голяма баня' } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ name: 'Голяма баня', rev: 2 });
    expect(await get(p.id)).toMatchObject({ name: 'Голяма баня', rev: 2, data: { name: 'Голяма баня' } });
  });

  it('refuses an empty name', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: '  ' } });
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE /api/projects/:id', () => {
  const list = async () => (await app.inject({ method: 'GET', url: '/api/projects' })).json();

  it('deletes softly: the Project stays in the list as Изтрит and refuses writes with 410', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const data = (await get(p.id)).data;
    const res = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}` });
    expect(res.statusCode).toBe(204);

    const [listed] = await list();
    expect(listed).toMatchObject({ id: p.id, name: 'Баня' });
    expect(listed.deletedAt).toEqual(expect.any(String));
    expect(listed).not.toHaveProperty('data');
    expect((await put(p.id, { data, baseRev: 1 })).status).toBe(410);
    expect((await app.inject({ method: 'PATCH', url: `/api/projects/${p.id}`, payload: { name: 'Друга' } })).statusCode).toBe(410);
  });

  it('deletes forever with ?forever=1', async () => {
    const { body: p } = await create({ name: 'Баня', from: 'empty' });
    const res = await app.inject({ method: 'DELETE', url: `/api/projects/${p.id}?forever=1` });
    expect(res.statusCode).toBe(204);
    expect(await list()).toEqual([]);
    expect((await app.inject({ method: 'GET', url: `/api/projects/${p.id}` })).statusCode).toBe(404);
  });
});

describe('POST /api/projects/:id/duplicate', () => {
  const duplicate = async (id: string, payload: object = {}) => {
    const res = await app.inject({ method: 'POST', url: `/api/projects/${id}/duplicate`, payload });
    return { status: res.statusCode, body: res.json() };
  };

  it('makes a Variant from the current state that remembers the Project it came from', async () => {
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    const data = { ...(await get(src.id)).data, layout: { H: 2.7, walls: [wall] } };
    await put(src.id, { data, baseRev: 1 });

    const { status, body: v } = await duplicate(src.id);
    expect(status).toBe(201);
    expect(v).toMatchObject({ name: 'Рила (вариант)', rev: 1 });
    expect(v.id).not.toBe(src.id);
    const read = await get(v.id);
    expect(read.data).toMatchObject({ name: 'Рила (вариант)', layout: { H: 2.7, walls: [wall] } });
    expect(read.data.origin).toEqual({ projectId: src.id, name: 'Рила', at: expect.any(String) });
    // the source is left as it was
    expect(await get(src.id)).toMatchObject({ rev: 2, data: { name: 'Рила' } });
    expect((await get(src.id)).data.origin).toBeUndefined();
  });

  it('takes the name it is given', async () => {
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    expect((await duplicate(src.id, { name: 'Рила без баня' })).body.name).toBe('Рила без баня');
  });

  it('answers 404 for an unknown Project and 410 for an Изтрит Проект', async () => {
    expect((await duplicate('nope')).status).toBe(404);
    const { body: src } = await create({ name: 'Рила', from: 'empty' });
    await app.inject({ method: 'DELETE', url: `/api/projects/${src.id}` });
    expect((await duplicate(src.id)).status).toBe(410);
  });
});

describe('the built frontend', () => {
  it('is served next to the API, and unknown /api paths stay 404', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'electro-dist-'));
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Ремонт</title>');
    const web = buildApp({ db: openDb(':memory:'), webDist: dist });
    try {
      const page = await web.inject({ method: 'GET', url: '/' });
      expect(page.statusCode).toBe(200);
      expect(page.headers['content-type']).toMatch(/text\/html/);
      expect(page.body).toContain('Ремонт');
      expect((await web.inject({ method: 'GET', url: '/api/nope' })).statusCode).toBe(404);
    } finally {
      await web.close();
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
