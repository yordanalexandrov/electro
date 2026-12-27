// The border of ADR 0005 through MCP: Claude writes only in a Работен Вариант, and only the user, in the app,
// allows it in a Project that is already there. What it does elsewhere is in `proposals.test.ts`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STATE } from './projects.ts';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest;
let home: { id: string };
beforeEach(async () => { t = await startMcp(); home = await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' }); });
afterEach(() => t.close());

const get = (id: string) => t.api('GET', `/api/projects/${id}`);
const listed = async (id: string) => (await t.api('GET', '/api/projects')).find((p: { id: string }) => p.id === id);
const history = (id: string) => t.api('GET', `/api/projects/${id}/versions`);
const status = async (method: 'POST' | 'PUT', url: string, payload?: object) => (await t.app.inject({ method, url, payload })).statusCode;
/** the switch in the properties of a Вариант */
const allow = (id: string, working = true) => t.api('PUT', `/api/projects/${id}/working`, { working });
/** a Вариант the user made in the app */
const variant = (name = 'Мой Вариант') => t.api('POST', `/api/projects/${home.id}/duplicate`, { name });

/** the user writes in the app: the ceiling at `H` */
async function setCeiling(id: string, H: number): Promise<number> {
  const { data, rev } = await get(id);
  data.layout.H = H;
  return (await t.api('PUT', `/api/projects/${id}`, { data, baseRev: rev })).rev;
}
const ceiling = async (id: string) => (await get(id)).data.layout.H;

/** an Именувана Версия „чисто“ at a ceiling of 2.5, and the ceiling at 3 after it; the rev it ends at */
async function withVersion(id: string): Promise<{ version: string; rev: number }> {
  await setCeiling(id, 2.5);
  const { id: version } = await t.api('POST', `/api/projects/${id}/versions`, { label: 'чисто' });
  return { version, rev: await setCeiling(id, 3) };
}

describe('create_variant', () => {
  it('makes a Работен Вариант of the Project and leaves the Project as it was', async () => {
    const before = [await listed(home.id), await history(home.id)];
    const { data } = await t.call('create_variant', { project: 'Дом', name: 'Дом, идея 1' });
    expect(data).toMatchObject({ име: 'Дом, идея 1', 'Вариант на': 'Дом', 'Работен Вариант': true, [STATE]: 1 });
    expect(await listed(data.id)).toMatchObject({ name: 'Дом, идея 1', working: true });
    expect([await listed(home.id), await history(home.id)]).toEqual(before);
    expect((await get(data.id)).data.cables).toEqual((await get(home.id)).data.cables);
  });

  it('makes one of a Версия of the Project, by id or by name', async () => {
    const { version } = await withVersion(home.id);
    for (const ref of [version, 'чисто']) {
      const { data } = await t.call('create_variant', { project: home.id, version: ref });
      expect(await ceiling(data.id)).toBe(2.5);
      expect((await get(data.id)).data.origin).toMatchObject({ projectId: home.id, versionId: version });
      expect((await listed(data.id)).working).toBe(true);
    }
    expect(await ceiling(home.id)).toBe(3);
  });

  it('refuses a Версия of another Project and an Изтрит Проект', async () => {
    const other = await t.api('POST', '/api/projects', { name: 'Вила', from: 'empty' });
    const { version } = await withVersion(home.id);
    expect((await t.call('create_variant', { project: other.id, version })).refused).toBe(true);
    await t.api('DELETE', `/api/projects/${home.id}`);
    expect((await t.call('create_variant', { project: home.id })).refused).toBe(true);
    expect(await t.api('GET', '/api/projects')).toHaveLength(2);
  });
});

describe('the permission', () => {
  it('is not in the document and does not go to a copy, a Вариант of a Версия or an import of the JSON', async () => {
    const { data: work } = await t.call('create_variant', { project: home.id });
    const { version } = await withVersion(work.id);
    const { data: doc } = await get(work.id);
    expect(doc).not.toHaveProperty('working');
    const copies = [
      await t.api('POST', `/api/projects/${work.id}/duplicate`, {}),
      await t.api('POST', '/api/projects', { from: 'version', versionId: version }),
      await t.api('POST', '/api/projects', { from: 'json', data: { ...doc, working: true } }),
    ];
    for (const c of copies) expect((await listed(c.id)).working).toBe(false);
    expect((await listed(work.id)).working).toBe(true);
  });

  it('is not changed by restoring a Версия made while it was the other way', async () => {
    const v = await variant();
    await allow(v.id);
    const { version } = await withVersion(v.id);
    await allow(v.id, false);
    expect((await t.api('POST', `/api/projects/${v.id}/versions/${version}/restore`)).working).toBe(false);
    expect((await listed(v.id)).working).toBe(false);
  });

  it('is given and taken back in the app at once, without a write of the document', async () => {
    const v = await variant();
    const { version, rev } = await withVersion(v.id);
    const { data } = await get(v.id);
    /** Claude restores the Версия from the state it reads now; whether it went into the Вариант itself */
    const restores = async () => {
      const at = (await t.call('versions', { project: v.id })).data[STATE];
      return (await t.call('versions', { project: v.id, restore: version, rev: at })).data.записано === 'да';
    };
    expect(await restores()).toBe(false);
    expect(await allow(v.id)).toMatchObject({ id: v.id, working: true, rev });
    expect((await get(v.id)).data).toEqual(data);
    expect(await restores()).toBe(true);
    await allow(v.id, false);
    expect(await restores()).toBe(false);
    expect((await get(v.id)).rev).toBe(rev + 1);
  });

  it('is refused for a Project that is not a Вариант, for an Изтрит one and for a bad request', async () => {
    const put = (id: string, body: object) => status('PUT', `/api/projects/${id}/working`, body);
    expect(await put(home.id, { working: true })).toBe(409);
    expect((await listed(home.id)).working).toBe(false);
    const v = await variant();
    expect(await put(v.id, { working: 'да' })).toBe(400);
    await t.api('DELETE', `/api/projects/${v.id}`);
    expect(await put(v.id, { working: true })).toBe(410);
    expect(await put('няма', { working: true })).toBe(404);
  });

  it('ends when the document stops being a Вариант', async () => {
    const v = await variant();
    await allow(v.id);
    const own = (await get(home.id)).data;
    await t.api('PUT', `/api/projects/${v.id}`, { data: own, baseRev: 1 });
    expect((await listed(v.id)).working).toBe(false);
  });

  it('has no tool that gives it to a Project already there', async () => {
    const v = await variant();
    const { tools } = await t.client.listTools();
    for (const tool of tools) {
      // whatever a tool takes besides, it does not take the permission
      await t.client.callTool({ name: tool.name, arguments: { project: v.id, working: true } }).catch(() => null);
    }
    expect((await listed(v.id)).working).toBe(false);
    expect((await listed(home.id)).working).toBe(false);
  });
});

describe('versions', () => {
  it('lists the Версии of any Project, newest first, and changes nothing', async () => {
    const { version, rev } = await withVersion(home.id);
    const before = await listed(home.id);
    const { data } = await t.call('versions', { project: home.id });
    expect(data).toMatchObject({ Проект: { id: home.id }, [STATE]: rev });
    expect(data.Версии).toHaveLength((await history(home.id)).length);
    expect(data.Версии[0]).toMatchObject({ id: version, име: 'чисто', вид: 'Именувана' });
    expect(data.Версии.at(-1)).toMatchObject({ вид: 'Автоматична' });
    expect(await listed(home.id)).toEqual(before);
  });

  it('says when the list is cut and gives the rest', async () => {
    for (let i = 0; i < 53; i++) await t.api('POST', `/api/projects/${home.id}/versions`, { label: `В${i}` });
    const first = (await t.call('versions', { project: home.id })).data;
    expect(first.Версии).toHaveLength(50);
    expect(first.съкратено).toMatch(/53.*skip: 50/);
    const rest = (await t.call('versions', { project: home.id, skip: 50 })).data;
    expect(rest.Версии.map((v: { име: string }) => v.име)).toEqual(['В2', 'В1', 'В0']);
    expect(rest).not.toHaveProperty('съкратено');
  });

  it('restores a Версия of a Работен Вариант, keeping its name and the state before', async () => {
    const { data: work } = await t.call('create_variant', { project: home.id, name: 'Опит' });
    const { rev } = await withVersion(work.id);
    await t.api('PATCH', `/api/projects/${work.id}`, { name: 'Опит 2' });
    const { data } = await t.call('versions', { project: work.id, restore: 'чисто', rev: rev + 1 });
    expect(data).toMatchObject({ Проект: { id: work.id, име: 'Опит 2' }, [STATE]: rev + 2, 'върната Версия': 'чисто' });
    expect(await get(work.id)).toMatchObject({ name: 'Опит 2', rev: rev + 2, working: true, data: { layout: { H: 2.5 } } });
    const kept = (await history(work.id))[0];
    expect((await t.api('GET', `/api/projects/${work.id}/versions/${kept.id}`)).data.layout.H).toBe(3);
  });

  it('answers a dry run of a restore the same, with what it does to the Проверки, and writes nothing', async () => {
    const { data: work } = await t.call('create_variant', { project: home.id });
    const { version, rev } = await withVersion(work.id);
    // without a Верига it is a Грешка that is not in the Версия
    const { data: doc } = await get(work.id);
    doc.cables[0].circuitId = null;
    await t.api('PUT', `/api/projects/${work.id}`, { data: doc, baseRev: rev });
    const stored = async () => { const { rev: at, data } = await get(work.id); return [at, data, await history(work.id)]; };
    const before = await stored(), input = { project: work.id, restore: version, rev: rev + 1 };
    const dry = (await t.call('versions', { ...input, dry_run: true })).data;
    expect(await stored()).toEqual(before);
    expect(dry).toMatchObject({ записано: 'не, само проба', 'върната Версия': 'чисто' });
    expect(JSON.stringify(dry['отпаднали от Проверките'])).toContain(':c1"');
    const { [STATE]: _, записано, ...rest } = (await t.call('versions', input)).data, { [STATE]: _1, записано: _2, ...dryRest } = dry;
    expect(записано).toBe('да');
    expect(rest).toEqual(dryRest);
    expect(await ceiling(work.id)).toBe(2.5);
  });

  it('refuses to restore over a change it has not read, or without saying what it read', async () => {
    const { data: work } = await t.call('create_variant', { project: home.id });
    const { version, rev } = await withVersion(work.id);
    await setCeiling(work.id, 2.8);
    const before = await history(work.id);
    for (const args of [{ rev }, {}]) expect((await t.call('versions', { project: work.id, restore: version, ...args })).refused).toBe(true);
    expect(await ceiling(work.id)).toBe(2.8);
    expect(await history(work.id)).toEqual(before);
  });
});

describe('list_projects', () => {
  it('tells the Работни Варианти from the others', async () => {
    const { data: work } = await t.call('create_variant', { project: home.id });
    const v = await variant();
    const { Проекти } = (await t.call('list_projects')).data;
    const working = Проекти.filter((p: object) => 'Работен Вариант' in p).map((p: { id: string }) => p.id);
    expect(working).toEqual([work.id]);
    expect(Проекти.map((p: { id: string }) => p.id)).toContain(v.id);
  });
});
