// The tab „Табла“ of the side panel (spec #27, §6 т. 6): the tree of every Табло with
// „+“, „↳“ and „✕“ on each row, the colour of the Plan, the properties of an Апарат
// and of a Верига, and the question which Верига a new Cable from a кутия takes.
import { amps, BREAKER_FIELDS, BREAKER_KINDS_BG, BreakerKindSchema, enclosureText, mm2, num, SECTIONS, SUPPLY_MIN_MM2, type Breaker, type Circuit, type Device, type Enclosure } from '@electro/shared';
import { autoArrange, enclosureOf, enclosureOffers, frontLayout, overflows, placesIn, type Panel } from '@electro/shared/front.ts';
import { boardTree, canHaveChild, moveTargets, moveUnder, plus, remove, setBreakerKind, setFeed, type BoardNode } from '@electro/shared/boards.ts';
import {
  breakerById, breakerLabel, CIRCUIT_KINDS, circuitById, circuitColour, circuitName, circuitDevices, circuitIB, circuitInBathroom,
  circuitKc, circuitKind, circuitLabel, circuitPanelId, deviceCircuits, fedPanels, feedOf, isFedFrom, panelIB, rcdLabel, rcdOf,
} from '@electro/shared/circuits.ts';
import { calcRow, textRow } from './explanation.ts';
import { circuitIZ } from '@electro/shared/rating.ts';
import { derivedOver } from '@electro/shared/unresolved.ts';
import { circuitProtection, protectionVerdict } from '@electro/shared/validate.ts';
import { devById } from '@electro/shared/geometry.ts';
import { commit, editable, pushHistory, savePref } from './model.ts';
import { app } from './state.ts';
import { closeModal, openModal, rebuild, setView } from './ui.ts';
import { renderSide } from './panel.ts';
import { $, esc, numIn } from './util.ts';
import { unresolvedControl } from './unresolvedPanel.ts';

export function renderBoards(): void {
  const S = app.S, el = $('tab-boards');
  const panels = S.devices.filter((d) => d.type === 'panel');
  const by = (v: 'section' | 'circuit', label: string) => `<button data-color="${v}" class="${app.planColor === v ? 'on' : ''}" aria-pressed="${app.planColor === v}">${label}</button>`;
  el.innerHTML = `<div class="row seg"><span class="small muted">Кабели</span>${by('section', 'по сечение')}${by('circuit', 'по Верига')}</div>
    ${panels.map(panelTree).join('') || '<p class="small muted">Няма Табло. Сложете го с инструмента „Табло“ върху стена.</p>'}
    <p class="small muted">„+“ добавя Апарат под реда (под автомат или RCBO: Верига), „↳“ го мести под друг, а „✕“ го изтрива с всичко под него. Кабелите на изтрита Верига остават без Верига. Избраната Верига се оцветява на плана.</p>`;
  el.querySelectorAll<HTMLElement>('[data-color]').forEach((b) => b.onclick = () => { app.planColor = b.dataset.color === 'circuit' ? 'circuit' : 'section'; savePref(); rebuild(); renderSide(); });
  el.querySelectorAll<HTMLElement>('[data-node]').forEach((row) => {
    const node = parseNode(row.dataset.node!);
    row.onclick = () => { if (node.kind !== 'panel') { app.sel = { kind: node.kind, id: node.id }; commit(); } };
    row.querySelector<HTMLElement>('[data-act="plus"]')?.addEventListener('click', (e) => { e.stopPropagation(); change(() => { const n = plus(S, node); if (n) app.sel = { kind: 'breakerId' in n ? 'circuit' : 'breaker', id: n.id }; }); });
    row.querySelector<HTMLElement>('[data-act="del"]')?.addEventListener('click', (e) => { e.stopPropagation(); change(() => { remove(S, node); app.sel = null; }); });
    row.querySelector<HTMLElement>('[data-act="move"]')?.addEventListener('click', (e) => { e.stopPropagation(); app.moving = node.kind === 'panel' || isMoving(node) ? null : { kind: node.kind, id: node.id }; renderBoards(); });
    const to = row.querySelector<HTMLSelectElement>('[data-act="to"]');
    if (to) { to.onclick = (e) => e.stopPropagation(); to.onchange = () => { app.moving = null; change(() => moveUnder(S, node, to.value || null)); }; }
  });
}

const parseNode = (s: string): BoardNode => { const [kind, id] = s.split(':') as [BoardNode['kind'], string]; return { kind, id }; };
const isMoving = (n: BoardNode) => app.moving?.kind === n.kind && app.moving.id === n.id;
/** A change to the tree: one step of undo, then everything is drawn again. */
function change(fn: () => unknown): void { if (!editable()) return; pushHistory(); fn(); commit(); }

/** One Табло: its name with „+“, then its Апарати and Вериги indented under it. */
function panelTree(d: Device): string {
  const S = app.S;
  const rows = boardTree(S, d.id).map((r) => {
    const node: BoardNode = r.kind === 'breaker' ? { kind: 'breaker', id: r.breaker.id } : { kind: 'circuit', id: r.circuit.id };
    const label = r.kind === 'breaker' ? esc(breakerLabel(r.breaker)) : `<span class="swatch" style="background:${circuitColour(S, r.circuit)}"></span>Верига ${esc(circuitLabel(S, r.circuit))}`;
    return row(node, label, r.depth + 1);
  });
  // a подтабло shows its захранваща Верига; its I_B, with the Обяснение, is in its properties (§6 т. 6)
  const feed = feedOf(S, d.id);
  const fed = feed ? ` <span class="small muted">← Верига ${esc(circuitLabel(S, feed))}</span>` : '';
  return `<div class="tree" role="tree" aria-label="Табло ${esc(d.name)}">${row({ kind: 'panel', id: d.id }, `<b>Табло ${esc(d.name)}</b>${fed}`, 0)}${rows.join('')}</div>`;
}

function row(node: BoardNode, label: string, depth: number): string {
  const S = app.S, sel = app.sel?.kind === node.kind && app.sel.id === node.id;
  const add = canHaveChild(S, node) ? `<button data-act="plus" title="Добави под реда" aria-label="Добави под ${esc(stripTags(label))}">+</button>` : '';
  const move = node.kind === 'panel' ? '' : `<button data-act="move" title="Премести под друг" aria-label="Премести ${esc(stripTags(label))}" aria-expanded="${isMoving(node)}">↳</button>`;
  const del = node.kind === 'panel' ? '' : `<button data-act="del" class="danger" title="Изтрий с всичко под него" aria-label="Изтрий ${esc(stripTags(label))}">✕</button>`;
  return `<div class="trow${sel ? ' sel' : ''}" role="treeitem" aria-level="${depth + 1}" aria-selected="${sel}" data-node="${node.kind}:${esc(node.id)}" style="padding-left:${depth * 14 + 4}px">
    <span class="tlabel">${label}</span>${add}${move}${del}</div>${isMoving(node) ? moveSelect(node, depth) : ''}`;
}
const stripTags = (html: string) => html.replace(/<[^>]*>/g, '');

/** The open „↳“: where the row can go. */
function moveSelect(node: BoardNode, depth: number): string {
  const S = app.S;
  const current = node.kind === 'circuit' ? circuitById(S, node.id)?.breakerId : breakerById(S, node.id)?.parentId ?? '';
  const opts = moveTargets(S, node).map((t) => `<option value="${esc(t.id ?? '')}" ${t.id === current || (t.id === null && current === '') ? 'selected' : ''}>${t.breaker ? esc(breakerLabel(t.breaker)) : 'направо в Таблото'}</option>`);
  return `<div class="trow" data-node="${node.kind}:${esc(node.id)}" style="padding-left:${depth * 14 + 18}px"><label class="small muted">под</label> <select data-act="to" aria-label="Къде отива">${opts.join('')}</select></div>`;
}

/** The properties of an Апарат or a Верига, in the tab „Свойства“ (§6 т. 6). */
export function nodePropsHtml(sel: { kind: 'breaker' | 'circuit'; id: string }): string {
  const S = app.S;
  if (sel.kind === 'breaker') {
    const b = breakerById(S, sel.id)!;
    const shows = (f: 'In' | 'curve' | 'idn') => BREAKER_FIELDS[b.kind].includes(f);
    const field = (f: 'In' | 'curve' | 'idn') => ({ owner: 'breaker' as const, id: b.id, field: f });
    const opt = <T extends string>(vals: readonly T[], cur: T, label: (v: T) => string = (v) => v) => vals.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(label(v))}</option>`).join('');
    return `<h3>Апарат</h3><div class="props">
      <label for="bName">Име</label><input type="text" id="bName" value="${esc(b.name)}">
      <label for="bKind">Вид</label><select id="bKind">${opt(BreakerKindSchema.options, b.kind, (k) => BREAKER_KINDS_BG[k])}</select>
      ${shows('In') ? `<label for="bIn">I_n</label>${unresolvedControl(field('In'), `<div><input type="number" id="bIn" min="1" step="1" value="${b.In}"> A</div>`)}` : ''}
      ${shows('curve') ? `<label for="bCurve">Характеристика</label>${unresolvedControl(field('curve'), `<select id="bCurve">${opt(['B', 'C'] as const, b.curve)}</select>`)}` : ''}
      ${shows('idn') ? `<label for="bIdn">I_Δn</label>${unresolvedControl(field('idn'), `<div><input type="number" id="bIdn" min="1" step="1" value="${b.idn}"> mA</div>`)}
        <label for="bType">Тип</label><select id="bType">${opt(['AC', 'A'] as const, b.rcdType)}</select>
        <label for="bDelay">Закъснение</label><select id="bDelay">${opt(['general', 'S'] as const, b.rcdDelay ?? 'general', (v) => (v === 'S' ? 'S (селективна)' : 'обикновена'))}</select>` : ''}
      <label for="bPoles">Полюси</label><select id="bPoles">${opt(['1P', '1P+N', '2P'] as const, b.poles)}</select>
      <label for="bWidth">Ширина</label><div><input type="number" id="bWidth" min="1" step="1" value="${b.width}"> DIN модула</div>
      <label>Табло</label><div>${esc(devById(S, b.panelId)?.name ?? '?')}</div>
      <div class="full row"><button id="bDel" class="danger">Изтрий с всичко под него</button></div></div>`;
  }
  const c = circuitById(S, sel.id)!, b = breakerById(S, c.breakerId);
  // what a Нерешена стойност reaches shows each of its possibilities (§11), and the verdict is that of „Проверки“
  const kindWords = (k: ReturnType<typeof circuitKind>['value']) => (k ? CIRCUIT_KINDS[k] : 'без консуматори');
  const name = circuitName(S, c), kind = derivedOver(S, c.id, ['power'], () => circuitKind(S, c), kindWords), rcd = rcdOf(S, c), devs = circuitDevices(S, c);
  const ib = derivedOver(S, c.id, ['power'], () => circuitIB(S, c), amps);
  const iz = circuitIZ(S, c) && derivedOver(S, c.id, ['section'], () => circuitIZ(S, c)!, amps), pr = circuitProtection(S, app.checks, c), fed = fedPanels(S, c);
  // the Kс the Верига takes while none is set on it, as I_B takes it
  const kcDefault = circuitKc(S, { ...c, kc: null }).value;
  return `<h3><span class="swatch" style="background:${circuitColour(S, c)}"></span>Верига ${esc(circuitLabel(S, c))}</h3><div class="props">
    <label for="vName">Име</label><input type="text" id="vName" value="${esc(c.name)}" placeholder="${esc(name.value)}">
    ${c.name.trim() ? '' : textRow('name:' + c.id, 'По подразбиране', name.value, name.derivation)}
    <label>Апарат</label><div>${b ? esc(breakerLabel(b)) : '?'}</div>
    ${textRow('kind:' + c.id, 'Вид', kind.text + (circuitInBathroom(S, c) ? ' · баня' : ''), kind.derivation)}
    <label for="vKc">Kс</label><div><input type="number" id="vKc" min="0" max="1" step="0.1" value="${c.kc ?? ''}" placeholder="${num(kcDefault, 1)}"> <span class="small muted">${c.kc === null ? 'по Вида' : 'зададен'}</span></div>
    ${textRow('ib:' + c.id, 'I_B', ib.text, ib.derivation)}
    ${iz ? textRow('iz:' + c.id, 'I_Z', iz.text, iz.derivation) : '<label>I_Z</label><div class="muted">няма Кабели</div>'}
    ${textRow('prot:' + c.id, 'I_B ≤ I_n ≤ I_Z', `${pr.text} ${protectionVerdict(pr)}`, pr.derivation)}
    <label>ДТЗ</label><div>${rcd ? esc(rcdLabel(S, rcd, circuitPanelId(S, c))) : '<span class="pill warn">няма</span>'}</div>
    ${fed.length ? `<label>Захранва</label><div>${fed.map((d) => `<button class="pill" data-dev="${esc(d.id)}">Табло ${esc(d.name)}</button>`).join(' ')}</div>` : ''}
    <label>Устройства</label><div>${devs.length ? devs.map((d) => `<button class="pill" data-dev="${esc(d.id)}">${esc(d.name)}</button>`).join(' ') : '<span class="muted">няма</span>'}</div>
    <div class="full row"><button id="vDel" class="danger">Изтрий Веригата</button></div></div>
    <p class="small muted">Устройствата и Видът идват от Кабелите на Веригата: сменете Веригата на Кабел в свойствата му. I_Z е по най-слабия Кабел на Веригата, а неговото по най-лошия му Участък.</p>`;
}
export function bindNodeProps(el: HTMLElement, sel: { kind: 'breaker' | 'circuit'; id: string }): void {
  const S = app.S, val = (e: Event) => (e.target as HTMLInputElement).value;
  const on = (id: string, fn: (e: Event) => unknown) => { const x = el.querySelector<HTMLElement>('#' + id); if (x) x.onchange = (e) => change(() => fn(e)); };
  if (sel.kind === 'breaker') {
    const b = breakerById(S, sel.id)!;
    on('bName', (e) => { b.name = val(e).trim(); });
    on('bKind', (e) => { if (!setBreakerKind(S, b.id, BreakerKindSchema.parse(val(e)))) toastRefused(); });
    on('bIn', (e) => { const v = numIn(val(e)); if (v > 0) b.In = v; });
    on('bCurve', (e) => { b.curve = val(e) === 'C' ? 'C' : 'B'; });
    on('bIdn', (e) => { const v = numIn(val(e)); if (v > 0) b.idn = v; });
    on('bType', (e) => { b.rcdType = val(e) === 'AC' ? 'AC' : 'A'; });
    on('bDelay', (e) => { if (val(e) === 'S') b.rcdDelay = 'S'; else delete b.rcdDelay; });
    on('bPoles', (e) => { const v = val(e); if (v === '1P' || v === '1P+N' || v === '2P') b.poles = v; });
    on('bWidth', (e) => { const v = Math.round(numIn(val(e))); if (v >= 1) b.width = v; });
    el.querySelector<HTMLElement>('#bDel')!.onclick = () => change(() => { remove(S, sel); app.sel = null; });
    return;
  }
  const c = circuitById(S, sel.id)!;
  on('vName', (e) => { c.name = val(e).trim(); });
  on('vKc', (e) => { const v = numIn(val(e)); c.kc = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null; });
  el.querySelectorAll<HTMLElement>('[data-dev]').forEach((p) => p.onclick = () => { app.sel = { kind: 'device', id: p.dataset.dev! }; commit(); });
  el.querySelector<HTMLElement>('#vDel')!.onclick = () => change(() => { remove(S, sel); app.sel = null; });
}
function toastRefused(): void { openModal(`<h2>Видът не е сменен</h2><p>Под Апарата има Апарати или Вериги, които новият вид не може да държи: Апарати стоят под главен прекъсвач или ДТЗ, а Вериги — на автомат или RCBO.</p><div class="row"><button id="mOk" class="primary">Добре</button></div>`); $('mOk').onclick = closeModal; }

/**
 * The захранване of a Табло in its properties (§5, §6 т. 2): the захранваща Верига of a подтабло, with
 * the I_B of the подтабло, or the захранващ кабел of a Входно Табло, its length and сечение.
 */
export function panelPropsHtml(d: Extract<Device, { type: 'panel' }>): string {
  // not a Верига of this Табло or of one it feeds, down the line: that would close a cycle (Л4); the current one stays
  const S = app.S;
  const options = S.circuits.filter((c) => c.id === d.feed || !isFedFrom(S, circuitPanelId(S, c), d.id)).map((c) => `<option value="${esc(c.id)}" ${c.id === d.feed ? 'selected' : ''}>Верига ${esc(circuitLabel(S, c))} (Табло ${esc(devById(S, circuitPanelId(S, c))?.name ?? '?')})</option>`);
  const feed = feedOf(S, d.id);
  const ib = panelIB(S, d.id);
  const supply = feed ? calcRow('panelib:' + d.id, 'I_B', ib, 'A')
    : `<label for="pSupLen">Захранващ кабел</label><div><input type="number" id="pSupLen" min="0" step="0.5" value="${d.supplyLength ?? ''}" placeholder="дължина"> м</div>
      <label for="pSupSec">Сечение</label><div><select id="pSupSec"><option value="" ${d.supplySection === undefined ? 'selected' : ''}>не е въведено</option>${SECTIONS.map((v) => `<option value="${v}" ${v === d.supplySection ? 'selected' : ''}>${mm2(v)}</option>`).join('')}</select> <span class="small muted">поне ${mm2(SUPPLY_MIN_MM2)}</span></div>`;
  return `<label for="pFeed">Захранване</label><select id="pFeed"><option value="" ${feed ? '' : 'selected'}>Входно Табло</option>${options.join('')}</select>
    ${supply}
    ${enclosureHtml(d)}`;
}

/**
 * The Корпус of a Табло in its properties (§6 т. 7): automatic, the smallest that is enough, until one is
 * chosen; how many side by side, DIN редове × DIN модули на ред (changing one fixes the Корпус), the places taken, the smallest Корпуси that are enough when the Апарати do not fit (Л8), and
 * „Подреди отново автоматично“ once an Апарат has been dragged in the Изглед отпред.
 */
function enclosureHtml(d: Panel): string {
  const S = app.S, L = frontLayout(S, d.id), e = L.enclosure;
  const n = (id: string, v: number, label: string) => `<input type="number" id="${id}" min="1" step="1" value="${v}" aria-label="${label}" style="width:4em">`;
  const over = overflows(L);
  return `<label>Корпус</label><div>${esc(enclosureText(e))} ${L.auto ? '<span class="small muted">(автоматично)</span>' : '<button type="button" class="small" id="pEncAuto" title="Най-малкият обичаен Корпус, в който се събират Апаратите и остава резервата на Л9">Автоматично</button>'}</div>
    <label for="pEncCount">Размер</label><div>${n('pEncCount', e.count, 'Брой Корпуси един до друг')} × ${n('pEncRows', e.rows, 'DIN редове')} реда × ${n('pEncMods', e.modules, 'DIN модула на ред')} модула</div>
    <label>Места</label><div>${L.used} от ${placesIn(e)} DIN модула${over ? ' <span class="pill err">не се побират</span>' : ''}</div>
    ${over ? `<label>Стига</label><div>${enclosureOffersHtml(d.id)}</div>` : ''}
    <div class="full row"><button id="pFront">Изглед отпред</button><button id="pAuto" ${L.manual ? '' : 'disabled'} title="Връща всички Апарати на местата им по дървото">Подреди отново автоматично</button></div>`;
}

/** The buttons with the smallest Корпуси that are enough for the Апарати of the Табло (Л8). */
export function enclosureOffersHtml(panelId: string): string {
  const offers = enclosureOffers(app.S, panelId);
  return offers.length ? offers.map((e) => `<button type="button" class="small" data-enc="${esc(panelId)}" data-count="${e.count}" data-rows="${e.rows}" data-modules="${e.modules}" title="${placesIn(e)} DIN модула">${esc(enclosureText(e))}</button>`).join(' ') : '<span class="muted small">няма от обичайните размери</span>';
}
/** Binds the buttons of `enclosureOffersHtml` in `el`: one gives its Табло that Корпус, in one step of undo. */
export function bindEnclosureOffers(el: HTMLElement): void {
  el.querySelectorAll<HTMLElement>('[data-enc]').forEach((b) => b.onclick = (ev) => {
    ev.stopPropagation();
    const d = app.S.devices.find((x) => x.id === b.dataset.enc), { count, rows, modules } = b.dataset;
    if (d?.type === 'panel') change(() => { d.enclosure = { count: Number(count), rows: Number(rows), modules: Number(modules) }; });
  });
}
export function bindPanelProps(el: HTMLElement, d: Extract<Device, { type: 'panel' }>): void {
  const val = (e: Event) => (e.target as HTMLInputElement).value;
  const on = (id: string, fn: (e: Event) => unknown) => { const x = el.querySelector<HTMLElement>('#' + id); if (x) x.onchange = (e) => change(() => fn(e)); };
  on('pFeed', (e) => setFeed(app.S, d.id, val(e) || null));
  on('pSupLen', (e) => { const v = numIn(val(e)); if (Number.isFinite(v) && v >= 0) d.supplyLength = v; else delete d.supplyLength; });
  on('pSupSec', (e) => { const v = parseFloat(val(e)); if ((SECTIONS as readonly number[]).includes(v)) d.supplySection = v; else delete d.supplySection; });
  const encField = (id: string, key: keyof Enclosure) => on(id, (e) => { const v = Math.round(numIn(val(e))); if (v >= 1) d.enclosure = { ...enclosureOf(app.S, d), [key]: v }; });
  encField('pEncCount', 'count'); encField('pEncRows', 'rows'); encField('pEncMods', 'modules');
  bindEnclosureOffers(el);
  const encAuto = el.querySelector<HTMLElement>('#pEncAuto');
  if (encAuto) encAuto.onclick = () => change(() => { delete d.enclosure; });
  const auto = el.querySelector<HTMLElement>('#pAuto');
  if (auto) auto.onclick = () => change(() => autoArrange(app.S, d.id));
  const front = el.querySelector<HTMLElement>('#pFront');
  if (front) front.onclick = () => setView('front');
}

/** The Верига of a device in its properties: computed from its Cables, with its Обяснение (§6 т. 3). */
export function deviceCircuitRow(d: Device): string {
  const v = deviceCircuits(app.S, d);
  return textRow('devcirc:' + d.id, 'Верига', v.value.length ? v.value.map((c) => circuitLabel(app.S, c)).join(', ') : 'без Верига', v.derivation);
}

/** The Верига of a Cable in its properties: the one thing that changes the Верига of its devices. */
export function cableCircuitSelect(circuitId: string | null): string {
  const S = app.S;
  return `<label for="pCirc">Верига</label><select id="pCirc"><option value="" ${circuitId === null ? 'selected' : ''}>без Верига</option>${S.circuits.map((c: Circuit) => `<option value="${esc(c.id)}" ${c.id === circuitId ? 'selected' : ''}>${esc(circuitLabel(S, c))}</option>`).join('')}</select>`;
}

/**
 * Asks which Верига a new Cable takes when it starts from a кутия or a Табло with several
 * (§6 т. 3). The Cable is already there without a Верига; the answer puts it on one.
 */
export function askCableCircuit(cableId: string, options: string[]): void {
  const S = app.S;
  openModal(`<h2>На коя Верига е Кабелът?</h2><p class="small muted">Кабелът тръгва от устройство с няколко Вериги. Изберете Веригата му; може да я смените и после в свойствата на Кабела.</p>
    <div class="col">${options.map((id) => { const c = circuitById(S, id); return c ? `<button data-circ="${esc(id)}"><span class="swatch" style="background:${circuitColour(S, c)}"></span>${esc(circuitLabel(S, c))}</button>` : ''; }).join('')}
    <button data-circ="">Без Верига</button></div>`);
  $('modalBox').querySelectorAll<HTMLElement>('[data-circ]').forEach((b) => b.onclick = () => {
    const cab = S.cables.find((c) => c.id === cableId);
    // part of the same step of undo as drawing the Cable
    if (cab) cab.circuitId = b.dataset.circ || null;
    closeModal(); commit();
  });
}
