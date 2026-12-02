// Tables on A4 sheets of the Пакет за изпълнение (spec #27, §13 т. 2, раздели 6 и 7): a sheet has a fixed size
// and cuts off what does not fit, so the rows go on to the next sheet, each with the head of its table again.
// How high a row is on paper is estimated from its text and the widths of its columns, which the table keeps
// (`table-layout: fixed`), with a margin, so that what the estimate puts on a sheet is on it.
import type { Sheet } from './package.ts';
import { esc } from './util.ts';

/** A column: its head and width, mm; `num` aligns it to the right. */
export interface A4Col { head: string; w: number; num?: boolean }
/** A row: the HTML of its cells and the class of the row (`ures-line` for a yellow one). */
export interface A4Row { cells: string[]; cls?: string }
/** A table with an optional caption and note over it; `empty` is said in a row of its own when it has none. */
export interface A4Table { caption?: string; note?: string; cols: A4Col[]; rows: A4Row[]; empty?: string }

/** The width of the content of an A4 sheet, inside the frame, mm. */
export const A4_WIDTH = 180;
/** The height for the tables on an A4 sheet, under its title and clear of the title block, mm. */
const BUDGET = 228;
/** The font of a cell, its line, the padding and border of a row, and how wide a character is on average, mm. */
const FONT = 3, LINE = FONT * 1.35, ROW_PAD = 2.4, CHAR = FONT * 0.56;
/** A caption (h3 with its margins) and a note under it, mm. */
const CAPTION = 12, NOTE = 9;

/** The text of some HTML, as long as it reads. */
const plain = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&[a-z]+;/g, '&');
/** How many lines a text takes in a column `w` mm wide, a word that does not fit going to the next line. */
function lines(text: string, w: number): number {
  const per = Math.max(1, Math.floor((w - 3.2) / CHAR));
  let n = 0;
  for (const para of text.split('\n')) {
    let at = 0;
    n++;
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (at && at + 1 + word.length > per) { n++; at = 0; }
      at += (at ? 1 : 0) + word.length;
      while (at > per) { n++; at -= per; }
    }
  }
  return n;
}
/** How high a row is on paper, mm: its tallest cell, a `<div>` in it on a line of its own. */
function rowHeight(cells: string[], cols: A4Col[]): number {
  const n = Math.max(1, ...cells.map((c, i) => lines(plain(c.replace(/<div\b/g, '\n<div')), cols[i]?.w ?? A4_WIDTH)));
  return n * LINE + ROW_PAD;
}

const colgroup = (cols: A4Col[]) => `<colgroup>${cols.map((c) => `<col style="width:${c.w}mm">`).join('')}</colgroup>`;
const head = (cols: A4Col[]) => `<tr>${cols.map((c) => `<th${c.num ? ' class="num"' : ''}>${esc(c.head)}</th>`).join('')}</tr>`;
const row = (r: A4Row, cols: A4Col[]) => `<tr${r.cls ? ` class="${r.cls}"` : ''}>${r.cells.map((c, i) => `<td${cols[i]?.num ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`;

/** A title on sheet `i` of `n`: „Количествена сметка (2/3)“ from the second on. */
const numbered = (title: string, i: number, n: number) => (n > 1 ? `${title} (${i + 1}/${n})` : title);

/**
 * The tables on as many A4 sheets as they need, in order, under `title`: a table goes on to the next sheet with
 * its caption („… (продължение)“) and head again, and a caption is not left at the foot of a sheet without a row.
 * `intro` is HTML under the title of the first sheet, `introH` its height, mm.
 */
export function a4Sheets(title: string, tables: A4Table[], intro = '', introH = 0): Sheet[] {
  const pages: string[][] = [[]];
  let left = BUDGET - introH;
  const page = () => pages[pages.length - 1]!;
  const newPage = () => { pages.push([]); left = BUDGET; };
  for (const t of tables) {
    const rows = t.rows.length ? t.rows : [{ cells: [`<span class="muted">${esc(t.empty ?? '—')}</span>`] }];
    const heads = (more: boolean) => (t.caption ? CAPTION : 0) + (t.note && !more ? NOTE : 0) + rowHeight(t.cols.map((c) => c.head), t.cols);
    let open: string[] | null = null, more = false;
    const close = () => { if (open) page().push(open.join('') + '</table>'); open = null; };
    for (const r of rows) {
      const cells = r.cells.length === t.cols.length ? r.cells : [r.cells.join('')];
      const h = rowHeight(cells, t.cols.length === cells.length ? t.cols : [{ head: '', w: A4_WIDTH }]);
      if (!open && heads(more) + h > left && page().length) newPage();
      if (open && h > left) { close(); newPage(); }
      if (!open) {
        left -= heads(more);
        open = [`${t.caption ? `<h3>${esc(t.caption)}${more ? ' (продължение)' : ''}</h3>` : ''}${t.note && !more ? `<p class="note">${esc(t.note)}</p>` : ''}<table class="a4t">${colgroup(t.cols)}${head(t.cols)}`];
        more = true;
      }
      open.push(cells.length === t.cols.length ? row({ ...r, cells }, t.cols) : `<tr><td colspan="${t.cols.length}">${cells[0]}</td></tr>`);
      left -= h;
    }
    close();
  }
  return pages.map((p, i) => {
    const t = numbered(title, i, pages.length);
    return { title: t, size: 'A4' as const, html: `<h2>${esc(t)}</h2>${i ? '' : intro}${p.join('')}` };
  });
}
