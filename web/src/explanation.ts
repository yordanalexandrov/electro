// Обяснение next to a computed value (spec #27, §15 т. 1–3): ⓘ by the value,
// a click or tap unfolds the derivation under it in the current panel, and
// „Повече…“ leads to the place in the Ръководство. Hovering shows only `title`.
import { num, type Derivation, type Derived, type Source } from '@electro/shared';
import { esc } from './util.ts';

const SOURCE_KIND: Record<Source['kind'], string> = { field: 'поле', setting: 'настройка', standard: 'стандарт', calc: 'изчислено' };

/** The unfolded Обяснение: the formula, the current numbers, the source of each input and „Повече…“. */
export function explanationHtml(d: Derivation): string {
  return `<div class="formula">${esc(d.formula)}</div><div class="calc num">${esc(d.calc)}</div>
    <dl>${d.inputs.map((i) => `<dt>${esc(i.name)} <span class="num">${esc(i.value)}</span></dt><dd>${esc(SOURCE_KIND[i.source.kind])}: ${esc(i.source.label)}</dd>`).join('')}</dl>
    <a href="#" data-guide="${esc(d.guide)}">Повече…</a>`;
}

// which Обяснения are open, so they stay open when the panel is drawn again
const open = new Set<string>();

/** ⓘ that unfolds the Обяснение `key` of `what`, after `label` when there is one. */
export const infoButton = (key: string, what: string, label = ''): string =>
  `<button type="button" class="${label ? 'term' : 'info'}" data-explain="${esc(key)}" aria-expanded="${open.has(key)}" title="Обяснение: ${esc(what)}"${label ? '' : ` aria-label="Обяснение: ${esc(what)}"`}>${label ? esc(label) + ' ' : ''}<span aria-hidden="true">ⓘ</span></button>`;
/** The attributes of the element that holds the Обяснение `key`: hidden until its ⓘ unfolds it. */
export const explainAttrs = (key: string): string => `data-explain-for="${esc(key)}"${open.has(key) ? '' : ' hidden'}`;
const info = (key: string, d: Derivation, label = '') => infoButton(key, d.what, label);
const body = explainAttrs;

/** A row of a `.props` grid: the label with ⓘ, the value, and the Обяснение under them. */
export function calcRow(key: string, label: string, v: Derived<number>, unit = 'м'): string {
  return `<div>${info(key, v.derivation, label)}</div><div class="num">${num(v.value)} ${unit}</div>
    <div class="explain full" ${body(key)}>${explanationHtml(v.derivation)}</div>`;
}

/** A row of a `.props` grid for a value that is not a number (a Вид, a Верига): `text` is the value as shown. */
export function textRow(key: string, label: string, text: string, d: Derivation): string {
  return `<div>${info(key, d, label)}</div><div>${esc(text)}</div>
    <div class="explain full" ${body(key)}>${explanationHtml(d)}</div>`;
}

/** A table cell: the value with ⓘ. Its Обяснение goes in `calcDetail` after the row. */
export function calcCell(key: string, v: Derived<number>, bold = false): string {
  const n = num(v.value);
  return `<td class="num">${bold ? `<b>${n}</b>` : n} ${info(key, v.derivation)}</td>`;
}
/** The row under a table row that holds the Обяснения of its cells. */
export function calcDetail(cols: number, cells: [key: string, v: Derived<number>][]): string {
  return cells.map(([key, v]) => `<tr class="explain" ${body(key)}><td colspan="${cols}">${explanationHtml(v.derivation)}</td></tr>`).join('');
}

/** Wires ⓘ in `root` to unfold its Обяснение, and „Повече…“ to `more(place)`. */
export function bindExplanations(root: HTMLElement, more: (place: string) => void): void {
  root.querySelectorAll<HTMLButtonElement>('[data-explain]').forEach((b) => b.onclick = (e) => {
    e.stopPropagation();
    const key = b.dataset.explain!, el = root.querySelector<HTMLElement>(`[data-explain-for="${CSS.escape(key)}"]`);
    if (!el) return;
    el.hidden = !el.hidden; b.setAttribute('aria-expanded', String(!el.hidden));
    if (el.hidden) open.delete(key); else open.add(key);
  });
  root.querySelectorAll<HTMLAnchorElement>('.explain a[data-guide]').forEach((a) => a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); more(a.dataset.guide!); });
}
