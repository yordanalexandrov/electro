// Пакет за изпълнение, раздел „Количествена сметка“ (spec #27, §13 т. 2, раздел 6; §12): the сметка on A4 in the
// breakdown picked at the print. По Стаи (the default) it is a matrix, a row per Позиция and a column per Стая;
// по Вериги and обща it is a table per group, as the panel „Сметка“ has them. Every Позиция has „Откъде идва
// количеството“, a Позиция that hangs on a Нерешена стойност is a yellow row „за уточняване“, and the list
// „Консуматори“ ends it. A pure function of the Project; `package.ts` puts the sheets in the package.
import { num, type Project } from '@electro/shared';
import { a4Sheets, A4_WIDTH, type A4Col, type A4Row, type A4Table } from './a4Tables.ts';
import { bom, bomConsumers, bomItems, quantitySource, type BomBy, type BomLine } from './bom.ts';
import { roomName } from './geometry.ts';
import type { Sheet } from './package.ts';
import { esc } from './util.ts';

export const BOM_TITLE = 'Количествена сметка';

/** The widths of the columns, mm: the Позиция, its мярка and quantity, a Стая of the matrix, and the least for „Откъде“. */
const W = { name: 46, unit: 11, qty: 18, room: 12, from: 38 };
/** How many Стаи the matrix takes side by side on A4; more go in a table after it. */
const ROOMS_PER_TABLE = Math.floor((A4_WIDTH - W.name - W.unit - W.qty - W.from) / W.room);

/** The name of a Позиция, with „за уточняване“ and the Нерешени стойности it hangs on under it (§12 т. 8). */
const nameCell = (l: BomLine) => `${esc(l.name)}${l.unresolved ? `<div class="small">за уточняване: ${esc(l.unresolvedWords)}</div>` : ''}`;
const fromCell = (l: BomLine) => `<span class="small">${esc(quantitySource(l))}</span>`;
const total = (l: BomLine) => num(l.qty.value, 0);
const cls = (l: BomLine) => (l.unresolved ? 'ures-line' : undefined);

/** A part of a Позиция in one Стая: metres to 0,1 m as each Кабел is rounded, not up to a whole metre as the Позиция is. */
const part = (v: number, unit: string) => (!v ? '—' : unit === 'м' ? num(Math.round(v * 10) / 10, 1).replace(/,0$/, '') : num(v, 0));

/** По Стаи (§12 т. 9, §13 т. 2): a row per Позиция of the whole сметка, its part in each Стая, „Без Стая“ and Общо. */
function matrix(S: Project): A4Table[] {
  const lines = bom(S, 'total')[0]?.lines ?? [], items = bomItems(S);
  const rooms: { id: string | null; title: string }[] = S.layout.rooms.map((r) => ({ id: r.id, title: roomName(S, r) }));
  if (items.some((i) => i.room === null)) rooms.push({ id: null, title: 'Без Стая' });
  const qty = (key: string, room: string | null) => items.filter((i) => i.key === key && i.room === room).reduce((n, i) => n + i.qty, 0);
  const chunks: (typeof rooms)[] = [];
  for (let i = 0; i < rooms.length; i += ROOMS_PER_TABLE) chunks.push(rooms.slice(i, i + ROOMS_PER_TABLE));
  return (chunks.length ? chunks : [[]]).map((rs, n): A4Table => {
    const from = A4_WIDTH - W.name - W.unit - W.qty - rs.length * W.room;
    const cols: A4Col[] = [{ head: 'Позиция', w: W.name }, { head: 'Мярка', w: W.unit }, ...rs.map((r) => ({ head: r.title, w: W.room, num: true })), { head: 'Общо', w: W.qty, num: true }, { head: 'Откъде идва количеството', w: from }];
    const rows = lines.map((l): A4Row => ({ cls: cls(l), cells: [nameCell(l), l.unit, ...rs.map((r) => part(qty(l.key, r.id), l.unit)), `<b>${total(l)}</b>`, fromCell(l)] }));
    return { ...(chunks.length > 1 ? { caption: `Стаи ${n * ROOMS_PER_TABLE + 1}–${n * ROOMS_PER_TABLE + rs.length} от ${rooms.length}` } : {}), cols, rows, empty: 'Няма Позиции.' };
  });
}

/** По Вериги or обща: a table per group of the panel „Сметка“. */
function groups(S: Project, by: BomBy): A4Table[] {
  const cols: A4Col[] = [{ head: 'Позиция', w: W.name + 14 }, { head: 'Количество', w: W.qty + 4, num: true }, { head: 'Мярка', w: W.unit }];
  cols.push({ head: 'Откъде идва количеството', w: A4_WIDTH - cols.reduce((n, c) => n + c.w, 0) });
  const gs = bom(S, by);
  if (!gs.length) return [{ cols, rows: [], empty: 'Няма Позиции.' }];
  return gs.map((g) => ({
    ...(by === 'total' ? {} : { caption: g.title }), cols,
    rows: g.lines.map((l): A4Row => ({ cls: cls(l), cells: [nameCell(l), total(l), l.unit, fromCell(l)] })),
  }));
}

/** The list „Консуматори“ (§12 т. 7): the lamps and the Уреди, for information; a нерешена мощност is yellow. */
function consumers(S: Project): A4Table {
  return {
    caption: 'Консуматори', note: 'Лампите и Уредите не са Позиции. Списъкът е само за сведение.',
    cols: [{ head: 'Консуматор', w: 60 }, { head: 'Стая', w: 40 }, { head: 'Мощност', w: 25, num: true }, { head: 'Верига', w: A4_WIDTH - 125 }],
    rows: bomConsumers(S).map((r) => ({ ...(r.unresolved ? { cls: 'ures-line' } : {}), cells: [esc(r.name), esc(r.room), esc(r.power), esc(r.circuit)] })),
    empty: 'Няма лампи и Уреди.',
  };
}

const BY_WORDS: Record<BomBy, string> = { room: 'по Стаи', circuit: 'по Вериги', total: 'обща' };

/** The sheets of the section „Количествена сметка“ in the breakdown `by`, on A4. */
export function bomSheets(S: Project, by: BomBy): Sheet[] {
  const note = `Разбивка ${BY_WORDS[by]}. Само количества, без цени.${by === 'room' ? ' Кабелът се брои към Стаята, в която свършва. По Стаи метрите са до 0,1 м, а в „Общо“ сборът е нагоре до цял метър.' : ''} Жълтите редове са за уточняване.`;
  return a4Sheets(BOM_TITLE, [...(by === 'room' ? matrix(S) : groups(S, by)), consumers(S)], `<p class="note">${esc(note)}</p>`, 12);
}
