// The Доклад от вноса (spec #27, §14 т. 18) as HTML, for the preview of the import and the properties of the Project.
import type { ReportRow } from '@electro/shared';
import { esc } from './util.ts';

/** One line of the Доклад от вноса. */
export function reportRowHtml(row: ReportRow): string {
  const [what, taken] = row.what === 'window' ? ['Прозорец', 'закачен'] : ['Врата', 'закачена'];
  return `<li>${what}${row.name ? ` „${esc(row.name)}“` : ''}, ${Math.round(row.w * 100)} см, при (${row.x.toFixed(2)}; ${row.y.toFixed(2)}) м: не е ${taken} към стена</li>`;
}
