// Пакет за изпълнение, раздел „Отклонения, нерешени грешки и стойности за уточняване“ (spec #27, §13 т. 2,
// раздел 7; §10 т. 2; §11): the Приети отклонения and the разрешени Отвори with their object, rule, source and
// reason, numbered Н1, Н2, …; the нерешени Грешки, numbered Е1, Е2, …; and the Нерешени стойности. The numbers
// are on the drawings too, in the badge by the object. The section is printed only when there is something in
// it; the нерешени Грешки are printed even when it is not picked (§13 т. 5). Pure functions of the Project and
// its Проверки; `package.ts` puts the sheets in the package and the marks on its drawings.
import { checkById, type CheckDef, type Hole, type Project } from '@electro/shared';
import { a4Sheets, A4_WIDTH, type A4Table } from './a4Tables.ts';
import { sourceText } from './guide/build.ts';
import type { Sheet } from './package.ts';
import { fmt } from '@electro/shared/util.ts';
import { esc } from './util.ts';
import type { CheckMark, CheckReport, UnresolvedRow } from '@electro/shared/validate.ts';

export const NOTES_TITLE = 'Отклонения, нерешени грешки и стойности за уточняване';
const DEVIATIONS = 'Отклонения от нормите', ERRORS = 'Нерешени грешки', UNRESOLVED = 'Стойности за уточняване';

/** A numbered row of the section: an Прието отклонение or a разрешен Отвор (Н1), or a нерешена Грешка (Е1). */
export interface NoteRow {
  /** „Н1“, „Е1“: the number of its mark on the drawings */
  no: string;
  /** the object the mark is on */
  objectId: string | null;
  object: string;
  /** „Л15 · Устройство без Кабел“ */
  rule: string;
  source: string;
  /** '' for a нерешена Грешка, or an Предупреждение accepted without one */
  reason: string;
}

/** What the section has, numbered as its marks on the drawings. */
export interface PackageNotes {
  deviations: NoteRow[];
  errors: NoteRow[];
  unresolved: UnresolvedRow[];
}

const rule = (c: CheckDef) => `${c.id} · ${c.title}`;
const HOST: Record<Hole['host'], string> = { beam: 'Греда', column: 'Колона', wall: 'стена' };

/** A разрешен Отвор as an Прието отклонение (§9 т. 6): the Пробив it allows, through a Греда or Колона (К1) or a стоманобетонна стена (К2). */
function holeRow(S: Project, o: Hole, no: string): NoteRow {
  const host = o.host === 'beam' ? S.beams.find((b) => b.id === o.hostId) : o.host === 'column' ? S.columns.find((c) => c.id === o.hostId) : S.layout.walls.find((w) => w.id === o.hostId);
  const check = checkById(o.host === 'wall' ? 'К2' : 'К1')!;
  return { no, objectId: o.id, object: `Разрешен Отвор ${o.name} Ø${fmt(o.dia * 1000, 0)} mm в ${HOST[o.host]} ${host?.name ?? '?'}`, rule: rule(check), source: sourceText(check.source), reason: o.reason };
}

/** The Приети отклонения (Грешки and Предупреждения, §10 т. 2) and the разрешени Отвори, the нерешени Грешки and the Нерешени стойности. */
export function packageNotes(S: Project, checks: CheckReport): PackageNotes {
  const deviations: NoteRow[] = checks.accepted.map((r, i) => ({
    no: `Н${i + 1}`, objectId: r.sel?.id ?? null, object: r.name, rule: rule(r.check), source: sourceText(r.check.source), reason: r.accepted?.reason ?? '',
  }));
  for (const o of S.holes.filter((h) => h.status === 'permitted')) deviations.push(holeRow(S, o, `Н${deviations.length + 1}`));
  const errors = checks.errors.map((r, i): NoteRow => ({ no: `Е${i + 1}`, objectId: r.sel?.id ?? null, object: r.name, rule: rule(r.check), source: sourceText(r.check.source), reason: '' }));
  return { deviations, errors, unresolved: checks.unresolved };
}

export const hasNotes = (n: PackageNotes) => n.deviations.length + n.errors.length + n.unresolved.length > 0;

/**
 * The marks of the Пакет on its drawings: a нерешена Грешка always (§13 т. 5), an Прието отклонение and a разрешен Отвор
 * with `deviations`, when the section that lists them is printed. Each object has every number of it in its badge
 * („Н1, Н3“, „Е2, Н1“), in the colour of the most severe.
 */
export function packageMarks(n: PackageNotes, deviations: boolean): { marks: Map<string, CheckMark>; labels: Map<string, string> } {
  const marks = new Map<string, CheckMark>(), labels = new Map<string, string>();
  const put = (rows: NoteRow[], m: CheckMark) => {
    for (const r of rows) {
      if (!r.objectId) continue;
      if (!marks.has(r.objectId)) marks.set(r.objectId, m);
      labels.set(r.objectId, labels.has(r.objectId) ? `${labels.get(r.objectId)}, ${r.no}` : r.no);
    }
  };
  put(n.errors, 'error');
  if (deviations) put(n.deviations, 'accepted');
  return { marks, labels };
}

const mark = (no: string, cls: string) => `<span class="${cls}">${esc(no)}</span>`;

function deviationsTable(rows: NoteRow[]): A4Table {
  return {
    caption: DEVIATIONS, note: 'Приетите Грешки и Предупреждения и разрешените Отвори. Номерът е и на чертежите, до обекта.',
    cols: [{ head: '№', w: 12 }, { head: 'Обект', w: 40 }, { head: 'Правило', w: 45 }, { head: 'Източник', w: 38 }, { head: 'Причина', w: A4_WIDTH - 135 }],
    rows: rows.map((r) => ({ cells: [mark(r.no, 'mark-o'), esc(r.object), esc(r.rule), esc(r.source), r.reason ? esc(r.reason) : '<span class="muted">—</span>'] })),
  };
}

function errorsTable(rows: NoteRow[]): A4Table {
  return {
    caption: ERRORS, note: 'Докато ги има, Пакетът е чернова. Номерът е и на чертежите, до обекта. Отворените Предупреждения не се печатат.',
    cols: [{ head: '№', w: 12 }, { head: 'Обект', w: 50 }, { head: 'Проверка', w: 60 }, { head: 'Източник', w: A4_WIDTH - 122 }],
    rows: rows.map((r) => ({ cells: [mark(r.no, 'mark-g'), esc(r.object), esc(r.rule), esc(r.source)] })),
  };
}

function unresolvedTable(rows: UnresolvedRow[]): A4Table {
  return {
    caption: UNRESOLVED, note: 'Стойности, оставени нарочно за по-късно. На чертежите и в сметката са в жълто.',
    cols: [{ head: 'Обект', w: 45 }, { head: 'Стойност', w: 30 }, { head: 'Възможности', w: 50 }, { head: 'Бележка', w: A4_WIDTH - 125 }],
    rows: rows.map((r) => ({
      cells: [esc(r.name), `<span class="unresolved">${esc(r.field)}</span>`, r.options.length ? esc(r.options.join(' | ')) : '<span class="muted">без възможности</span>', r.value.note ? esc(r.value.note) : '<span class="muted">—</span>'],
    })),
  };
}

/**
 * The sheets of the section on A4: with `picked`, all that is in it; without, only the нерешени Грешки, which are
 * printed whenever there are any. Under the name of its one part when it has only one, else under that of the section.
 */
export function notesSheets(n: PackageNotes, picked: boolean): Sheet[] {
  const parts: [string, A4Table][] = [];
  if (picked && n.deviations.length) parts.push([DEVIATIONS, deviationsTable(n.deviations)]);
  if (n.errors.length) parts.push([ERRORS, errorsTable(n.errors)]);
  if (picked && n.unresolved.length) parts.push([UNRESOLVED, unresolvedTable(n.unresolved)]);
  if (!parts.length) return [];
  // one part is under its own name: no caption over it
  if (parts.length === 1) return a4Sheets(parts[0]![0], [{ ...parts[0]![1], caption: undefined }]);
  return a4Sheets(NOTES_TITLE, parts.map(([, t]) => t));
}
