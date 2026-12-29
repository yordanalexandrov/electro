// Предложена промяна (ADR 0005): what Claude does to a Project that is not a Работен Вариант waits for the user, who
// applies or rejects it through the HTTP API of the app. MCP has no way to do either.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDb } from '../db.ts';
import { prune } from '../prune.ts';
import { STATE } from './projects.ts';
import { startMcp, type McpTest, type ToolAnswer } from './testClient.ts';

const DAY = 24 * 60 * 60_000;
let t: McpTest, clock: number, home: string;
const db = () => openDb(':memory:');
let store: ReturnType<typeof db>;

beforeEach(async () => {
  clock = Date.parse('2026-12-01T10:00:00Z');
  store = db();
  t = await startMcp({ db: store, now: () => new Date(clock) });
  home = (await t.api('POST', '/api/projects', { name: 'Дом', from: 'sample' })).id;
  await edit((d) => { d.layout.rooms = [{ id: 'r1', name: 'Кухня', pts: [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]], kind: 'other' }]; });
});
afterEach(() => t.close());

const get = (id = home) => t.api('GET', `/api/projects/${id}`);
const listed = async (id = home) => (await t.api('GET', '/api/projects')).find((p: { id: string }) => p.id === id);
const history = () => t.api('GET', `/api/projects/${home}/versions`);
const proposal = () => t.api('GET', `/api/projects/${home}/proposal`);
const send = async (what: 'apply' | 'reject', state: unknown) => {
  const res = await t.app.inject({ method: 'POST', url: `/api/projects/${home}/proposal/${what}`, payload: { state } as object });
  return { status: res.statusCode, body: res.body ? res.json() : null };
};
/** the user changes the Project in the app */
async function edit(change: (doc: any) => void, id = home): Promise<number> {
  const { data, rev: baseRev } = await get(id);
  change(data);
  return (await t.api('PUT', `/api/projects/${id}`, { data, baseRev })).rev;
}
/** the token of the last answer, as Claude reads it */
const read = async (more: object = {}, id = home) => (await t.call('get_project', { project: id, ...more })).data;
const cable = (name: string) => ({ from: 'Табло', to: 'К печка', circuit: 'Печка', section: 6, name, via: [{ wall: 'С2', along: 3, room: 'Кухня', belt: 'ceiling' }] });
const draw = async (name: string, more: object = {}): Promise<ToolAnswer> => t.call('edit_cables', { project: home, rev: (await read())[STATE], add: [cable(name)], ...more });
const names = (doc: { cables: { name: string }[] }) => doc.cables.map((c) => c.name);
const cablesIn = (answer: { Кабели: { име: string }[] }) => answer.Кабели.map((c) => c.име);

describe('a change of a Project without permission', () => {
  it('leaves the Project as it was, prepares a Предложена промяна and says so', async () => {
    const before = [await get(), await history()];
    const { data } = await draw('Нов');
    expect(data.записано).toMatch(/^не.*Предложена промяна.*„Приложи“/);
    expect(data.показано).toMatch(/^Предложената промяна/);
    const after = await get();
    expect([after.data, after.rev, after.updatedAt]).toEqual([before[0].data, before[0].rev, before[0].updatedAt]);
    expect(await history()).toEqual(before[1]);
    expect(names((await proposal()).data)).toContain('Нов');
  });

  it('gathers the next changes in the same one, and Claude reads what it has prepared', async () => {
    const first = (await draw('Нов 1')).data[STATE];
    const second = (await draw('Нов 2')).data[STATE];
    expect(second).not.toEqual(first);
    expect(names((await proposal()).data).slice(-2)).toEqual(['Нов 1', 'Нов 2']);
    const seen = await read();
    expect(seen).toMatchObject({ [STATE]: second, показано: expect.stringMatching(/^Предложената промяна/) });
    expect(cablesIn(seen)).toEqual(expect.arrayContaining(['Нов 1', 'Нов 2']));
    for (const [tool, args] of [['run_checks', {}], ['render_view', {}], ['get_bom', {}], ['get_routing_context', {}], ['get_objects', { objects: ['Нов 1'] }]] as const) {
      expect((await t.call(tool, { project: home, ...args })).data).toMatchObject({ [STATE]: second, показано: expect.stringMatching(/^Предложената промяна/) });
    }
  });

  it('shows the Project itself when asked, and does not take its state for a further change', async () => {
    await draw('Нов');
    for (const tool of ['get_project', 'run_checks', 'render_view', 'get_bom', 'get_routing_context']) {
      expect((await t.call(tool, { project: home, show: 'project' })).data).toMatchObject({ [STATE]: (await get()).rev, показано: expect.stringMatching(/^Проектът/) });
    }
    expect(cablesIn(await read({ show: 'project' }))).not.toContain('Нов');
    const res = await draw('Втори', { rev: (await get()).rev });
    expect(res.refused).toBe(true);
    expect(res.text).toMatch(/Предложена промяна/);
    expect(names((await proposal()).data)).not.toContain('Втори');
  });

  it('refuses a state from before the last change, a rejected one and show: proposal when there is none', async () => {
    expect((await t.call('get_project', { project: home, show: 'proposal' })).refused).toBe(true);
    const old = (await draw('Нов 1')).data[STATE];
    const now = (await draw('Нов 2')).data[STATE];
    expect((await draw('Нов 3', { rev: old })).refused).toBe(true);
    await send('reject', now);
    expect((await draw('Нов 3', { rev: now })).refused).toBe(true);
    // a new one from the same rev of the Project is not mistaken for the old
    expect((await draw('Друг')).data[STATE]).not.toEqual(old);
    expect((await draw('Нов 3', { rev: old })).refused).toBe(true);
  });

  it('is only tried with dry_run, and is not there after a refusal', async () => {
    expect((await draw('Нов', { dry_run: true })).data).toMatchObject({ записано: 'не, само проба', [STATE]: (await get()).rev });
    expect((await draw('Нов', { add: [cable('Нов'), { ...cable('Лош'), to: 'няма' }] })).refused).toBe(true);
    expect((await listed()).proposal).toBeNull();
  });

  it('is so for a Вариант without permission, and a Работен Вариант is written at once', async () => {
    const v = await t.api('POST', `/api/projects/${home}/duplicate`, { name: 'Мой' });
    const add = [cable('Нов')];
    await t.call('edit_cables', { project: v.id, rev: 1, add });
    expect((await get(v.id)).rev).toBe(1);
    expect((await listed(v.id)).proposal).not.toBeNull();
    // allowed later: Claude reads and writes the Вариант itself, and what was prepared no longer fits it
    await t.api('PUT', `/api/projects/${v.id}/working`, { working: true });
    expect((await read({}, v.id))[STATE]).toBe(1);
    expect((await t.call('edit_cables', { project: v.id, rev: 1, add })).data).toMatchObject({ записано: 'да', [STATE]: 2 });
    expect((await listed(v.id)).proposal).toMatchObject({ stale: true });
  });

  it('holds for restoring a Версия', async () => {
    const { id: version } = await t.api('POST', `/api/projects/${home}/versions`, { label: 'чисто' });
    const rev = await edit((d) => { d.layout.H = 3; });
    const { data } = await t.call('versions', { project: home, restore: version, rev });
    expect(data).toMatchObject({ 'върната Версия': 'чисто', записано: expect.stringMatching(/^не.*Предложена промяна/) });
    expect(await get()).toMatchObject({ rev, data: { layout: { H: 3 } } });
    expect((await proposal()).data).toMatchObject({ name: 'Дом', layout: { H: 2.6 } });
    // the list gives the state the next change starts from
    expect((await t.call('versions', { project: home })).data[STATE]).toBe(data[STATE]);
  });

  it('is told in the list, and a Работен Вариант is made of the Project without it', async () => {
    await draw('Нов');
    expect((await t.call('list_projects')).data.Проекти[0]).toMatchObject({ id: home, 'Предложена промяна': 'чака потребителя' });
    const { data } = await t.call('create_variant', { project: home });
    expect(names((await get(data.id)).data)).not.toContain('Нов');
    expect((await listed(data.id)).proposal).toBeNull();
    expect(JSON.stringify(data)).toMatch(/без Предложената промяна/);
  });
});

describe('what the app shows', () => {
  it('says there is one, in the list and in what the open Project polls', async () => {
    const poll = () => t.api('GET', `/api/projects/${home}/rev`);
    expect([(await listed()).proposal, (await poll()).proposal]).toEqual([null, null]);
    const { data } = await draw('Нов');
    const there = { state: data[STATE], stale: false };
    expect([(await listed()).proposal, (await poll()).proposal, (await get()).proposal]).toEqual([there, there, there]);
  });

  it('has the objects added, changed and removed over all of it, whichever tool did them', async () => {
    const { id: version } = await t.api('POST', `/api/projects/${home}/versions`, { label: 'преди' });
    const old = (await get()).data.cables[0];
    const rev = await edit((d) => { d.cables.shift(); d.devices.find((x: any) => x.name === 'К печка').z += 0.1; d.layout.H = 2.7; });
    await t.call('versions', { project: home, restore: version, rev });
    await draw('Нов');
    const { changes } = await proposal();
    expect(changes.added.map((o: any) => [o.kind, o.name])).toEqual([['Кабел', old.name], ['Кабел', 'Нов']]);
    expect(changes.changed.map((o: any) => o.name)).toContain('К печка');
    expect(changes.removed).toEqual([]);
    expect(changes.other).toEqual(['височината на тавана']);
  });

  it('has the Грешки that are new and those that go', async () => {
    const res = await draw('Тънък', { add: [{ ...cable('Тънък'), section: 1.5 }] });
    const { checks } = await proposal();
    const told = Object.values(res.data['нови от Проверките']).flat().map((r: any) => r.ключ);
    expect(checks.fresh.map((r: any) => r.key)).toEqual(told);
    expect(checks.fresh.some((r: any) => r.group === 'Грешки' && r.name === 'Тънък' && r.title)).toBe(true);
    expect(checks.gone).toEqual([]);
  });

  it('answers 404 when there is none', async () => {
    expect((await t.app.inject({ method: 'GET', url: `/api/projects/${home}/proposal` })).statusCode).toBe(404);
    expect((await send('apply', 'x')).status).toBe(404);
    expect((await send('reject', 'x')).status).toBe(404);
  });
});

describe('„Приложи“', () => {
  it('keeps the state before as an Автоматична Версия and writes the change', async () => {
    const before = await get(), { data } = await draw('Нов');
    const res = await send('apply', data[STATE]);
    expect(res).toMatchObject({ status: 200, body: { id: home, rev: before.rev + 1, proposal: null } });
    expect(names((await get()).data)).toContain('Нов');
    const [kept] = await history();
    expect(kept).toMatchObject({ kind: 'auto', rev: before.rev, label: 'преди прилагане на Предложена промяна' });
    expect((await t.api('GET', `/api/projects/${home}/versions/${kept.id}`)).data).toEqual(before.data);
    expect((await listed()).proposal).toBeNull();
  });

  it('writes a ЛЕД лента as it was proposed; it is in a Версия and in a Вариант of it, and goes when the Версия before is restored', async () => {
    const pts = [[4.56, 0.06], [7.94, 0.06], [7.94, 3], [4.56, 3]];
    await edit((d) => { d.ceilings.push({ id: 'ot', name: 'ОТ1', pts, h: 2.4, insulation: false }); });
    const leds = (doc: any) => doc.devices.filter((d: any) => ['ЛЕД профил', 'ЛЕД ниша'].includes(d.name));
    const { data } = await t.call('edit_devices', { project: home, rev: (await read())[STATE], add: [{ type: 'strip', name: 'ЛЕД профил', line: [[5, 1], [6, 1], [6, 2]], fed: 'end' }, { type: 'niche', name: 'ЛЕД ниша', ceiling: 'ОТ1', edge: 1, gap: 0.15 }] });
    expect(leds((await get()).data)).toEqual([]);
    const { changes, data: proposed } = await proposal();
    expect(changes.added.map((o: any) => [o.kind, o.name])).toEqual([['Лампа', 'ЛЕД профил'], ['Лампа', 'ЛЕД ниша']]);
    expect((await send('apply', data[STATE])).status).toBe(200);
    const both = leds((await get()).data);
    expect(both).toMatchObject([{ kind: 'profile', line: [[5, 1], [6, 1], [6, 2]], fed: 'end' }, { kind: 'niche', ceilingId: 'ot', edge: 0, from: 0, to: 1, gap: 0.15 }]);
    expect(both).toEqual(leds(proposed));
    const { id: version } = await t.api('POST', `/api/projects/${home}/versions`, { label: 'с лентите' }), [before] = (await history()).filter((v: any) => v.kind === 'auto');
    await t.api('POST', `/api/projects/${home}/versions/${before.id}/restore`);
    expect(leds((await get()).data)).toEqual([]);
    const { data: variant } = await t.call('create_variant', { project: home, version });
    expect(leds((await get(variant.id)).data)).toEqual(both);
    await t.api('POST', `/api/projects/${home}/versions/${version}/restore`);
    expect(leds((await get()).data)).toEqual(both);
  });

  it('refuses when the Project was changed after it, and says why', async () => {
    const { data } = await draw('Нов');
    const rev = await edit((d) => { d.layout.H = 3; }), versions = await history();
    const res = await send('apply', data[STATE]);
    expect(res).toMatchObject({ status: 409, body: { error: 'proposal-stale', message: expect.stringMatching(/променен/) } });
    expect(await get()).toMatchObject({ rev, proposal: { stale: true }, data: { layout: { H: 3 } } });
    expect(await history()).toEqual(versions);
  });

  it('refuses when Claude has added to it since the user looked', async () => {
    const seen = (await draw('Нов 1')).data[STATE];
    await draw('Нов 2');
    for (const what of ['apply', 'reject'] as const) expect(await send(what, seen)).toMatchObject({ status: 409, body: { error: 'proposal-changed' } });
    expect(names((await get()).data)).not.toContain('Нов 1');
    expect(await listed()).toMatchObject({ proposal: { stale: false } });
    expect((await send('apply', undefined)).status).toBe(400);
  });

  it('refuses in an Изтрит Проект', async () => {
    const { data } = await draw('Нов');
    await t.api('DELETE', `/api/projects/${home}`);
    for (const what of ['apply', 'reject'] as const) expect((await send(what, data[STATE])).status).toBe(410);
  });
});

describe('a Предложена промяна the Project has moved past', () => {
  it('is replaced by the next change of Claude, made from what the Project is now', async () => {
    await draw('Стар');
    const rev = await edit((d) => { d.layout.H = 2.7; });
    const seen = await read();
    expect(seen).toMatchObject({ [STATE]: rev, показано: expect.stringMatching(/^Проектът.*остаряла/) });
    expect(cablesIn(seen)).not.toContain('Стар');
    // it can still be read, to be made again
    const stale = await read({ show: 'proposal' });
    expect(stale.показано).toMatch(/остаряла/);
    expect(cablesIn(stale)).toContain('Стар');
    expect((await draw('Нов', { rev: stale[STATE] })).refused).toBe(true);
    const { data } = await draw('Нов');
    expect(data.записано).toMatch(/остаряла/);
    const now = await proposal();
    expect(now).toMatchObject({ stale: false, data: { layout: { H: 2.7 } } });
    expect(names(now.data)).toContain('Нов');
    expect(names(now.data)).not.toContain('Стар');
  });
});

describe('„Отхвърли“', () => {
  it('takes it away and leaves nothing in the Project', async () => {
    const before = [await get(), await history()];
    const { data } = await draw('Нов');
    expect((await send('reject', data[STATE])).status).toBe(204);
    const after = await get();
    expect({ ...after, lastOpenedAt: null }).toEqual({ ...before[0], lastOpenedAt: null });
    expect(await history()).toEqual(before[1]);
  });
});

describe('the border', () => {
  it('has no tool that applies or rejects', async () => {
    const { data } = await draw('Нов'), rev = (await get()).rev;
    const { tools } = await t.client.listTools();
    for (const tool of tools) {
      for (const args of [{ apply: true }, { reject: true }, { action: 'apply' }, { action: 'reject' }]) {
        await t.client.callTool({ name: tool.name, arguments: { project: home, state: data[STATE], rev: data[STATE], ...args } }).catch(() => null);
      }
    }
    expect(await get()).toMatchObject({ rev, proposal: { state: data[STATE], stale: false } });
  });
});

describe('a Project deleted for good', () => {
  const left = () => (store.prepare('SELECT count(*) AS n FROM proposals').get() as { n: number }).n;

  it('takes its Предложена промяна with it', async () => {
    await draw('Нов');
    await t.api('DELETE', `/api/projects/${home}`);
    expect(left()).toBe(1);
    await t.api('DELETE', `/api/projects/${home}?forever=1`);
    expect(left()).toBe(0);
  });

  it('and so does the cleanup after 90 days', async () => {
    await draw('Нов');
    await t.api('DELETE', `/api/projects/${home}`);
    prune(store, new Date(clock + 91 * DAY));
    expect(left()).toBe(0);
  });
});
