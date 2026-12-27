// The Доклад от вноса (spec #27, §14 т. 8, 18) as HTML, for the preview of the import and the properties of the Project.
import type { ImportCounts, Project, ReportObject, ReportRow } from '@electro/shared';
import { ROOM_KINDS, TYPES, WALL_MATERIALS } from '@electro/shared/constants.ts';
import { devById } from '@electro/shared/geometry.ts';
import { applianceTemplate } from '@electro/shared/appliances.ts';
import { mostWallsUnmatched } from './reimport.ts';
import { esc } from './util.ts';

/** The object of a row as the Доклад names it: „Рамка К1“, „Кабел Каб1“. */
function objectName(P: Project | null, o: ReportObject, name: string): string {
  const d = o.kind === 'device' && P ? devById(P, o.id) : undefined;
  const word = d ? TYPES[d.type].label : OBJECT_WORDS[o.kind];
  return `${word} ${esc(name)}`;
}
const OBJECT_WORDS: Record<ReportObject['kind'], string> = {
  device: 'Елемент', cable: 'Кабел', hole: 'Отвор', lining: 'Предстенна обшивка', zone: 'Забранена зона', wall: 'Стена', room: 'Стая', ceiling: 'Окачен таван',
};

/** What one line of the Доклад от вноса says. */
export function reportRowText(row: ReportRow, P: Project | null = null): string {
  if (row.kind === 'unattached') {
    const [what, taken] = row.what === 'window' ? ['Прозорец', 'закачен'] : ['Врата', 'закачена'];
    return `${what}${row.name ? ` „${esc(row.name)}“` : ''}, ${Math.round(row.w * 100)} см, при (${row.x.toFixed(2)}; ${row.y.toFixed(2)}) м: не е ${taken} към стена`;
  }
  const cmText = (m: number) => `${Math.round(m * 100)} см`;
  switch (row.kind) {
    case 'height': return `Таванът е на ${cmText(row.to)} вместо на ${cmText(row.from)}: устройствата на тавана го следват, а тези по стените пазят височината си`;
    case 'appliance': {
      const what = row.template ? `Уред „${applianceTemplate(row.template).label}“` : 'гнездо';
      const how = !row.template ? 'Рамка с гнездо' : applianceTemplate(row.template).connection === 'socket' ? 'Рамка с гнездо „на собствен контакт“' : 'Извод за кабел „директно“';
      const answer = row.answer === 'accepted' ? ': прието' : row.answer === 'declined' ? ': отказано, няма да се предлага отново' : '';
      return `Мебел „${esc(row.furniture.name)}“: предложение за ${what}, ${how} на стената зад нея${answer}`;
    }
    case 'furniture': {
      const what = `Мебелта на Уреда „${esc(row.name)}“`;
      return row.by === null ? `${what} я няма във файла. Уредът и Крайната му точка остават` : `${what} е преместена с ${cmText(row.by)}. Уредът и Крайната му точка остават`;
    }
    default: break;
  }
  const what = objectName(P, row.object, row.name);
  switch (row.kind) {
    case 'detached': return `${what}: Откачен, стената му я няма (Л11)`;
    case 'moved': return `${what}: преместен с ${cmText(row.by)}${row.end ? ', в края на стената' : ''}`;
    case 'inOpening': return `${what}: в отвора на врата или прозорец (Л12)`;
    case 'ceilingOut': return `${what}: не е в никоя Стая`;
    case 'material': return `${what}: слята от стени с различен Материал. Взет е „${WALL_MATERIALS[row.kept]}“ от най-дългата, другите са ${row.other.map((m) => `„${WALL_MATERIALS[m]}“`).join(', ')}`;
    case 'roomKind': {
      const answer = row.answer === 'accepted' ? ': прието' : row.answer === 'declined' ? ': отказано' : '';
      return `${what}: нова, предложение за Вид „${ROOM_KINDS[row.suggest]}“${answer}`;
    }
  }
}

/** A предложение (§14 т. 16–17) not answered yet: its row has „Приеми“ and „Откажи“. */
export const isOpenSuggestion = (row: ReportRow): boolean => (row.kind === 'appliance' || row.kind === 'roomKind') && row.answer === null;

/** Where a row of the Доклад leads (§14 т. 18): its object, the place of a door no wall took, a мебел, or nowhere. */
export function rowTarget(row: ReportRow): { object: ReportObject } | { x: number; y: number } | null {
  if (row.kind === 'unattached') return { x: row.x, y: row.y };
  if (row.kind === 'appliance') return row.object ? { object: row.object } : { x: row.furniture.x, y: row.furniture.y };
  if (row.kind === 'height') return null;
  return row.object ? { object: row.object } : null;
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
  const text = reportRowText(row, P), to = rowTarget(row);
  const body = to ? `<button class="link" data-report-go="${i}" title="${'object' in to ? 'Покажи обекта' : 'Покажи мястото в Плана'}">${text}</button>` : `<span>${text}</span>`;
  const answer = isOpenSuggestion(row) ? ` <span class="row"><button data-report-accept="${i}">Приеми</button><button data-report-decline="${i}">Откажи</button></span>` : '';
  return `<li class="${row.reviewed ? 'muted' : ''}"><input type="checkbox" data-report-seen="${i}"${row.reviewed ? ' checked' : ''} title="Прегледан" aria-label="Прегледан ред">${body}${answer}</li>`;
}

/** The note for a file older than Sweet Home 3D 6.4 (§14 т. 10); empty otherwise. */
export function oldFileNoteHtml(c: ImportCounts['changes']): string {
  return c?.oldFile
    ? '<p class="small"><b>Файлът е от Sweet Home 3D, по-стар от 6.4.</b> В него стените и Стаите нямат постоянен id, затова са съпоставени само по геометрия. Запишете файла с Sweet Home 3D 6.4 или по-нов, за да се съпоставят следващия път по id.</p>'
    : '';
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
