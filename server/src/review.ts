// What a Предложена промяна changes, for the user who is to apply or reject it: the objects added, changed and
// removed, and what comes and goes from the Проверки. It is worked out from the two documents, so it is all of the
// change whichever tools made it, and not what Claude says of it.
import { isDeepStrictEqual } from 'node:util';
import { checkById, type Project } from '@electro/shared';
import { checkReport } from '@electro/shared/validate.ts';
import { checkLines, linesNotIn, type CheckGroup, type CheckLine } from './mcp/checks.ts';
import { objectsOf, type ObjectRef } from './mcp/objects.ts';

export type ChangedObject = Pick<ObjectRef, 'id' | 'kind' | 'name'>;

/** A row of the Проверки, in the words of the panel „Проверки“. */
export interface ReviewRow {
  key: string;
  group: CheckGroup;
  /** the id of the Проверка and its title; null for a Нерешена стойност */
  check: string | null;
  title: string | null;
  /** the object; null when it is about the whole Project */
  name: string | null;
  /** the value that fails, or what is not resolved */
  detail: string | null;
}

export interface Review {
  changes: { added: ChangedObject[]; changed: ChangedObject[]; removed: ChangedObject[]; other: string[] };
  checks: { fresh: ReviewRow[]; gone: ReviewRow[] };
}

export function reviewOf(base: Project, data: Project): Review {
  const before = objectsOf(base), after = objectsOf(data), was = documentsById(base), is = documentsById(data);
  const brief = ({ id, kind, name }: ObjectRef): ChangedObject => ({ id, kind, name });
  const lines = (P: Project) => checkLines(P, checkReport(P));
  const old = lines(base), now = lines(data);
  return {
    changes: {
      added: after.filter((o) => !was.has(o.id)).map(brief),
      changed: after.filter((o) => was.has(o.id) && !isDeepStrictEqual(was.get(o.id), is.get(o.id))).map(brief),
      removed: before.filter((o) => !is.has(o.id)).map(brief),
      other: OTHER.filter(([, of]) => !isDeepStrictEqual(of(base), of(data))).map(([what]) => what),
    },
    checks: { fresh: linesNotIn(old, now).map(reviewRow), gone: linesNotIn(now, old).map(reviewRow) },
  };
}

/** What a document has besides its objects. */
const OTHER: readonly [string, (P: Project) => unknown][] = [
  ['височината на тавана', (P) => P.layout.H],
  ['настройките на Проекта', (P) => P.settings],
  ['Приетите отклонения', (P) => P.accepted],
];

/** Every object with an id, as it is in the document. */
function documentsById(P: Project): Map<string, unknown> {
  const all = [...Object.values(P), ...Object.values(P.layout)].filter(Array.isArray).flat() as { id?: unknown }[];
  return new Map(all.flatMap((o) => (typeof o?.id === 'string' ? [[o.id, o]] : [])));
}

function reviewRow({ key, group, check, row }: CheckLine): ReviewRow {
  const object = row.обект as { име: string } | null, detail = row.стойност as string | undefined;
  return { key, group, check, title: check && checkById(check)!.title, name: object && object.име, detail: detail ?? null };
}
