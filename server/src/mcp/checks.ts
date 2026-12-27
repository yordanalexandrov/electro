// The Проверки in an answer: every row of a report as one line with a `ключ`, the same from one state of the
// Project to the next, so a tool that changes a Project tells the new Грешки from those that were there by
// comparing the ключове of the lines before and after.
import { checkById, LEVEL_BG, sourceText, type Project } from '@electro/shared';
import { unresolvedExplained } from '@electro/shared/explained.ts';
import { unresolvedReach } from '@electro/shared/unresolved.ts';
import type { CheckReport, CheckRow, Selection } from '@electro/shared/validate.ts';
import { objectsOf } from './objects.ts';

export const CHECK_GROUPS = ['Грешки', 'Предупреждения', 'Приети отклонения', 'Нерешени стойности'] as const;
export type CheckGroup = typeof CHECK_GROUPS[number];

export interface CheckLine {
  group: CheckGroup;
  /**
   * The Проверка and its object, by id: „В1:c15“; „В1:c15#2“ for a second row of the same two. Neither a name nor
   * a value is in it. The group is not either: a Грешка that was accepted keeps its ключ and changes its group.
   */
  key: string;
  /** the id of the Проверка; null for a Нерешена стойност */
  check: string | null;
  /** the name of the object; null when it is about the whole Project */
  name: string | null;
  /** the value that fails, or what is not resolved; null when there is none to say */
  detail: string | null;
  /** how it reads in an answer, its ключ first */
  row: { ключ: string } & Record<string, unknown>;
  /** whether it is about one of these objects */
  about(ids: ReadonlySet<string>): boolean;
}

/** The lines of a report of `P`, the groups in the order of `CHECK_GROUPS`. */
export function checkLines(P: Project, r: CheckReport): CheckLine[] {
  const kinds = new Map(objectsOf(P).map((o) => [o.id, o.kind]));
  const object = (id: string, name: string) => ({ id, вид: kinds.get(id), име: name });
  const seen = new Map<string, number>();
  const line = (group: CheckGroup, x: CheckRow): CheckLine => {
    const base = keyOf(x.check.id, x.sel), n = (seen.get(base) ?? 0) + 1, key = n > 1 ? `${base}#${n}` : base;
    seen.set(base, n);
    return {
      group, key, check: x.check.id, name: x.sel && x.name, detail: x.detail || null, about: (ids) => !!x.sel && ids.has(x.sel.id),
      row: {
        ключ: key, проверка: x.check.id, обект: x.sel ? object(x.sel.id, x.name) : null,
        ...(x.detail ? { стойност: x.detail } : {}),
        ...(x.unresolved ? { 'не минава само с': x.unresolved } : {}),
        ...(x.accepted ? { ниво: LEVEL_BG[x.check.level], причина: x.accepted.reason || 'без причина' } : {}),
      },
    };
  };
  return [
    ...r.errors.map((x) => line('Грешки', x)),
    ...r.warnings.map((x) => line('Предупреждения', x)),
    ...r.accepted.map((x) => line('Приети отклонения', x)),
    ...r.unresolved.map((u): CheckLine => {
      const { head, why } = unresolvedExplained(u), { owner, id, field, note } = u.value, key = `нерешено:${id}:${field}`;
      return {
        group: 'Нерешени стойности', key, check: null, name: u.name, detail: head,
        // the one of a Кабел is its own; the one of an Апарат or a Уред is also of what it reaches
        about: (ids) => ids.has(id) || (owner !== 'cable' && [...unresolvedReach(P, u.value)].some((x) => ids.has(x))),
        row: { ключ: key, обект: object(id, u.name), стойност: head, бележка: note, проверяване: why },
      };
    }),
  ];
}
const keyOf = (check: string, sel: Selection | null) => (sel ? `${check}:${sel.id}` : check);

/** The lines of `after` that are not in `before`; one that moved to another group is among them. */
export function linesNotIn(before: readonly CheckLine[], after: readonly CheckLine[]): CheckLine[] {
  const at = (l: CheckLine) => `${l.group} ${l.key}`, has = new Set(before.map(at));
  return after.filter((l) => !has.has(at(l)));
}

/** The lines under their groups, each group there even when it is empty. */
export const groupLines = (lines: readonly CheckLine[]) =>
  Object.fromEntries(CHECK_GROUPS.map((g) => [g, lines.filter((l) => l.group === g).map((l) => l.row)])) as Record<CheckGroup, CheckLine['row'][]>;

export const countLines = (lines: readonly CheckLine[]) =>
  Object.fromEntries(CHECK_GROUPS.map((g) => [g, lines.filter((l) => l.group === g).length])) as Record<CheckGroup, number>;

/** Each Проверка of the lines once, from the catalog: why it is there, how to put it right and its source. */
export function checksOf(lines: readonly CheckLine[]) {
  return Object.fromEntries([...new Set(lines.flatMap((l) => l.check ?? []))].map((id) => {
    const c = checkById(id)!;
    return [id, { заглавие: c.title, защо: c.why, 'как да се поправи': c.fix, източник: sourceText(c.source) }];
  }));
}
