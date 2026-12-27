// Claude links Клавиши with lamps and Изводи in Осветителни групи (spec #140, story 40). What a link does to the
// Project is in `shared/src/lighting.ts`, the same as by hand; here are the words it is asked with and the answer.
import type { Project } from '@electro/shared';
import { TYPES } from '@electro/shared/constants.ts';
import { groupExplained } from '@electro/shared/explained.ts';
import {
  addGroup, allKeys, groupById, groupLabel, isMember, keyAt, keyId, pruneGroups, removeGroup, renameGroup, setKeyGroup, setMemberGroup,
  type KeyAt, type Member,
} from '@electro/shared/lighting.ts';
import { z } from 'zod';
import { changeInput, changeProject } from '../change.ts';
import { groupMakeup, groupRef } from '../describe.ts';
import { explanationAnswer } from '../explain.ts';
import { resolve } from '../resolve.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const keyInput = z.strictObject({
  frame: z.string().describe('Рамката с ключа: id или единствено име'),
  key: z.int().min(1).optional().describe('номерът на Клавиша в Рамката, както го показват get_project и get_objects („Клавиш“: 1, 2…). Задължителен, когато Рамката има повече от един Клавиш'),
});
const keys = z.array(keyInput).max(100).default([]);
const members = z.array(z.string()).max(100).default([]);
const name = z.string().trim().min(1).max(100);
const group = z.string().describe('Осветителна група: id или единствено име');
const MEMBERS = 'Лампи и Изводи за кабел: id или единствено име на всеки';

const addInput = z.strictObject({
  name: name.optional().describe('име, например „Коридор“; без него е следващото „Група 1“, „Група 2“…'),
  keys: keys.describe('Клавишите, които я управляват'),
  members: members.describe(MEMBERS),
});
const editInput = z.strictObject({
  group,
  name: name.optional().describe('ново име'),
  add_keys: keys.describe('Клавиши, които влизат в групата'), remove_keys: keys.describe('Клавиши, които излизат от нея и остават без група'),
  add_members: members.describe(`Влизат в групата. ${MEMBERS}`), remove_members: members.describe('Излизат от нея и остават без група'),
});

export const editLighting = defineTool({
  name: 'edit_lighting',
  title: 'Осветителни групи',
  description: 'Свързва Клавиши с Лампи и Изводи за кабел: създава, променя и изтрива Осветителни групи в Работен Вариант. Лампа, която се пали от два края, е една група с Клавиш от всяка от двете Рамки. '
    + 'Клавиш и Лампа са най-много в една група: добавените в друга се преместват от досегашната си. Група, останала без Клавиши и без членове, отпада сама. '
    + 'Видът на управлението не се задава, а се изчислява от Клавишите; отговорът го дава за всяка създадена и променена група заедно с обяснението защо. Записва се всичко или нищо.',
  input: z.object({
    ...changeInput,
    add: z.array(addInput).max(100).default([]).describe('Нови групи'),
    change: z.array(editInput).max(100).default([]).describe('Промени в съществуващи групи; каквото не е посочено, остава'),
    remove: z.array(group).max(100).default([]).describe('Групи за изтриване: Лампите, Изводите и Клавишите им остават без група'),
  }),
  readOnly: false,
  run: ({ add, change, remove, ...input }, ctx) => changeProject(ctx, input, (P) => {
    if (!add.length && !change.length && !remove.length) throw new ToolRefusal('Не е казано какво да се направи: подай add, change или remove.');
    const refused: string[] = [], attempt = <T>(what: string, fn: () => T): T[] => {
      try { return [fn()]; } catch (e) {
        if (!(e instanceof ToolRefusal)) throw e;
        refused.push(`- ${what}: ${e.message}`); return [];
      }
    };
    const check = () => { if (refused.length) throw new ToolRefusal(`Нищо не е записано. Отказани:\n${refused.join('\n')}`); };

    // everything is found in the Project as Claude read it, and only then changed
    const once = onlyOnce();
    const key = (x: z.output<typeof keyInput>) => { const k = findKey(P, x); once(keyId(k.ref), keyText(k)); return k; };
    const member = (ref: string) => { const d = findMember(P, ref); once(d.id, d.name); return d; };
    const touched = (ref: string) => { const g = findGroup(P, ref); once(g.id, groupLabel(g)); return g; };
    const inside = (id: string, at: string | null, what: string) => {
      if (at !== id) throw new ToolRefusal(`${what} не е в ${groupLabel(groupById(P, id)!)}, а ${labelOf(P, at) ? `в ${labelOf(P, at)}` : 'без група'}.`);
    };
    const gone = remove.flatMap((ref) => attempt(`изтриване на „${ref}“`, () => touched(ref).id));
    const edits = change.flatMap((x) => attempt(`промяна на „${x.group}“`, () => {
      const { id } = touched(x.group), into = { keys: x.add_keys.map(key), members: x.add_members.map(member) }, out = { keys: x.remove_keys.map(key), members: x.remove_members.map(member) };
      if (!x.name && !into.keys.length && !into.members.length && !out.keys.length && !out.members.length) throw new ToolRefusal('не е казано какво да се промени.');
      for (const k of out.keys) inside(id, k.key.group, keyText(k));
      for (const d of out.members) inside(id, d.group, d.name);
      return { id, name: x.name, into, out };
    }));
    const fresh = add.flatMap((x, i) => attempt(`нова група ${x.name ? `„${x.name}“` : i + 1}`, () => {
      if (!x.keys.length && !x.members.length) throw new ToolRefusal('трябва поне един Клавиш, Лампа или Извод: празна група отпада сама.');
      return { name: x.name, keys: x.keys.map(key), members: x.members.map(member) };
    }));
    check();

    const was = snapshot(P);
    for (const id of gone) removeGroup(P, id);
    const put = (id: string | null, x: { keys: KeyAt[]; members: Member[] }) => {
      for (const k of x.keys) setKeyGroup(P, k.ref, id);
      for (const d of x.members) setMemberGroup(P, d.id, id);
    };
    for (const x of edits) { put(null, x.out); put(x.id, x.into); if (x.name) renameGroup(P, x.id, x.name); }
    const made = fresh.map((x) => {
      const g = addGroup(P);
      put(g.id, x);
      if (x.name) renameGroup(P, g.id, x.name);
      return { id: g.id, name: x.name };
    });
    pruneGroups(P);
    for (const { id, name } of [...edits, ...made]) {
      const g = name && groupById(P, id);
      if (g) attempt(`име „${name}“`, () => { if (P.groups.some((o) => o !== g && fold(groupLabel(o)) === fold(groupLabel(g)))) throw new ToolRefusal(`вече има ${groupLabel(g)}.`); });
    }
    check();
    return { project: P, summary: difference(P, was, new Set(gone), new Set(edits.map((x) => x.id))) };
  }),
});

const fold = (s: string) => s.toLocaleLowerCase('bg');
const keyText = (k: KeyAt) => `Клавиш ${k.number} на ${k.frame.name}`;
const labelOf = (P: Project, id: string | null) => { const g = groupById(P, id); return g ? groupLabel(g) : null; };

/** Refuses what one call names twice: it would be in two групи, or put in and taken out, and the order would decide. */
function onlyOnce(): (id: string, what: string) => void {
  const seen = new Set<string>();
  return (id, what) => {
    if (seen.has(id)) throw new ToolRefusal(`${what} се посочва два пъти в заявката.`);
    seen.add(id);
  };
}

/** The група by id, by how it reads („Група Хол“) or by the name kept on it („Хол“). */
const findGroup = (P: Project, ref: string) => groupById(P, resolve(P.groups.map((g) => ({ id: g.id, name: groupLabel(g), own: g.name })), ref, {
  one: 'Осветителна група', hint: 'get_project показва Осветителните групи.', aliases: (g) => [g.own],
}).id)!;

const findDevice = (P: Project, ref: string) => resolve(P.devices, ref, { one: 'устройство', hint: 'get_project показва устройствата.', describe: (d) => ({ вид: TYPES[d.type].label }) });

function findMember(P: Project, ref: string): Member {
  const d = findDevice(P, ref);
  if (!isMember(d)) throw new ToolRefusal(`${d.name} (${TYPES[d.type].label}) не е Лампа или Извод за кабел.`);
  return d;
}

function findKey(P: Project, x: z.output<typeof keyInput>): KeyAt {
  const d = findDevice(P, x.frame);
  if (d.type !== 'frame') throw new ToolRefusal(`${d.name} (${TYPES[d.type].label}) не е Рамка.`);
  const own = allKeys(P).filter((k) => k.frame === d);
  if (!own.length) throw new ToolRefusal(`Рамка ${d.name} няма Клавиши: в нея няма ключ.`);
  const list = own.map((k) => `${k.number} (${labelOf(P, k.key.group) ?? 'без група'})`).join(', ');
  if (x.key === undefined) {
    if (own.length > 1) throw new ToolRefusal(`Рамка ${d.name} има ${own.length} Клавиша: ${list}. Посочи key.`);
    return own[0]!;
  }
  const k = own.find((o) => o.number === x.key);
  if (!k) throw new ToolRefusal(`Рамка ${d.name} няма Клавиш ${x.key}. Клавишите ѝ са: ${list}.`);
  return k;
}

/** The групи as they are, and the група of every Клавиш and member, to tell afterwards what became of them. */
const snapshot = (P: Project) => ({
  groups: P.groups.map((g) => ({ ref: groupRef(g), json: JSON.stringify(answerOf(P, g.id)) })),
  places: [
    ...allKeys(P).map((k) => ({ what: keyText(k), group: labelOf(P, k.key.group), id: k.key.group, now: (Q: Project) => keyAt(Q, k.ref)?.key.group ?? null })),
    ...P.devices.filter(isMember).map((d) => ({ what: d.name, group: labelOf(P, d.group), id: d.group, now: (Q: Project) => Q.devices.filter(isMember).find((o) => o.id === d.id)?.group ?? null })),
  ],
});

function answerOf(P: Project, id: string) {
  const g = groupById(P, id)!;
  return { ...groupRef(g), ...groupMakeup(P, g), Управление: explanationAnswer(groupExplained(P, g)) };
}

/** What was done to the групи, those a move took something from among them: their Вид на управлението may be another too. */
function difference(P: Project, was: ReturnType<typeof snapshot>, gone: Set<string>, asked: Set<string>) {
  const before = new Map(was.groups.map((g) => [g.ref.id, g.json])), now = P.groups.map((g) => answerOf(P, g.id));
  const left = was.groups.filter((g) => !groupById(P, g.ref.id)).map((g) => g.ref);
  const moved = was.places.flatMap((x) => { const to = x.now(P); return x.group && to && to !== x.id ? [`${x.what}: от ${x.group} в ${labelOf(P, to)}`] : []; });
  const some = <T>(key: string, list: T[]) => (list.length ? { [key]: list } : {});
  return {
    ...some('добавени групи', now.filter((g) => !before.has(g.id))),
    ...some('променени групи', now.filter((g) => before.has(g.id) && (asked.has(g.id) || before.get(g.id) !== JSON.stringify(g)))),
    ...some('изтрити групи', left.filter((g) => gone.has(g.id))),
    ...some('отпаднали празни групи', left.filter((g) => !gone.has(g.id))),
    ...some('преместени', moved),
  };
}
