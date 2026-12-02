// The Доклад от вноса (spec #27, §14 т. 8, 18) as HTML, for the preview of the import and the properties of the Project.
import type { ImportCounts, Project, ReportObject, ReportRow } from '@electro/shared';
import { TYPES } from './constants.ts';
import { devById } from './geometry.ts';
import { mostWallsUnmatched } from './reimport.ts';
import { esc } from './util.ts';

/** The object of a row as the Доклад names it: „Рамка К1“, „Кабел Каб1“. */
function objectName(P: Project | null, o: ReportObject, name: string): string {
  const d = o.kind === 'device' && P ? devById(P, o.id) : undefined;
  const word = d ? TYPES[d.type].label : OBJECT_WORDS[o.kind];
  return `${word} ${esc(name)}`;
}
const OBJECT_WORDS: Record<ReportObject['kind'], string> = { device: 'Елемент', cable: 'Кабел', hole: 'Отвор', lining: 'Предстенна обшивка', zone: 'Забранена зона' };

/** What one line of the Доклад от вноса says. */
export function reportRowText(row: ReportRow, P: Project | null = null): string {
  if (row.kind === 'unattached') {
    const [what, taken] = row.what === 'window' ? ['Прозорец', 'закачен'] : ['Врата', 'закачена'];
    return `${what}${row.name ? ` „${esc(row.name)}“` : ''}, ${Math.round(row.w * 100)} см, при (${row.x.toFixed(2)}; ${row.y.toFixed(2)}) м: не е ${taken} към стена`;
  }
  const what = objectName(P, row.object, row.name);
  if (row.kind === 'detached') return `${what}: Откачен, стената му я няма (Л11)`;
  return `${what}: преместен с ${Math.round(row.by * 100)} см${row.end ? ', в края на стената' : ''}`;
}

/** One line of the Доклад as in the preview: text only. */
export function reportRowHtml(row: ReportRow, P: Project | null = null): string {
  return `<li>${reportRowText(row, P)}</li>`;
}

/**
 * One line of the Доклад in the properties of the Project (§14 т. 18): it leads to its object, or for a door
 * no wall took to its place in the Plan (`data-report-go`), and the box marks the line as reviewed (`data-report-seen`), both by the index `i`.
 */
export function reportRowLive(P: Project, row: ReportRow, i: number): string {
  const text = reportRowText(row, P);
  const body = `<button class="link" data-report-go="${i}" title="${row.kind === 'unattached' ? 'Покажи мястото в Плана' : 'Покажи обекта'}">${text}</button>`;
  return `<li class="${row.reviewed ? 'muted' : ''}"><input type="checkbox" data-report-seen="${i}"${row.reviewed ? ' checked' : ''} title="Прегледан" aria-label="Прегледан ред">${body}</li>`;
}

/** The warning when most of the old walls found no wall in the file (`mostWallsUnmatched`); empty otherwise. */
export function originWarningHtml(c: ImportCounts['changes']): string {
  return c && mostWallsUnmatched(c)
    ? `<p class="small" role="alert"><b>Повечето стени не съвпадат. Вероятно началото на координатите е различно.</b> Съвпаднаха ${c.kept} от ${c.kept + c.removed} стени, а обектите по другите са Откачени. Ако това не е очаквано, „Отмени вноса“ връща Проекта.</p>`
    : '';
}

/** What a Повторен внос changes (§14 т. 8), counted before „Приложи“ and kept in the Доклад. */
export function changesHtml(c: NonNullable<ImportCounts['changes']>): string {
  const row = (label: string, n: number) => `<label>${label}</label><div class="num">${n}</div>`;
  return row('Нови стени', c.added) + row('Преместени стени', c.moved) + row('Изтрити стени', c.removed)
    + row('Засегнати елементи', c.devices) + row('Засегнати Кабели', c.cables) + row('Откачени обекти', c.detached);
}
