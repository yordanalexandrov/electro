// The offer in the list of Projects to upload the POC's Project (spec #27,
// §4.5 т. 1). What it reads and writes in localStorage is in `poc.ts`.
import type { ProjectError } from '@electro/shared';
import { api, ApiError } from './api.ts';
import { LS_KEY } from './constants.ts';
import { pocProject, uploadPoc } from './poc.ts';
import { closeModal, openModal, toast } from './ui.ts';
import { $, esc } from './util.ts';

/** Shows the offer when this browser has the POC's Project; `open` opens the new Project after the upload. */
export function showPocOffer(open: (id: string) => void): void {
  const el = $('pPoc');
  const poc = safeStorage() && pocProject(localStorage);
  el.hidden = !poc;
  if (!poc) return;
  el.innerHTML = `<p>В този браузър има Проект от POC-а: <b>${esc(poc.name)}</b>. Качете го на сървъра като нов Проект.</p>
    <div class="row"><button id="pPocUp" class="primary">Качи</button><button id="pPocLater">Не сега</button></div>`;
  $('pPocLater').onclick = () => { el.hidden = true; };
  const up = $<HTMLButtonElement>('pPocUp');
  up.onclick = async () => {
    up.disabled = true;
    try {
      const m = await uploadPoc(localStorage, api.create);
      el.hidden = true;
      toast(`Проектът „${m.name}“ е качен`);
      open(m.id);
    } catch (err) {
      up.disabled = false;
      if (err instanceof ApiError && err.body.errors) showRefused(err.body.errors);
      else toast(err instanceof ApiError ? err.message : 'Няма връзка със сървъра.');
    }
  };
}

/** localStorage can throw on access when site data is blocked. */
function safeStorage(): boolean {
  try { return !!localStorage; } catch { return false; }
}

/**
 * The server refused the document. It stays in the browser, and the fallback
 * is the JSON import (§4.5 т. 1): the user saves it, fixes it, and opens it with „От JSON“.
 */
function showRefused(errors: ProjectError[]): void {
  const MAX = 50, more = errors.length - MAX;
  const j = localStorage.getItem(LS_KEY) ?? '';
  openModal(`<h2>Проектът от POC-а не е качен</h2>
    <div class="errs small" role="alert"><p>${errors.length} ${errors.length === 1 ? 'несъответствие' : 'несъответствия'} със схемата</p><ul>${errors.slice(0, MAX).map((e) => `<li>${e.path ? `<code>${esc(e.path)}</code> ` : ''}${esc(e.message)}</li>`).join('')}${more > 0 ? `<li>… и още ${more}</li>` : ''}</ul></div>
    <p class="muted small">Проектът остава в браузъра. Свалете го като JSON, поправете го и го отворете с „От JSON“.</p>
    <div class="row"><a id="mDl" download="poc.json"><button class="primary">Свали .json</button></a><button id="mNo">Затвори</button></div>`);
  $<HTMLAnchorElement>('mDl').href = 'data:application/json;charset=utf-8,' + encodeURIComponent(j);
  $('mNo').onclick = closeModal;
}
