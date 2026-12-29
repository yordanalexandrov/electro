// Панел „Проверки“ (spec #27, §10 т. 2–6, §11 т. 4): the Проверки run ~300 ms after the
// last change, their rows in Грешки, Предупреждения, Приети отклонения and Нерешени, the
// counter in the top bar and „Приеми…“. Also the Настройки на Проекта (§5.1),
// where a Предупреждение is turned off for the whole Project, the Профил на поясите is chosen,
// and the profile „Достъпна среда“ (Р6), the Праг Р5, the Запълване на Отвор (К7), the Свободни места в Корпуса (Л9),
// the Резерв на край and the Запас за кабел и гофре of the Количествена сметка are set.
import { CABLE_MARGIN, CHECK_DELAY_MS, CHECKS, END_RESERVE, HOLE_FILL, PANEL_RESERVE, LEVEL_BG, mm2, sourceText, NFC_SOCKETS, NFC_THICK_MM2, SPARE_SHARE, WET_DISTANCE, type BeltProfile } from '@electro/shared';
import { explainAttrs, bindExplanations, infoButton } from './explanation.ts';
import { checkPlace, UNRESOLVED_PLACE } from './guide/build.ts';
import { openGuide } from './guide/view.ts';
import { commit, editable, pushHistory, saveChange, savePref } from './model.ts';
import { currentTab, openSide, showTab } from './panel.ts';
import { phoneTickShown, setPhoneLayout } from './layout.ts';
import { app } from './state.ts';
import { closeModal, focusSel, openModal, rebuild, toast } from './ui.ts';
import { rowsOfObject } from './marks.ts';
import { fixCable } from './tools.ts';
import { bindEnclosureOffers, enclosureOffersHtml } from './boardsPanel.ts';
import { cm } from '@electro/shared/util.ts';
import { $, debounce, esc } from './util.ts';
import { acceptDeviation, canAccept, checkReport, MARK_SIGN, setWarningOff, type CheckReport, type CheckRow, type UnresolvedRow } from '@electro/shared/validate.ts';
import { unresolvedExplained } from '@electro/shared/explained.ts';
import { UNRESOLVED_FIELDS } from '@electro/shared/unresolved.ts';

/** Runs the Проверки ~300 ms after the last call (§10 т. 4). */
export const scheduleChecks: () => void = debounce(runChecks, CHECK_DELAY_MS);

/** What the panel and the marks show of a report, to tell whether it changed. */
const shownOf = (r: CheckReport) => JSON.stringify([
  ...[r.errors, r.warnings, r.accepted].map((g) => g.map((x) => [x.check.id, x.sel?.id, x.name, x.detail, x.accepted?.reason])),
  r.unresolved.map((u) => [u.name, u.field, u.options, u.value.note, u.sel?.id, u.unchecked]),
]);

/**
 * Runs the Проверки now and shows them: the panel, the counter and the marks,
 * redrawn only when they changed. An Прието отклонение whose Проверка passes,
 * or whose object is gone, is dropped (§10 т. 2); undo brings it back with the
 * change that made it pass.
 */
export function runChecks(): void {
  const r = checkReport(app.S), changed = shownOf(r) !== shownOf(app.checks);
  app.checks = r;
  if (!app.readOnly && r.keep.length !== app.S.accepted.length) { app.S.accepted = r.keep; saveChange(); }
  renderCounter();
  if (changed) { rebuild(); renderChecks(); }
}

const GROUPS = [
  { key: 'errors', title: 'Грешки', cls: 'err', none: 'Няма Грешки.' },
  { key: 'warnings', title: 'Предупреждения', cls: 'warn', none: 'Няма Предупреждения.' },
  { key: 'accepted', title: 'Приети отклонения', cls: 'acc', none: 'Няма приети отклонения.' },
] as const;

/** A row's key, the same from one run to the next: the Проверка and its object. */
const rowKey = (row: CheckRow) => `${row.check.id}:${row.sel?.id ?? ''}`;
/** The Проверки of a crossing on a Кабел: „Поправи“ runs the choice at the obstacle again (§9 т. 5). */
const FIXABLE = ['К1', 'К2', 'К3'];
const fixable = (row: CheckRow) => row.sel?.kind === 'cable' && FIXABLE.includes(row.check.id) && !row.accepted && !app.readOnly;

function rowHtml(row: CheckRow, ref: string, cls: string): string {
  const c = row.check, key = 'chk:' + ref;
  const ro = app.readOnly;
  // one that fails with only some possibilities goes once the value is resolved: it is not accepted (§11 т. 2)
  const accept = row.unresolved ? `<dt>Нерешена стойност</dt><dd>Проверката не минава само с ${esc(row.unresolved.join('; '))}. Затова е Предупреждение, видимо и когато Предупрежденията са изключени. Решете стойността в свойствата на обекта.</dd></dl>`
    : row.accepted
    ? `<dt>Причина за приемането</dt><dd>${row.accepted.reason ? esc(row.accepted.reason) : '<span class="muted">без причина</span>'}</dd></dl>
       <div class="row"><button type="button" data-unaccept="${ref}"${ro ? ' disabled' : ''}>Отмени приемането</button></div>`
    : `</dl>${row.sel && !ro ? `<details class="accept"><summary>Приеми…</summary>
       <label class="small" for="r-${ref}">Причина${c.level === 'error' ? ' (задължителна при Грешка)' : ' (по желание)'}</label>
       <textarea id="r-${ref}" data-reason="${ref}" rows="2"></textarea>
       <div class="row"><button type="button" class="primary" data-accept="${ref}"${c.level === 'error' ? ' disabled' : ''}>Приеми</button></div></details>` : ''}`;
  return `<li class="crow ${cls}" data-row="${ref}">
    <div class="chead"><span class="cdot" aria-hidden="true">${MARK_SIGN[row.accepted ? 'accepted' : c.level]}</span><span class="ctext"><b>${esc(row.name)}</b> · ${esc(c.title)}</span>${fixable(row) ? `<button type="button" class="small" data-fix="${ref}">Поправи</button>` : ''}${infoButton(key, c.title)}</div>
    ${c.id === 'Л8' && row.sel && !row.accepted && !ro ? `<div class="row small">Корпуси, които стигат: ${enclosureOffersHtml(row.sel.id)}</div>` : ''}
    <div class="explain" ${explainAttrs(key)}>
      <div class="formula">${esc(c.id)} · ${esc(LEVEL_BG[c.level])}${row.unresolved ? ' · с Нерешена стойност: Предупреждение' : ''}</div>
      <dl>${row.detail ? `<dt>Стойност спрямо нормата</dt><dd class="num">${esc(row.detail)}</dd>` : ''}<dt>Защо</dt><dd>${esc(c.why)}</dd><dt>Как да се поправи</dt><dd>${esc(c.fix)}</dd><dt>Източник</dt><dd>${esc(sourceText(c.source))}</dd>
      ${accept}
      <a href="#" data-guide="${esc(checkPlace(c))}">Повече…</a>
    </div></li>`;
}

/** The tab „Проверки“ of the side panel. An open „Приеми…“ stays open, with what was typed in it. */
export function renderChecks(): void {
  const el = $('tab-checks'); const r = app.checks;
  const rows = new Map<string, CheckRow>();
  const typed = new Map([...el.querySelectorAll<HTMLTextAreaElement>('[data-reason]')].map((t) => [t.dataset.reason!, { text: t.value, open: !!t.closest('details')?.open }]));
  el.innerHTML = `<h3>Проверки</h3>
    <label class="small"><input type="checkbox" id="chkAll"${app.showAllWarnings ? ' checked' : ''}> Предупрежденията на всички обекти</label>
    ${GROUPS.map((g) => `<h4>${g.title} <span class="num muted">${r[g.key].length}</span></h4>
      <ul class="checklist">${r[g.key].map((row) => { const ref = rowKey(row); rows.set(ref, row); return rowHtml(row, ref, g.cls); }).join('') || `<li class="muted small">${g.none}</li>`}</ul>`).join('')}
    <h4>Нерешени <span class="num muted">${r.unresolved.length}</span></h4>
    <ul class="checklist">${r.unresolved.map((u, i) => unresolvedHtml(u, i)).join('') || '<li class="muted small">Няма нерешени стойности.</li>'}</ul>
    <p class="small muted">Изключените Предупреждения не се показват. Те се избират в <a href="#" id="chkSettings">Настройки на Проекта</a>.</p>`;
  const field = (attr: string, ref: string) => el.querySelector<HTMLElement>(`[${attr}="${CSS.escape(ref)}"]`);
  for (const [ref, t] of typed) {
    const area = field('data-reason', ref) as HTMLTextAreaElement | null; if (!area) continue;
    area.value = t.text; area.closest('details')!.open = t.open;
    (field('data-accept', ref) as HTMLButtonElement).disabled = !canAccept(rows.get(ref)!, t.text);
  }
  bindExplanations(el, (place) => openGuide(place, 'checks'));
  bindEnclosureOffers(el);
  $<HTMLInputElement>('chkAll').onchange = (e) => { app.showAllWarnings = (e.target as HTMLInputElement).checked; savePref(); rebuild(); };
  $('chkSettings').onclick = (e) => { e.preventDefault(); openSettings(); };
  el.querySelectorAll<HTMLElement>('.chead').forEach((h) => h.onclick = (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const li = h.parentElement!, sel = li.dataset.ures !== undefined ? r.unresolved[Number(li.dataset.ures)]?.sel : rows.get(li.dataset.row!)?.sel;
    if (!sel) return;
    app.sel = sel; focusSel(); commit();
  });
  el.querySelectorAll<HTMLTextAreaElement>('[data-reason]').forEach((t) => t.oninput = () => {
    const row = rows.get(t.dataset.reason!)!;
    (field('data-accept', t.dataset.reason!) as HTMLButtonElement).disabled = !canAccept(row, t.value);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => b.onclick = () => {
    const ref = b.dataset.accept!, row = rows.get(ref)!;
    const reason = (field('data-reason', ref) as HTMLTextAreaElement).value;
    if (!canAccept(row, reason)) { toast('При Грешка причината е задължителна.'); return; }
    if (!editable()) return;
    pushHistory(); acceptDeviation(app.S, row, reason); commit(); runChecks();
    toast('Приетото отклонение е записано');
  });
  el.querySelectorAll<HTMLButtonElement>('[data-fix]').forEach((b) => b.onclick = () => {
    const row = rows.get(b.dataset.fix!)!;
    app.sel = row.sel; focusSel(); commit();
    void fixCable(row.sel!.id);
  });
  el.querySelectorAll<HTMLButtonElement>('[data-unaccept]').forEach((b) => b.onclick = () => {
    const a = rows.get(b.dataset.unaccept!)!.accepted!;
    if (!editable()) return;
    pushHistory(); app.S.accepted = app.S.accepted.filter((x) => x.check !== a.check || x.objectId !== a.objectId); commit(); runChecks();
  });
}

/** How long the rows of a clicked badge stay lit, ms; the animation of `.crow.lit` in style.css is as long. */
const LIT_MS = 2400;
/**
 * A click on the badge of the object `id` on the drawing (§10 т. 6): selects the object, opens „Проверки“ at its
 * first row and lights all its rows for a moment. The drawing stays where it is.
 */
export function showObjectChecks(id: string): void {
  const found = rowsOfObject(app.checks, id); if (!found.length) return;
  app.sel = found[0]!.sel; app.litKey = null; commit();
  openSide(); showTab('checks');
  const el = $('tab-checks'), keys = new Set(found.map(rowKey));
  const rows = [...el.querySelectorAll<HTMLElement>('[data-row]')].filter((li) => keys.has(li.dataset.row!));
  // taken off first, so that a second click on the badge lights them again
  for (const li of rows) { li.classList.remove('lit'); void li.offsetWidth; li.classList.add('lit'); setTimeout(() => li.classList.remove('lit'), LIT_MS); }
  rows[0]?.scrollIntoView({ block: 'center' });
}

/**
 * A row of the group „Нерешени“ (§11 т. 4): the object, the field, its possibilities and its note; without
 * possibilities (or past the combinations the Проверки go through) „не може да се провери: нерешено <поле>“.
 */
function unresolvedHtml(u: UnresolvedRow, i: number): string {
  const key = 'ures:' + i, f = UNRESOLVED_FIELDS[u.value.field];
  const { head, why } = unresolvedExplained(u);
  return `<li class="crow ures-row" data-ures="${i}">
    <div class="chead"><span class="cdot" aria-hidden="true">?</span><span class="ctext"><b>${esc(u.name)}</b> · ${esc(head)}</span>${infoButton(key, `нерешено ${u.field}`)}</div>
    <div class="explain" ${explainAttrs(key)}>
      <div class="formula">Нерешена стойност: ${esc(u.field)}</div>
      <dl><dt>Възможности</dt><dd>${u.options.length ? esc(u.options.join(' | ')) : '<span class="muted">няма</span>'}</dd>
      <dt>Бележка</dt><dd>${u.value.note ? esc(u.value.note) : '<span class="muted">няма</span>'}</dd>
      <dt>Проверки</dt><dd>${esc(why)}${f.checks.length ? ` Полето четат ${esc(f.checks.join(', '))}.` : ''}</dd>
      <dt>Как да се реши</dt><dd>Изберете обекта и кликнете възможност в жълтото поле в „Свойства“.</dd></dl>
      <a href="#" data-guide="${UNRESOLVED_PLACE}">Повече…</a>
    </div></li>`;
}

/** The counter in the top bar: Грешки and Предупреждения; a click opens the panel. */
export function renderCounter(): void {
  const e = app.checks.errors.length, w = app.checks.warnings.length;
  const b = $('btnChecks');
  b.innerHTML = `Проверки <span class="cnt err${e ? '' : ' zero'}">${e}</span><span class="cnt warn${w ? '' : ' zero'}">${w}</span>`;
  b.title = b.ariaLabel = `Проверки: ${e} ${e === 1 ? 'Грешка' : 'Грешки'}, ${w} ${w === 1 ? 'Предупреждение' : 'Предупреждения'}`;
}

/** A setting of the Project with its Обяснение: what it is, its default and where that comes from, and what depends on it. */
interface Setting { id: string; label: string; what: string; byDefault: string; source: string; affects: string; guide: string }

const SETTINGS: Setting[] = [{
  id: 'disabledWarnings',
  label: 'Изключени Предупреждения',
  what: 'Предупреждения, които не се показват никъде в този Проект. Грешка не може да се изключи, а само да се приеме за конкретен обект с причина.',
  byDefault: 'няма: всички Предупреждения са включени.',
  source: 'Решението „Кои проверки и колко строги“ (§5.1 и §10 т. 3 на спецификацията): Предупреждение може да се изключи за целия Проект, Грешка не може.',
  affects: 'Панелът „Проверки“, броячът в горната лента и значките по обектите.',
  guide: 'proverki',
}, {
  id: 'beltProfile',
  label: 'Профил на поясите',
  what: 'Поясите в стените, по които минават Кабелите: по Наредба № 3, чл. 1717 (200 mm под тавана и над пода, до 200 mm покрай вратите) или зоните на DIN 18015-3 (15–45 cm под тавана и над пода, 10–30 cm до врати и ъгли).',
  byDefault: 'Наредба № 3: тя е задължителна в България, а DIN 18015-3 е германска практика.',
  source: 'Решението „Автоматично трасиране: подход и правила“ (§5.1 и §9 т. 3 на спецификацията).',
  affects: 'Линиите, към които прилепва Кабел по стена, нивата „под тавана“ и „над пода“ в Плана, слоят с поясите и Проверката: Т2 (Грешка) по Наредба № 3 или Т4 (Предупреждение) по DIN 18015-3. Смяната на профила не мести Трасетата, а само преизчислява Проверките.',
  guide: 'chertane#пояси',
}, {
  id: 'lampPower',
  label: 'Мощност на лампа',
  what: 'Мощността, с която се слага нов Пендел. Всяка лампа пази своята мощност и тя се сменя в свойствата ѝ.',
  byDefault: '15 W: типична LED лампа за жилище.',
  source: 'Решението „Модел на устройствата и консуматорите“ (§5.1 и §6 т. 5 на спецификацията).',
  affects: 'Мощността на новите Пендели и чрез нея I_B на осветителните Вериги. Лампите, които вече са сложени, не се променят. Луна, сменена на Пендел, взема тази мощност, ако е била с „Мощност на луна“.',
  guide: 'osvetlenie#видове-лампи',
}, {
  id: 'downlightPower',
  label: 'Мощност на луна',
  what: 'Мощността, с която се слага нова Луна. Всяка лампа пази своята мощност и тя се сменя в свойствата ѝ.',
  byDefault: '7 W: типична LED луна за жилище. Луните в Стая обикновено са няколко.',
  source: 'Решението за видовете лампи (спецификация #188).',
  affects: 'Мощността на новите Луни и чрез нея I_B на осветителните Вериги. Лампите, които вече са сложени, не се променят. Пендел, сменен на Луна, взема тази мощност, ако е бил с „Мощност на лампа“.',
  guide: 'osvetlenie#видове-лампи',
}, {
  id: 'stripPower',
  label: 'Мощност на ЛЕД лента',
  what: 'Мощността на метър, с която се чертае нова ЛЕД лента. Мощността на лентата е дължината ѝ по тази стойност. Всяка лента пази своята и тя се сменя в свойствата ѝ.',
  byDefault: '10 W/m: обичайна лента 24 V за осветление на жилище.',
  source: 'Решението за видовете лампи (спецификация #188).',
  affects: 'Мощността на новите ЛЕД ленти и чрез нея I_B на осветителните Вериги. Лентите, които вече са начертани, не се променят.',
  guide: 'osvetlenie#лед-лента',
}, {
  id: 'socketPower',
  label: 'Мощност на гнездо',
  what: 'Мощността, с която всяко гнездо влиза в товара на Веригата си.',
  byDefault: '300 W: обичайната стойност за изчисляване на контактни вериги в жилище.',
  source: 'Решението „Модел на устройствата и консуматорите“ (§5.1 и §6 т. 5 на спецификацията).',
  affects: 'I_B на всяка Верига с гнезда и Обяснението на I_B.',
  guide: 'tabla-i-verigi#i_b',
}, {
  id: 'kc',
  label: 'Kс по Вид на Верига',
  what: 'Коефициентът на едновременност: каква част от мощността на консуматорите се включва едновременно. Kс, зададен на самата Верига, е с предимство.',
  byDefault: '1,0 за осветителна, 0,6 за контактна и 1,0 за специална Верига.',
  source: 'Решението „Модел на устройствата и консуматорите“ (§5.1 и §6 т. 5 на спецификацията): лампите и директно захранените Уреди светят и работят заедно, а от гнездата се ползват само някои.',
  affects: 'I_B = ΣP × Kс / 230 V на всяка Верига без собствен Kс и Обяснението на I_B.',
  guide: 'tabla-i-verigi#i_b',
}, {
  id: 'accessible',
  label: 'Профил „Достъпна среда“',
  what: 'Контактите и ключовете се проверяват и за височина между 40 и 120 cm от пода, за да се стигат от инвалидна количка (Р6).',
  byDefault: 'изключен: правилото е задължително за достъпните маршрути в обществени сгради, не за обикновено жилище.',
  source: 'Наредба № РД-02-20-2/2021, чл. 64, и решението „Кои проверки и колко строги“ (§5.1 на спецификацията).',
  affects: 'Предупреждението Р6 за всяка Рамка с гнездо или ключ извън 40–120 cm. Р1 и Р2 по Наредба № 3 остават.',
  guide: checkPlace({ id: 'Р6' }),
}, {
  id: 'wetDistance',
  label: 'Праг Р5: контакт до мивка или котлон',
  what: 'Контакт по-близо от това разстояние (в плана) до мебел мивка или котлон дава Предупреждение Р5.',
  byDefault: `${cm(WET_DISTANCE)} cm: норма за това разстояние няма, а 60 cm е обичайната практика.`,
  source: 'Проучването „Норми за нормативните проверки“ не намери норма, затова решението „Кои проверки и колко строги“ (§5.1 на спецификацията) прави прага настройка.',
  affects: 'Предупреждението Р5 за всяка Рамка с гнездо.',
  guide: checkPlace({ id: 'Р5' }),
}, {
  id: 'В8',
  label: 'В8 по NF C 15-100',
  what: `Броят контакти на Верига се сравнява с френската NF C 15-100: до ${NFC_SOCKETS.thin} на Верига с 1,5 mm² и до ${NFC_SOCKETS.thick} на ${mm2(NFC_THICK_MM2)} и повече.`,
  byDefault: 'включено като Предупреждение: българските норми не ограничават броя контакти на Верига, а френската е полезна мярка.',
  source: 'Проучването „Норми за веригите в жилище“ и решението „Кои проверки и колко строги“ (§5.1 на спецификацията).',
  affects: 'Предупреждението В8 за всяка Верига с повече гнезда 230 V. Отметката е същата като „изключи В8“ в „Изключени Предупреждения“.',
  guide: checkPlace({ id: 'В8' }),
}, {
  id: 'holeFill',
  label: 'Запълване на Отвор (К7)',
  what: 'Каква част от площта на Отвор може да заемат външните сечения на Кабелите през него. Над нея Отворът дава Предупреждение К7.',
  byDefault: `${HOLE_FILL * 100} %: както при Кабели в тръба, за да се прокарват без нараняване и да остане място за още един.`,
  source: 'Решението „Автоматично трасиране: подход и правила“ (§5.1 и §9 т. 6 на спецификацията).',
  affects: 'Предупреждението К7 за всеки Отвор и реда „Запълване“ в свойствата му.',
  guide: checkPlace({ id: 'К7' }),
}, {
  id: 'spareShare',
  label: 'Свободни места в Корпуса (Л9)',
  what: 'Каква част от местата в Корпуса на всяко Табло трябва да остане свободна за бъдещи Вериги. Под нея Таблото дава Предупреждение Л9.',
  byDefault: `${SPARE_SHARE * 100} %: обичайната резерва в Табло за жилище.`,
  source: 'Решението „Изглед отпред на таблото“ (§5.1 и §6 т. 7 на спецификацията).',
  affects: 'Предупреждението Л9 за всяко Табло и Корпусите, които Грешката Л8 предлага: те оставят и тази резерва.',
  guide: checkPlace({ id: 'Л9' }),
}, {
  id: 'reserve',
  label: 'Резерв на край',
  what: 'Колко кабел се добавя в Количествената сметка на всеки край на Кабел: при Табло и при всеки друг край, и свободен.',
  byDefault: `${cm(END_RESERVE)} cm на всеки край и ${cm(PANEL_RESERVE)} cm при Табло: за свързване в кутията и за разпределяне в Таблото.`,
  source: 'Решението „Количествена сметка“ (§5.1 и §12 т. 2 на спецификацията).',
  affects: 'Метрите на всяка Позиция „Кабел“ в панела „Сметка“ и Обяснението им.',
  guide: 'kolichestvena-smetka#кабел',
}, {
  id: 'margin',
  label: 'Запас за кабел и гофре',
  what: 'Каква част от дължината се добавя отгоре на всеки Кабел и на гофрето за рязане, свързване и неравности по пътя.',
  byDefault: `${CABLE_MARGIN * 100} %: обичайният запас при количествена сметка.`,
  source: 'Решението „Количествена сметка“ (§5.1 и §12 т. 2–3 на спецификацията).',
  affects: 'Метрите на Позициите „Кабел“ и „Гофре“ в панела „Сметка“ и колоната „+ запас“ в „Списък“.',
  guide: 'chertane#запас',
}];

const PROFILES: { id: BeltProfile; label: string }[] = [
  { id: 'n3', label: 'Наредба № 3 (Т2, Грешка)' },
  { id: 'din', label: 'DIN 18015-3 (Т4, Предупреждение)' },
];

function settingHtml(s: Setting, control: string): string {
  const key = 'set:' + s.id;
  return `<div class="setting"><div>${infoButton(key, s.label, s.label)}</div>
    <div class="explain" ${explainAttrs(key)}>
      <div class="formula">${esc(s.what)}</div>
      <dl><dt>Подразбиране</dt><dd>${esc(s.byDefault)}</dd><dt>Откъде идва</dt><dd>${esc(s.source)}</dd><dt>Какво зависи от нея</dt><dd>${esc(s.affects)}</dd></dl>
      <a href="#" data-guide="${esc(s.guide)}">Повече…</a>
    </div>${control}</div>`;
}

/** Настройки на Проекта (§5.1): every setting with its Обяснение. */
export function openSettings(): void {
  const off = new Set(app.S.settings.disabledWarnings), ro = app.readOnly ? ' disabled' : '';
  const warnings = CHECKS.filter((c) => c.level === 'warning');
  const profile = app.S.settings.beltProfile, set = app.S.settings;
  const numIn = (key: string, v: number, unit: string, step: number, max?: number) =>
    `<label class="setnum"><input type="number" data-set="${key}" min="0"${max ? ` max="${max}"` : ''} step="${step}" value="${v}"${ro}> ${unit}</label>`;
  openModal(`${phoneTickShown() ? `<h2>На това устройство</h2>
    <div class="setting"><label><input type="checkbox" id="setPhone"${app.phone ? ' checked' : ''}> Телефонна подредба</label>
      <p class="small muted">Чертежът е на цял екран и само се разглежда, а свойствата са в долния панел. Включва се сама на малък екран. Изборът се пази на устройството, не в Проекта.</p></div>` : ''}
    <h2>Настройки на Проекта</h2>
    ${settingHtml(SETTINGS[1]!, `<div class="setlist">${PROFILES.map((p) => `<label><input type="radio" name="beltProfile" value="${p.id}"${p.id === profile ? ' checked' : ''}${ro}> ${esc(p.label)}</label>`).join('<br>')}</div>`)}
    ${settingHtml(SETTINGS[2]!, numIn('lampPower', set.lampPower, 'W', 1))}
    ${settingHtml(SETTINGS[3]!, numIn('downlightPower', set.downlightPower, 'W', 1))}
    ${settingHtml(SETTINGS[4]!, numIn('stripPower', set.stripPower, 'W/m', 0.1))}
    ${settingHtml(SETTINGS[5]!, numIn('socketPower', set.socketPower, 'W', 10))}
    ${settingHtml(SETTINGS[6]!, `<div class="setlist">${(['lighting', 'socket', 'special'] as const).map((k) => `${KIND_LABEL[k]} ${numIn('kc.' + k, set.kc[k], '', 0.1, 1)}`).join('<br>')}</div>`)}
    ${settingHtml(SETTINGS[7]!, `<div class="setlist"><label><input type="checkbox" id="setAccessible"${set.accessible ? ' checked' : ''}${ro}> проверявай 40–120 cm (Р6)</label></div>`)}
    ${settingHtml(SETTINGS[8]!, `<div class="setlist"><label><input type="number" id="setWet" min="1" step="5" inputmode="numeric" value="${cm(set.wetDistance)}"${ro}> cm</label></div>`)}
    ${settingHtml(SETTINGS[9]!, `<div class="setlist"><label><input type="checkbox" id="setNfc"${off.has('В8') ? '' : ' checked'}${ro}> проверявай броя контакти на Верига (В8)</label></div>`)}
    ${settingHtml(SETTINGS[10]!, `<div class="setlist"><label><input type="number" id="setFill" min="1" max="100" step="5" inputmode="numeric" value="${Math.round(set.holeFill * 100)}"${ro}> %</label></div>`)}
    ${settingHtml(SETTINGS[11]!, `<div class="setlist"><label><input type="number" id="setSpare" min="0" max="100" step="5" inputmode="numeric" value="${Math.round(set.spareShare * 100)}"${ro}> %</label></div>`)}
    ${settingHtml(SETTINGS[12]!, `<div class="setlist"><label><input type="number" id="setEnd" min="0" step="5" inputmode="numeric" value="${cm(set.endReserve)}"${ro}> cm на всеки край без Табло</label><br><label><input type="number" id="setPanelEnd" min="0" step="10" inputmode="numeric" value="${cm(set.panelReserve)}"${ro}> cm при Табло</label></div>`)}
    ${settingHtml(SETTINGS[13]!, `<div class="setlist"><label><input type="number" id="setMargin" min="0" max="100" step="1" inputmode="numeric" value="${Math.round(set.margin * 100)}"${ro}> %</label></div>`)}
    ${settingHtml(SETTINGS[0]!, `<ul class="setlist">${warnings.map((c) => `<li><label><input type="checkbox" data-off="${esc(c.id)}"${off.has(c.id) ? ' checked' : ''}${ro}> изключи <b>${esc(c.id)}</b> ${esc(c.title)}</label> <a href="#" data-guide="${esc(checkPlace(c))}" class="small">в Ръководството</a></li>`).join('')}</ul>`)}
    <div class="row"><button id="mNo">Затвори</button></div>`);
  const box = $('modalBox');
  const guide = (place: string) => { closeModal(); openGuide(place, currentTab()); };
  bindExplanations(box, guide);
  box.querySelectorAll<HTMLAnchorElement>('.setlist a[data-guide]').forEach((a) => a.onclick = (e) => { e.preventDefault(); guide(a.dataset.guide!); });
  box.querySelectorAll<HTMLInputElement>('[data-off]').forEach((cb) => cb.onchange = () => {
    if (!editable()) { cb.checked = !cb.checked; return; }
    pushHistory(); setWarningOff(app.S, cb.dataset.off!, cb.checked); commit(); runChecks();
    // „В8 по NF C 15-100“ above is the same switch
    if (cb.dataset.off === 'В8') $<HTMLInputElement>('setNfc').checked = !cb.checked;
  });
  box.querySelectorAll<HTMLInputElement>('[name="beltProfile"]').forEach((r) => r.onchange = () => {
    if (!editable()) { openSettings(); return; }
    // the Трасета stay as they are: only the Проверки are run again (§9 т. 5)
    pushHistory(); app.S.settings.beltProfile = r.value as BeltProfile; commit(); runChecks();
  });
  box.querySelectorAll<HTMLInputElement>('[data-set]').forEach((inp) => inp.onchange = () => {
    const v = parseFloat(inp.value.replace(',', '.'));
    if (!editable() || !Number.isFinite(v) || v < 0) { openSettings(); return; }
    pushHistory();
    const key = inp.dataset.set!;
    if (key === 'lampPower' || key === 'downlightPower' || key === 'stripPower' || key === 'socketPower') set[key] = v;
    else { const k = key.slice(3) as keyof typeof set.kc; set.kc[k] = Math.min(1, v); }
    commit();
  });
  $<HTMLInputElement>('setAccessible').onchange = (e) => {
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings.accessible = (e.target as HTMLInputElement).checked; commit(); runChecks();
  };
  $<HTMLInputElement>('setNfc').onchange = (e) => {
    if (!editable()) { openSettings(); return; }
    const on = (e.target as HTMLInputElement).checked;
    pushHistory(); setWarningOff(app.S, 'В8', !on); commit(); runChecks();
    const cb = box.querySelector<HTMLInputElement>('[data-off="В8"]'); if (cb) cb.checked = !on;
  };
  $<HTMLInputElement>('setWet').onchange = (e) => {
    const input = e.target as HTMLInputElement, v = parseFloat(input.value.replace(',', '.')) / 100;
    if (!(v > 0)) { input.value = String(cm(app.S.settings.wetDistance)); toast('Прагът трябва да е повече от 0 cm.'); return; }
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings.wetDistance = v; commit(); runChecks();
  };
  $<HTMLInputElement>('setFill').onchange = (e) => {
    const input = e.target as HTMLInputElement, v = parseFloat(input.value.replace(',', '.')) / 100;
    if (!(v > 0 && v <= 1)) { input.value = String(Math.round(app.S.settings.holeFill * 100)); toast('Запълването е между 1 и 100 %.'); return; }
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings.holeFill = v; commit(); runChecks();
  };
  $<HTMLInputElement>('setSpare').onchange = (e) => {
    const input = e.target as HTMLInputElement, v = parseFloat(input.value.replace(',', '.')) / 100;
    if (!(v >= 0 && v <= 1)) { input.value = String(Math.round(app.S.settings.spareShare * 100)); toast('Свободните места са между 0 и 100 %.'); return; }
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings.spareShare = v; commit(); runChecks();
  };
  const reserve = (id: string, key: 'endReserve' | 'panelReserve') => $<HTMLInputElement>(id).onchange = (e) => {
    const input = e.target as HTMLInputElement, v = parseFloat(input.value.replace(',', '.')) / 100;
    if (!(v >= 0)) { input.value = String(cm(app.S.settings[key])); toast('Резервът не може да е отрицателен.'); return; }
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings[key] = v; commit();
  };
  reserve('setEnd', 'endReserve'); reserve('setPanelEnd', 'panelReserve');
  $<HTMLInputElement>('setMargin').onchange = (e) => {
    const input = e.target as HTMLInputElement, v = parseFloat(input.value.replace(',', '.')) / 100;
    if (!(v >= 0 && v <= 1)) { input.value = String(Math.round(app.S.settings.margin * 100)); toast('Запасът е между 0 и 100 %.'); return; }
    if (!editable()) { openSettings(); return; }
    pushHistory(); app.S.settings.margin = v; commit();
  };
  document.getElementById('setPhone')?.addEventListener('change', (e) => setPhoneLayout((e.target as HTMLInputElement).checked));
  $('mNo').onclick = closeModal;
}

const KIND_LABEL = { lighting: 'осветителна', socket: 'контактна', special: 'специална' } as const;

export function initChecks(): void {
  $('btnChecks').onclick = () => { showTab('checks'); openSide(); };
  $('btnSettings').onclick = openSettings;
  renderCounter();
}
