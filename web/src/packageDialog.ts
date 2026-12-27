// The dialog „Пакет за изпълнение“ and the print (spec #27, §13 т. 1–2, 5–6):
// the sections are picked with checkboxes; „Печат“ writes what is unsaved,
// has the server keep the state as an Автоматична Версия if it changed, puts
// the sheets into #printRoot and calls `window.print()`. Chrome's „Запази като
// PDF“ makes one vector PDF of it, A3 and A4 mixed, with Noto Sans embedded.
import { api, errText } from './api.ts';
import { fmtDate, originText } from './origin.ts';
import { unresolvedValues } from '@electro/shared/unresolved.ts';
import { SLD_LAYOUTS, type SldLayout } from './boardSheets.ts';
import { BOM_BYS, type BomBy } from '@electro/shared/bom.ts';
import { defaultSections, errorsText, PACKAGE_SECTIONS, renderPackage, unresolvedText, versionText, type SectionId } from './package.ts';
import { app } from './state.ts';
import { closeModal, openModal, toast } from './ui.ts';
import { $, esc } from './util.ts';
import { checkReport } from '@electro/shared/validate.ts';

export interface PackageHooks {
  /** writes what is unsaved in the open Project; false when it could not */
  savedNow: () => Promise<boolean>;
}

let hooks: PackageHooks;

/** How many Нерешени стойности (§11) the Project has: the title sheet names them, in yellow. */
const unresolvedCount = (): number => unresolvedValues(app.S).length;

export function initPackage(h: PackageHooks): void {
  hooks = h;
  $('btnPackage').onclick = openPackage;
  // the sheets are only for the print of the Пакет; they go once it is done, and a plain print shows the app again
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing-package'); $('printRoot').innerHTML = ''; });
}

/** The подредба of the еднолинейна схема (§13 т. 3), picked at the print: E unless the user says otherwise. */
function layoutPicker(on: boolean): string {
  return `<fieldset class="pkg-sld small" data-for="board"${on ? '' : ' disabled'}>Подредба на еднолинейната схема:${SLD_LAYOUTS.map((l, i) => `
    <label><input type="radio" name="pkgSld" value="${l.id}"${i === 0 ? ' checked' : ''}> ${esc(l.title)} <span class="muted">· ${esc(l.what)}</span></label>`).join('')}</fieldset>`;
}

/** The breakdown of the Количествена сметка (§13 т. 2, раздел 6), picked at the print: по Стаи unless the user says otherwise. */
function bomPicker(on: boolean): string {
  return `<fieldset class="pkg-sld small" data-for="bom"${on ? '' : ' disabled'}>Разбивка:${BOM_BYS.map((b, i) => `
    <label><input type="radio" name="pkgBom" value="${b.id}"${i === 0 ? ' checked' : ''}> ${esc(b.label)}${b.id === 'room' ? ' <span class="muted">· матрица с колона за всяка Стая</span>' : ''}</label>`).join('')}</fieldset>`;
}

function openPackage(): void {
  if (!app.projectId) return;
  if (app.readOnly) { toast(app.review ? 'Предложената промяна не се печата. Първо я приложете.' : 'Изтрит Проект не се печата. Първо го възстановете.'); return; }
  const checks = checkReport(app.S), errors = checks.errors.length, unresolved = unresolvedCount();
  const picked = defaultSections(app.S, checks), notes = picked.has('notes');
  const row = (s: (typeof PACKAGE_SECTIONS)[number], i: number) => {
    // with unresolved Грешки the last section is always printed (§13 т. 5); with nothing in it, it is not printed at all
    const forced = s.id === 'notes' && errors > 0, empty = s.id === 'notes' && !notes;
    const on = s.ready && !empty && (picked.has(s.id) || forced);
    const note = !s.ready ? ' <span class="muted small">(предстои)</span>' : empty ? ' <span class="muted small">(няма какво)</span>' : '';
    return `<li><label><input type="checkbox" data-section="${s.id}"${on ? ' checked' : ''}${!s.ready || forced || empty ? ' disabled' : ''}>
      <b>${i + 1}. ${esc(s.title)}</b>${note}</label>
      <div class="muted small">${esc(s.what)}</div>${s.id === 'board' ? layoutPicker(on) : s.id === 'bom' ? bomPicker(on) : ''}</li>`;
  };
  openModal(`<h2>Пакет за изпълнение</h2>
    <p class="small muted">Изберете разделите. „Печат“ отваря печата на браузъра: изберете „Запази като PDF“. Ако има промени след последната Версия, печатът прави Автоматична Версия, а заглавният лист я назовава.</p>
    ${errors ? `<p class="perr small">${errorsText(errors)}: Пакетът ще е ЧЕРНОВА.</p>` : ''}
    ${unresolved ? `<p class="small">${unresolvedText(unresolved)}</p>` : ''}
    <ul class="pkglist">${PACKAGE_SECTIONS.map(row).join('')}</ul>
    <div class="row"><button id="pkgPrint" class="primary">Печат</button><button id="mNo">Отказ</button></div>`);
  $('mNo').onclick = closeModal;
  // the подредба is for the „Табло“ only and the разбивка for the сметка: off with their section
  for (const picker of $('modalBox').querySelectorAll<HTMLFieldSetElement>('.pkg-sld[data-for]')) {
    const box = $('modalBox').querySelector<HTMLInputElement>(`[data-section="${picker.dataset.for}"]`);
    if (box) box.onchange = () => { picker.disabled = !box.checked; };
  }
  $('pkgPrint').onclick = () => {
    const sections = new Set([...$('modalBox').querySelectorAll<HTMLInputElement>('[data-section]:checked')].map((c) => c.dataset.section as SectionId));
    if (!sections.size) { toast('Изберете поне един раздел.'); return; }
    const sld = ($('modalBox').querySelector<HTMLInputElement>('[name="pkgSld"]:checked')?.value ?? 'E') as SldLayout;
    const by = ($('modalBox').querySelector<HTMLInputElement>('[name="pkgBom"]:checked')?.value ?? 'room') as BomBy;
    void print(sections, sld, by);
  };
}

async function print(sections: Set<SectionId>, sld: SldLayout, bom: BomBy): Promise<void> {
  const btn = $<HTMLButtonElement>('pkgPrint');
  btn.disabled = true;
  try {
    if (!(await hooks.savedNow())) return;
    let version;
    try { version = await api.printVersion(app.projectId!); } catch (err) { toast(errText(err)); return; }
    const S = app.S;
    $('printRoot').innerHTML = renderPackage({
      S, checks: checkReport(S), sections, sld, bom,
      version: versionText(version),
      date: fmtDate(new Date().toISOString()),
      origin: S.origin && originText(S.origin, app.projects),
      unresolved: unresolvedCount(),
    });
    closeModal();
    await fontsLoaded();
    document.body.classList.add('printing-package');
    window.print();
  } finally { btn.disabled = false; }
}

/** The fonts of the sheets load only when used; the print must not start before they have. */
async function fontsLoaded(): Promise<void> {
  try {
    await Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 12px "Noto Sans"`, 'АаБбZz0')));
    await document.fonts.ready;
  } catch { /* print with what there is */ }
}
