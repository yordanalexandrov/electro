// The tab „Групи“ of the side panel (spec #27, §7 т. 4): the Осветителни групи with their
// Вид на управлението and its ⓘ, and „Без управление“; the properties of a група; and the
// fields „Група“ of a lamp and of the Клавиши of a ключ, which link them without the Plan.
import type { Frame } from '@electro/shared';
import { explainAttrs, explanationHtml, infoButton, explainedRow } from './explanation.ts';
import { addGroup, allKeys, controlOf, groupById, groupColour, groupKeys, groupLabel, groupMembers, pruneGroups, removeGroup, renameGroup, setKeyGroup, setMemberGroup, type Member } from '@electro/shared/lighting.ts';
import { isLamp } from '@electro/shared/appliances.ts';
import { groupExplained } from '@electro/shared/explained.ts';
import { commit, editable, pushHistory } from './model.ts';
import { app } from './state.ts';
import { $, esc, swatch } from './util.ts';

/** A change to the групи: one step of undo, the групи left with nothing dropped, then everything is drawn again. */
function change(fn: () => unknown): void { if (!editable()) return; pushHistory(); fn(); pruneGroups(app.S); commit(); }

export function renderGroups(): void {
  const S = app.S, el = $('tab-groups');
  const rows = S.groups.map((g) => {
    const c = controlOf(S, g), key = 'control:' + g.id, sel = app.sel?.kind === 'group' && app.sel.id === g.id;
    const n = groupMembers(S, g.id).length;
    return `<div class="trow${sel ? ' sel' : ''}" data-group="${esc(g.id)}"><span class="tlabel">${swatch(groupColour(g))}${esc(groupLabel(g))}</span>
      <span class="small muted">${n} ${n === 1 ? 'член' : 'члена'}</span></div>
      <div class="trow small" style="padding-left:22px"><span class="tlabel${c.value.kind === 'none' ? ' warn' : ''}">${esc(c.value.label)}</span>${infoButton(key, c.derivation.what)}</div>
      <div class="explain" ${explainAttrs(key)}>${explanationHtml(c.derivation)}</div>`;
  }).join('');
  const loose = S.devices.filter((d) => isLamp(S, d) && d.group === null);
  const keyless = S.groups.filter((g) => !groupKeys(S, g.id).length);
  el.innerHTML = `<h3>Осветителни групи</h3>
    <div class="tree">${rows || '<p class="small muted">Няма групи. В режим „Осветление“ кликнете Клавиш и после лампите, които той пали.</p>'}</div>
    <h3 class="sec">Без управление</h3>
    ${loose.length || keyless.length ? `<div>${loose.map((d) => `<button class="pill warn" data-dev="${esc(d.id)}">${esc(d.name)}</button>`).join(' ')}
      ${keyless.map((g) => `<button class="pill warn" data-sel-group="${esc(g.id)}">${swatch(groupColour(g))}${esc(groupLabel(g))}</button>`).join(' ')}</div>` : '<p class="small muted">Всяка лампа е в група с Клавиш.</p>'}
    <p class="small muted">Лампа без група и група без Клавиш дават Предупреждение Л5.</p>`;
  const select = (id: string) => { app.sel = { kind: 'group', id }; commit(); };
  el.querySelectorAll<HTMLElement>('[data-group]').forEach((r) => r.onclick = () => select(r.dataset.group!));
  el.querySelectorAll<HTMLElement>('[data-sel-group]').forEach((b) => b.onclick = () => select(b.dataset.selGroup!));
  el.querySelectorAll<HTMLElement>('[data-dev]').forEach((b) => b.onclick = () => { app.sel = { kind: 'device', id: b.dataset.dev! }; commit(); });
}

/** The properties of a група, in the tab „Свойства“: its name, its Вид на управлението, its Клавиши and members (lamps and Изводи). */
export function groupPropsHtml(id: string): string {
  const S = app.S, g = groupById(S, id)!;
  const keys = groupKeys(S, id), members = groupMembers(S, id);
  return `<h3>${swatch(groupColour(g))}Осветителна група</h3><div class="props">
    <label for="gName">Име</label><input type="text" id="gName" value="${esc(g.name)}">
    ${explainedRow('control:' + g.id, groupExplained(S, g))}
    <label>Клавиши</label><div>${keys.length ? keys.map((k) => `<button class="pill" data-dev="${esc(k.frame.id)}">${esc(k.frame.name)} · ${k.number}</button>`).join(' ') : '<span class="pill warn">няма</span>'}</div>
    <label>Членове</label><div>${members.length ? members.map((d) => `<button class="pill" data-dev="${esc(d.id)}">${esc(d.name)}</button>`).join(' ') : '<span class="muted">няма</span>'}</div>
    <div class="full row"><button id="gDel" class="danger">Изтрий групата</button></div></div>
    <p class="small muted">Лампите, Изводите и Клавишите се свързват в режим „Осветление“: клик на Клавиш, после на лампите и Изводите. Изтрита група оставя членовете и Клавишите си без група.</p>`;
}
export function bindGroupProps(el: HTMLElement, id: string): void {
  const S = app.S;
  el.querySelector<HTMLInputElement>('#gName')!.onchange = (e) => change(() => renameGroup(S, id, (e.target as HTMLInputElement).value));
  el.querySelectorAll<HTMLElement>('[data-dev]').forEach((p) => p.onclick = () => { app.sel = { kind: 'device', id: p.dataset.dev! }; commit(); });
  el.querySelector<HTMLElement>('#gDel')!.onclick = () => change(() => { removeGroup(S, id); app.sel = null; });
}

/** The value of the choice „Нова група“ in a field „Група“: not an id, which never starts with „+“ here. */
const NEW_GROUP = '+new';
/** The options of a field „Група“: none, every група, and a new one. */
function groupOptions(current: string | null): string {
  return `<option value="" ${current === null ? 'selected' : ''}>без група</option>${app.S.groups.map((g) => `<option value="${esc(g.id)}" ${g.id === current ? 'selected' : ''}>${esc(groupLabel(g))}</option>`).join('')}<option value="${NEW_GROUP}">Нова група</option>`;
}
/** The група a field „Група“ was set to: none, the one chosen, or a new one made now. */
const chosenGroup = (value: string): string | null => (value === NEW_GROUP ? addGroup(app.S).id : value || null);

/** The field „Група“ of a member: a lamp or a Извод за кабел. */
export function lampGroupRow(d: Member): string {
  return `<label for="pGroup">Група</label><select id="pGroup">${groupOptions(d.group)}</select>`;
}
export function bindLampGroup(el: HTMLElement, d: Member): void {
  el.querySelector<HTMLSelectElement>('#pGroup')!.onchange = (e) => change(() => setMemberGroup(app.S, d.id, chosenGroup((e.target as HTMLSelectElement).value)));
}

/** A field „Група“ for each Клавиш of the ключове of a Рамка. */
export function keyGroupRows(f: Frame): string {
  return allKeys(app.S).filter((k) => k.frame.id === f.id).map((k) =>
    `<label for="pKey${k.number}">Клавиш ${k.number}</label><select id="pKey${k.number}" data-key-group="${k.ref.module}:${k.ref.key}">${groupOptions(k.key.group)}</select>`).join('');
}
export function bindKeyGroups(el: HTMLElement, f: Frame): void {
  el.querySelectorAll<HTMLSelectElement>('[data-key-group]').forEach((s) => s.onchange = () => change(() => {
    const [module, key] = s.dataset.keyGroup!.split(':').map(Number) as [number, number];
    setKeyGroup(app.S, { frameId: f.id, module, key }, chosenGroup(s.value));
  }));
}
