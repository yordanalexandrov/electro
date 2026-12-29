// Панел „Сметка“ (spec #27, §12 т. 9): the Количествена сметка next to „Проверки“, computed again on every
// change while it is shown. The breakdown is по Стаи (the default), по Вериги or обща; a click on a row lights
// its objects on the Plan and in 3D and the rest fades; ⓘ by each quantity unfolds „Откъде идва количеството“;
// the rows that hang on a Нерешена стойност are yellow rows of their own „за уточняване“ (§11 т. 4, §12 т. 8);
// „Изтегли CSV“ downloads the сметка (§12 т. 10) and „Печат“ prints only this section.
import { num } from '@electro/shared';
import { api, errText } from './api.ts';
import { bom, BOM_BYS, bomConsumers, quantitySource, type BomBy, type BomGroup, type BomLine } from '@electro/shared/bom.ts';
import { bomCsv, bomFileName } from './bomCsv.ts';
import { bindExplanations, explainAttrs, explanationHtml, infoButton } from './explanation.ts';
import { openGuide } from './guide/view.ts';
import { fmtDate } from './origin.ts';
import { app } from './state.ts';
import { focusSel, rebuild, toast } from './ui.ts';
import { showTab } from './panel.ts';
import { $, downloadFile, esc } from './util.ts';

export interface BomHooks {
  /** writes what is unsaved in the open Project; false when it could not */
  savedNow: () => Promise<boolean>;
}
let hooks: BomHooks;
export function initBom(h: BomHooks): void { hooks = h; }

/** The key of a row: its group and its Позиция, the same from one change to the next. */
const rowKey = (g: BomGroup, l: BomLine) => `${g.id ?? '-'}|${l.key}`;
/**
 * The row whose objects are lit now: only it shows as selected, though another row may light the same objects
 * (each Апарат of a Табло lights the Табло). It holds while `app.lit` does; anything that clears that clears it.
 */
let litRow: string | null = null;
const isLit = (g: BomGroup, l: BomLine) => !!app.lit && litRow === rowKey(g, l);

function lineHtml(g: BomGroup, l: BomLine): string {
  const key = 'bom:' + rowKey(g, l);
  return `<tr data-bom="${esc(rowKey(g, l))}" class="${[l.unresolved ? 'ures-line' : '', isLit(g, l) ? 'sel' : ''].filter(Boolean).join(' ')}"${l.unresolved ? ' title="Зависи от Нерешена стойност"' : ''}>
    <td>${esc(l.name)}${unresolvedNote(l)}</td><td class="num">${num(l.qty.value, 0)} ${infoButton(key, 'Откъде идва количеството: ' + l.name)}</td><td>${l.unit}</td></tr>
    <tr class="explain" ${explainAttrs(key)}><td colspan="3"><div class="small muted">Откъде идва количеството</div>${explanationHtml(l.qty.derivation)}</td></tr>`;
}

/** Under the name of a yellow row: „за уточняване“ and the Нерешени стойности it depends on, with their possibilities. */
const unresolvedNote = (l: BomLine) => (l.unresolved ? `<div class="small">за уточняване: ${esc(l.unresolvedWords)}</div>` : '');

/** The table „Консуматори“ (§12 т. 7), the same in the panel and in the print; a нерешена мощност is yellow. */
function consumersTable(tableClass: string): string {
  const rows = bomConsumers(app.S);
  return `<table class="${tableClass}"><tr><th>Консуматор</th><th>Стая</th><th class="num">Мощност</th><th>Верига</th></tr>
    ${rows.map((r) => `<tr${r.unresolved ? ' class="ures-line" title="Нерешена мощност"' : ''}><td>${esc(r.name)}</td><td>${esc(r.room)}</td><td class="num">${esc(r.power)}</td><td>${esc(r.circuit)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Няма лампи и Уреди.</td></tr>'}</table>`;
}

/** The tab „Сметка“ of the side panel; drawn only while it is shown, as it is computed from the whole Project. */
export function renderBom(): void {
  const el = $('tab-bom');
  if (el.hidden) return;
  const groups = bom(app.S, app.bomBy), lines = new Map<string, BomLine>();
  for (const g of groups) for (const l of g.lines) lines.set(rowKey(g, l), l);
  el.innerHTML = `<h3>Количествена сметка</h3>
    <div class="seg" role="group" aria-label="Разбивка">${BOM_BYS.map((b) => `<button type="button" data-bomby="${b.id}" class="${b.id === app.bomBy ? 'on' : ''}" aria-pressed="${b.id === app.bomBy}">${b.label}</button>`).join('')}</div>
    <p class="small muted">Клик на ред осветява обектите му в Плана и в 3D. ⓘ показва откъде идва количеството. Жълтите редове зависят от Нерешена стойност: клик на такъв ред отваря мястото, където тя се решава.</p>
    ${groups.map((g) => `<h4>${esc(g.title)}</h4>
      <table class="list bom"><tr><th>Позиция</th><th class="num">Количество</th><th>Мярка</th></tr>${g.lines.map((l) => lineHtml(g, l)).join('')}</table>`).join('') || '<p class="muted small">Няма Позиции.</p>'}
    <h4>Консуматори</h4><p class="small muted">Пенделите, Луните и Уредите не са Позиции. Списъкът е само за сведение.</p>
    ${consumersTable('list')}
    <div class="row"><button type="button" id="bomCsv">Изтегли CSV</button><button type="button" id="bomPrint">Печат</button></div>`;
  bindExplanations(el, (place) => openGuide(place, 'bom'));
  el.querySelectorAll<HTMLButtonElement>('[data-bomby]').forEach((b) => b.onclick = () => { app.bomBy = b.dataset.bomby as BomBy; app.lit = null; rebuild(); renderBom(); });
  el.querySelectorAll<HTMLElement>('tr[data-bom]').forEach((tr) => tr.onclick = (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const row = tr.dataset.bom!, l = lines.get(row)!;
    // a yellow row leads to where its Нерешена стойност is resolved: the Кабел or the Апарат in „Свойства“
    if (l.fix) { app.sel = l.fix; showTab('props'); focusSel(); rebuild(); return; }
    const off = !!app.lit && litRow === row;
    app.lit = off ? null : new Set(l.ids); litRow = off ? null : row;
    rebuild(); renderBom();
  });
  $('bomPrint').onclick = printBom;
  $('bomCsv').onclick = () => void downloadCsv($<HTMLButtonElement>('bomCsv'));
}

/**
 * „Изтегли CSV“ (§12 т. 10): writes what is unsaved, has the server keep the state as an Автоматична Версия if it
 * changed, as the print of the Пакет does, and saves the сметка of that state under the name of the Версия.
 */
async function downloadCsv(btn: HTMLButtonElement): Promise<void> {
  // the Версия in the name of the file is of the Project, which has not got it yet
  if (app.review) { toast('Сметката на Предложената промяна се изтегля, след като я приложите.'); return; }
  btn.disabled = true;
  try {
    if (!app.projectId || !(await hooks.savedNow())) return;
    let version;
    try { version = await api.printVersion(app.projectId, 'bom'); } catch (err) { toast(errText(err)); return; }
    downloadFile(new Blob([bomCsv(app.S)], { type: 'text/csv;charset=utf-8' }), bomFileName(app.S.name, version));
  } finally { btn.disabled = false; }
}

/** „Печат“ (§12 т. 9): only the сметка, on A4, through the print of the browser. */
function printBom(): void {
  const S = app.S, groups = bom(S, app.bomBy), by = BOM_BYS.find((b) => b.id === app.bomBy)!.label;
  $('printRoot').innerHTML = `<div class="bomprint">
    <h1>Количествена сметка</h1>
    <p class="muted">${esc(S.name)} · ${esc(fmtDate(new Date().toISOString()))} · разбивка ${esc(by)}</p>
    ${groups.map((g) => `<h3>${esc(g.title)}</h3><table><tr><th>Позиция</th><th class="num">Количество</th><th>Мярка</th><th>Откъде идва количеството</th></tr>
      ${g.lines.map((l) => `<tr${l.unresolved ? ' class="ures-line"' : ''}><td>${esc(l.name)}${unresolvedNote(l)}</td><td class="num">${num(l.qty.value, 0)}</td><td>${l.unit}</td><td class="small">${esc(quantitySource(l))}</td></tr>`).join('')}</table>`).join('')}
    <h3>Консуматори</h3>${consumersTable('')}
  </div>`;
  // the same print root and class as the Пакет: `afterprint` empties it and shows the app again
  document.body.classList.add('printing-package');
  window.print();
}
