// Нерешени стойности in the side panel (spec #27, §11 т. 4): a field that may be unresolved has „⟳“
// by it to leave it so; unresolved, it is yellow, its possibilities are buttons (`B10 | B16`) with the
// note under them, and a click on one resolves the value.
import { commit, editable, pushHistory } from './model.ts';
import { app } from './state.ts';
import { closeModal, openModal, toast } from './ui.ts';
import { $, esc } from './util.ts';
import {
  optionText, ownerLabel, parseOptions, resolveValue, setUnresolved, UNRESOLVED_FIELDS, unresolvedOf,
  type UnresolvedField, type UnresolvedOwner, type UnresolvedRef,
} from '@electro/shared/unresolved.ts';

/** A field as a data attribute: `owner|field|id` (the id last, as it may have „|“ in it). */
const refKey = (r: UnresolvedRef) => `${r.owner}|${r.field}|${r.id}`;
function parseRef(s: string): UnresolvedRef {
  const [owner, field, ...id] = s.split('|');
  return { owner: owner as UnresolvedOwner, field: field as UnresolvedField, id: id.join('|') };
}

/**
 * The control of a field that may be a Нерешена стойност (§11 т. 4): `control`, the usual one, with „⟳“ to
 * leave it unresolved; or, while it is unresolved, a yellow box with a button for each possibility, the
 * note under them and „Промени…“. `bindUnresolved` wires them.
 */
export function unresolvedControl(ref: UnresolvedRef, control: string): string {
  const S = app.S, u = unresolvedOf(S, ref.owner, ref.id, ref.field), key = esc(refKey(ref)), label = UNRESOLVED_FIELDS[ref.field].label;
  if (!u) return `<div class="row ures">${control}<button type="button" class="ures-edit" data-ures-edit="${key}" title="Остави ${esc(label)} нерешено…" aria-label="Остави ${esc(label)} нерешено">⟳</button></div>`;
  const opts = u.options.map((v, i) => {
    const text = optionText(S, ref, v);
    return `<button type="button" data-ures-pick="${key}" data-i="${i}" title="Реши: ${esc(text)}">${esc(text)}</button>`;
  }).join('');
  return `<div class="unres" role="group" aria-label="Нерешено ${esc(label)}">
    ${opts ? `<div class="seg">${opts}</div>` : `<span class="small">няма възможности: не може да се провери</span>`}
    ${u.note ? `<div class="small">${esc(u.note)}</div>` : ''}
    <button type="button" class="small" data-ures-edit="${key}">Промени…</button></div>`;
}

/** Wires the controls of `unresolvedControl` in `el`. */
export function bindUnresolved(el: HTMLElement): void {
  el.querySelectorAll<HTMLButtonElement>('[data-ures-pick]').forEach((b) => b.onclick = () => {
    const ref = parseRef(b.dataset.uresPick!), v = unresolvedOf(app.S, ref.owner, ref.id, ref.field)?.options[Number(b.dataset.i)];
    if (v === undefined || !editable()) return;
    pushHistory(); resolveValue(app.S, ref, v); commit();
  });
  el.querySelectorAll<HTMLButtonElement>('[data-ures-edit]').forEach((b) => b.onclick = () => editUnresolved(parseRef(b.dataset.uresEdit!)));
}

/** The dialog that leaves the field unresolved, changes its possibilities and note, or makes it no longer unresolved. */
function editUnresolved(ref: UnresolvedRef): void {
  const S = app.S, u = unresolvedOf(S, ref.owner, ref.id, ref.field), label = UNRESOLVED_FIELDS[ref.field].label;
  const ro = app.readOnly ? ' disabled' : '';
  openModal(`<h2>Нерешено ${esc(label)}: ${esc(ownerLabel(S, ref))}</h2>
    <p class="small muted">Нерешената стойност е оставена съзнателно за по-късно. Проверките минават през всички възможности. Без възможности Проверките, които четат полето, не се пускат, а обектът е „не може да се провери“.</p>
    <div class="props">
      <label for="uOpts">Възможности</label><input type="text" id="uOpts" placeholder="${ref.field === 'In' ? 'B10 | B16' : ref.field === 'section' ? '1,5 | 2,5' : ''}" value="${esc(u ? u.options.map((v) => optionText(S, ref, v)).join(' | ') : '')}"${ro}>
      <label for="uNote">Бележка</label><textarea id="uNote" rows="2" placeholder="например: според пералнята"${ro}>${esc(u?.note ?? '')}</textarea>
    </div>
    <div class="row"><button id="uSave" class="primary"${ro}>Запази</button>${u ? `<button id="uDrop"${ro}>Не е нерешено</button>` : ''}<button id="uNo">Откажи</button></div>`);
  $('uNo').onclick = closeModal;
  $('uSave').onclick = () => {
    const { options, bad } = parseOptions(S, ref, $<HTMLInputElement>('uOpts').value);
    if (bad.length) { toast(`Не е възможност за ${label}: ${bad.join(', ')}`); return; }
    if (!editable()) return;
    pushHistory(); setUnresolved(S, ref, { options, note: $<HTMLTextAreaElement>('uNote').value }); closeModal(); commit();
  };
  const drop = document.getElementById('uDrop');
  if (drop) drop.onclick = () => { if (!editable()) return; pushHistory(); setUnresolved(S, ref, null); closeModal(); commit(); };
}
