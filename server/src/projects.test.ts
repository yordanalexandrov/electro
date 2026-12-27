// The rules for writes, Автоматични Версии and Изтрити Проекти, called without HTTP.
import { beforeEach, describe, expect, it } from 'vitest';
import { emptyProject, SCHEMA_VERSION, type Project } from '@electro/shared';
import { openDb, type Db } from './db.ts';
import { createProjects, type Projects } from './projects.ts';

let db: Db;
let projects: Projects;
let clock: number;
let id: string;
const SEC = 1000;
const MIN = 60 * SEC;

beforeEach(() => {
  clock = Date.parse('2026-12-01T10:00:00Z');
  db = openDb(':memory:');
  projects = createProjects(db, () => new Date(clock));
  id = projects.create(doc('начало')).id;
});

/** a document told apart by the id of its only wall */
function doc(mark: string): Project {
  const p = emptyProject();
  p.name = 'Баня';
  p.layout.walls = [{ id: mark, name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' }];
  return p;
}
const mark = (p: Project | null) => p?.layout.walls[0]?.id;

function value<T>(r: { ok: true; value: T } | { ok: false; refused: string }): T {
  if (!r.ok) throw new Error(`refused: ${r.refused}`);
  return r.value;
}

const current = () => {
  const p = value(projects.open(id));
  return { rev: p.rev, mark: mark(p.data) };
};
/** the history, newest first, each Версия with the mark of the document it holds */
const history = () => value(projects.versions(id)).map((v) => ({
  kind: v.kind, label: v.label, rev: v.rev, mark: mark(value(projects.version(id, v.id)).data),
}));
const first = { kind: 'auto', label: null, rev: 1, mark: 'начало' };

describe('запис', () => {
  // the Project is at rev 2, last written with writeId „w1“, and has one Автоматична Версия, of rev 1
  beforeEach(() => { value(projects.save(id, { data: doc('А'), baseRev: 1, writeId: 'w1' })); });

  it.each([
    { name: 'върху текущото състояние', write: { baseRev: 2, writeId: 'w2' }, rev: 3 },
    { name: 'повторен със същия writeId, макар и от стар rev', write: { baseRev: 1, writeId: 'w1' }, rev: 3 },
  ])('$name се приема, без Конфликт', ({ write, rev }) => {
    expect(projects.save(id, { data: doc('Б'), ...write })).toEqual({ ok: true, value: { rev } });
    expect(current()).toEqual({ rev, mark: 'Б' });
    expect(history()).toEqual([first]);
  });

  it.each([
    { name: 'друг writeId', write: { writeId: 'w2' }, label: 'преди Конфликт' },
    { name: 'без writeId', write: {}, label: 'преди Конфликт' },
    { name: 'с име на устройството', write: { device: 'телефона' }, label: 'преди Конфликт, от телефона' },
    { name: 'с keep', write: { keep: 'презаписано' }, label: 'преди Конфликт' },
  ])('от стар rev е Конфликт и пази отказаното: $name', ({ write, label }) => {
    const r = projects.save(id, { data: doc('Б'), baseRev: 1, ...write });
    expect(r).toMatchObject({ ok: false, refused: 'conflict', rev: 2 });
    expect(!r.ok && r.refused === 'conflict' && mark(r.data)).toBe('А');
    expect(current()).toEqual({ rev: 2, mark: 'А' });
    expect(history()).toEqual([{ kind: 'auto', label, rev: 1, mark: 'Б' }, first]);
  });

  it('повторен след чужд запис е Конфликт', () => {
    value(projects.save(id, { data: doc('чужд'), baseRev: 2, writeId: 'w2' }));
    expect(projects.save(id, { data: doc('А'), baseRev: 1, writeId: 'w1' })).toMatchObject({ refused: 'conflict', rev: 3 });
    expect(current()).toEqual({ rev: 3, mark: 'чужд' });
  });

  const kept = (label: string | null) => ({ kind: 'auto', label, rev: 2, mark: 'А' });
  it.each([
    { after: 10 * MIN - SEC, keep: null, made: [] },
    { after: 10 * MIN, keep: null, made: [kept(null)] },
    { after: 10 * MIN - SEC, keep: 'преди презапис', made: [kept('преди презапис')] },
    { after: 10 * MIN, keep: 'преди презапис', made: [kept('преди презапис')] },
  ])('$after ms след последната Версия, keep: $keep', ({ after, keep, made }) => {
    clock += after;
    expect(projects.save(id, { data: doc('Б'), baseRev: 2, keep })).toEqual({ ok: true, value: { rev: 3 } });
    expect(history()).toEqual([...made, first]);
  });

  it.each([
    { name: 'текущ rev', write: { baseRev: 2 } },
    { name: 'стар rev', write: { baseRev: 1 } },
    { name: 'повторен запис', write: { baseRev: 1, writeId: 'w1' } },
  ])('в Изтрит Проект пази изпратеното и не го връща: $name', ({ write }) => {
    projects.remove(id);
    expect(projects.save(id, { data: doc('Б'), ...write })).toEqual({ ok: false, refused: 'deleted' });
    expect(current()).toEqual({ rev: 2, mark: 'А' });
    expect(projects.rev(id)).toMatchObject({ value: { deletedAt: '2026-12-01T10:00:00.000Z' } });
    expect(history()).toEqual([{ kind: 'auto', label: 'запис в Изтрит Проект', rev: write.baseRev, mark: 'Б' }, first]);
  });

  it.each([
    { name: 'стара схема', data: { v: SCHEMA_VERSION - 1 }, refused: 'reload' },
    { name: 'невалиден документ', data: { v: SCHEMA_VERSION }, refused: 'invalid' },
  ])('$name се отказва и не оставя нищо, дори в Изтрит Проект', ({ data, refused }) => {
    expect(projects.save(id, { data, baseRev: 1 })).toMatchObject({ ok: false, refused });
    projects.remove(id);
    expect(projects.save(id, { data, baseRev: 1 })).toMatchObject({ ok: false, refused });
    expect(current()).toEqual({ rev: 2, mark: 'А' });
    expect(history()).toEqual([first]);
  });
});

describe('преименуване', () => {
  it('е следващ rev и не прави Версия', () => {
    expect(projects.rename(id, 'Голяма баня')).toMatchObject({ ok: true, value: { name: 'Голяма баня', rev: 2 } });
    expect(value(projects.open(id)).data.name).toBe('Голяма баня');
    expect(history()).toEqual([]);
  });
});

describe('възстановяване на Версия', () => {
  it('пази сегашното състояние като Автоматична Версия, и в рамките на 10 минути', () => {
    const start = value(projects.saveVersion(id, 'празна'));
    value(projects.save(id, { data: doc('А'), baseRev: 1, writeId: 'w1' }));

    const r = value(projects.restoreVersion(id, start.id));
    expect(r).toMatchObject({ rev: 3, writeId: null });
    expect(mark(r.data)).toBe('начало');
    expect(current()).toEqual({ rev: 3, mark: 'начало' });
    expect(history()).toEqual([
      { kind: 'auto', label: 'преди възстановяване на „празна“', rev: 2, mark: 'А' },
      { kind: 'named', label: 'празна', rev: 1, mark: 'начало' },
    ]);
  });
});

describe('печат', () => {
  it.each([
    { what: 'print', label: 'печат на Пакет за изпълнение' },
    { what: 'bom', label: 'изтегляне на Количествена сметка' },
    { what: 'import', label: 'преди Повторен внос' },
  ] as const)('$what пази състоянието веднъж и после връща същата Версия', ({ what, label }) => {
    const made = value(projects.print(id, what));
    expect(made).toMatchObject({ kind: 'auto', label, rev: 1 });
    expect(projects.print(id, what)).toEqual({ ok: true, value: made });
    expect(history()).toEqual([{ kind: 'auto', label, rev: 1, mark: 'начало' }]);
  });
});

describe('Изтрит и непознат Проект', () => {
  const ops: { name: string; run: (project: string, version: string) => unknown }[] = [
    { name: 'преименуване', run: (p) => projects.rename(p, 'Друго') },
    { name: 'дублиране', run: (p) => projects.duplicate(p) },
    { name: 'печат', run: (p) => projects.print(p, 'print') },
    { name: 'Именувана Версия', run: (p) => projects.saveVersion(p, 'Б') },
    { name: 'име на Версия', run: (p, v) => projects.renameVersion(p, v, 'Б') },
    { name: 'триене на Версия', run: (p, v) => projects.removeVersion(p, v) },
    { name: 'възстановяване на Версия', run: (p, v) => projects.restoreVersion(p, v) },
  ];

  it.each(ops)('$name се отказва и не променя нищо', ({ run }) => {
    const v = value(projects.saveVersion(id, 'А'));
    projects.remove(id);
    const before = [projects.list(), history()];
    expect(run(id, v.id)).toEqual({ ok: false, refused: 'deleted' });
    expect(run('nope', v.id)).toEqual({ ok: false, refused: 'not-found' });
    expect([projects.list(), history()]).toEqual(before);
  });

  it('Вариант от Версия на Изтрит Проект се отказва', () => {
    const v = value(projects.saveVersion(id, 'А'));
    projects.remove(id);
    expect(projects.createFromVersion(v.id)).toEqual({ ok: false, refused: 'deleted' });
    expect(projects.createFromVersion('nope')).toEqual({ ok: false, refused: 'no-version' });
    expect(projects.list()).toHaveLength(1);
  });
});
