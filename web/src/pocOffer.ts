// The offer in the list of Projects to upload the POC's Project (spec #27,
// §4.5 т. 1). What it reads and writes in localStorage is in `poc.ts`.
import type { ProjectError } from '@electro/shared';
import { api, ApiError, errText } from './api.ts';
import { pocProject, uploadPoc, type PocProject } from './poc.ts';
import { closeModal, openModal, schemaErrorsHtml, toast } from './ui.ts';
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
      const created = await uploadPoc(localStorage, api.create);
      el.hidden = true;
      toast(`Проектът „${created.name}“ е качен`);
      open(created.id);
    } catch (err) {
      up.disabled = false;
      if (err instanceof ApiError && err.body.errors) showRefused(poc, err.body.errors);
      else toast(errText(err));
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
function showRefused(poc: PocProject, errors: ProjectError[]): void {
  openModal(`<h2>Проектът от POC-а не е качен</h2>
    <div class="errs small" role="alert">${schemaErrorsHtml(poc.name, errors)}</div>
    <p class="muted small">Проектът остава в браузъра. Свалете го като JSON, поправете го и го отворете с „От JSON“.</p>
    <div class="row"><button id="mDl" class="primary">Свали .json</button><button id="mNo">Затвори</button></div>`);
  $('mDl').onclick = () => {
    const url = URL.createObjectURL(new Blob([poc.json], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${poc.name}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  $('mNo').onclick = closeModal;
}
