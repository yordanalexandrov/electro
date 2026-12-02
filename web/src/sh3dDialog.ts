// „От Sweet Home 3D“ in the list of Projects (spec #27, §14 т. 1–5, 8): the
// user picks a .sh3d, sees what it brings, and „Приложи“ makes a new Project
// from it; „Откажи“ leaves nothing behind. In an open Project, „Повторен внос“
// replaces its layout (§14 т. 6–9), and „Откачи от Sweet Home 3D“ ends the link.
import type { Project } from '@electro/shared';
import { api, ApiError, errText, type ProjectWithData } from './api.ts';
import { commit, editable, pushHistory } from './model.ts';
import { reimportSh3d, type Reimport } from './reimport.ts';
import { changesHtml, oldFileNoteHtml, originWarningHtml, reportRowHtml } from './report.ts';
import { importSh3d, Sh3dError, type Sh3dImport } from './sh3d.ts';
import { app } from './state.ts';
import { closeModal, openModal, toast } from './ui.ts';
import { $, esc } from './util.ts';

/** Asks for a .sh3d, shows the preview and hands over the Project on „Приложи“; `use` may throw to have it shown. */
export function askSh3d(use: (p: Project) => Promise<void>): void {
  openModal(`<h2>Нов проект от Sweet Home 3D</h2>
    <p class="muted small">Изберете файл <code>.sh3d</code>. Внасят се стените, вратите, прозорците, Стаите и мебелите.</p>
    <input type="file" id="mFile" accept=".sh3d">
    <div id="mPreview"></div>
    <div id="mErr" class="errs small" role="alert" hidden></div>
    <div class="row"><button id="mOk" class="primary" disabled>Приложи</button><button id="mNo">Откажи</button></div>`);
  let bytes: Uint8Array | null = null, file = '', shown: Sh3dImport | null = null;
  const show = (level?: string | null) => {
    $('mErr').hidden = true;
    try { shown = importSh3d(bytes!, { file, level }); } catch (err) {
      shown = null;
      $('mPreview').innerHTML = '';
      fail(err instanceof Sh3dError ? err.message : 'Файлът не се чете.');
    }
    $<HTMLButtonElement>('mOk').disabled = !shown;
    if (!shown) return;
    $('mPreview').innerHTML = previewHtml(shown);
    const sel = document.getElementById('mLevel') as HTMLSelectElement | null;
    if (sel) sel.onchange = () => show(sel.value);
  };
  const fail = (msg: string) => { $('mErr').innerHTML = `<p>${esc(msg)}</p>`; $('mErr').hidden = false; };
  $('mFile').onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    file = f.name; bytes = new Uint8Array(await f.arrayBuffer());
    show();
  };
  $('mOk').onclick = async () => {
    if (!shown) return;
    const btn = $<HTMLButtonElement>('mOk'); btn.disabled = true;
    try { await use(shown.project); closeModal(); } catch (err) { fail(err instanceof Error ? err.message : String(err)); btn.disabled = false; }
  };
  $('mNo').onclick = closeModal;
}

/** The counts before „Приложи“ (§14 т. 8), the level when the file has several, and the doors no wall took. */
function previewHtml(r: Sh3dImport): string {
  const c = r.counts, rows = r.project.report!.rows;
  const level = r.levels.length > 1
    ? `<label for="mLevel">Ниво</label><select id="mLevel">${r.levels.map((l) => `<option value="${esc(l.id)}"${l.id === r.level ? ' selected' : ''}>${esc(l.name || l.id)}</option>`).join('')}</select>`
    : '';
  const row = (label: string, n: number, note = '') => `<label>${label}</label><div><span class="num">${n}</span>${note ? ` <span class="muted small">${note}</span>` : ''}</div>`;
  return `<h3 class="sec">Какво ще се внесе</h3><div class="props">${level}
    ${row('Стени', c.walls, c.arcWalls ? `от тях ${c.arcWalls === 1 ? '1 извита стена, внесена' : `${c.arcWalls} извити стени, внесени`} като прави` : '')}
    ${row('Врати', c.doors)}${row('Прозорци', c.windows)}${row('Стаи', c.rooms)}${row('Мебели', c.furniture)}
    <label>Таван</label><div class="num">${Math.round(r.project.layout.H * 100)} см</div></div>
    ${c.unattached ? `<p class="small"><b>${c.unattached} ${c.unattached === 1 ? 'врата или прозорец не се закачи' : 'врати и прозорци не се закачиха'} към стена.</b></p>` : ''}
    ${rows.length ? `<p class="small">Редове в Доклада от вноса (предложенията се приемат или отказват там):</p><ul class="small">${rows.map((row) => reportRowHtml(row)).join('')}</ul>` : ''}`;
}

// --- Повторен внос (§14 т. 6–9): the same Project gets the new layout

/** What the Повторен внос needs of the open Project: to write what is unsaved, and to load a restored Версия. */
export interface Sh3dHooks { savedNow: () => Promise<boolean>; load: (p: ProjectWithData) => void }
let hooks: Sh3dHooks;
export function initSh3d(h: Sh3dHooks): void { hooks = h; }

/**
 * „Повторен внос“ of a Свързан Проект, or the first import into a Project drawn by hand (§14 т. 6, 8–9): the preview
 * with the counts, then „Приложи“ keeps the state as an Автоматична Версия and replaces the layout of this Project.
 */
export function askReimport(): void {
  if (!editable()) return;
  const linked = app.S.sh3d;
  openModal(`<h2>${linked ? 'Повторен внос от Sweet Home 3D' : 'Внос от Sweet Home 3D'}</h2>
    <p class="muted small">${linked
      ? `Проектът е внесен от <b>${esc(linked.file)}</b>. Изберете файла отново, след като сте го променили в Sweet Home 3D.`
      : 'Стените на Проекта се заменят с тези от файла и се съпоставят по геометрия. Ръчните промени по стените се губят.'}
      Стените, вратите, прозорците, Стаите и мебелите се заменят. Елементите, Кабелите и Конструкцията остават и се закачат към новите стени.</p>
    <input type="file" id="mFile" accept=".sh3d">
    <div id="mPreview"></div>
    <div id="mErr" class="errs small" role="alert" hidden></div>
    <div class="row"><button id="mOk" class="primary" disabled>Приложи</button><button id="mNo">Откажи</button></div>`);
  let bytes: Uint8Array | null = null, file = '', shown: Reimport | null = null;
  const fail = (msg: string) => { $('mErr').innerHTML = `<p>${esc(msg)}</p>`; $('mErr').hidden = false; };
  const show = (level?: string | null) => {
    $('mErr').hidden = true;
    try { shown = reimportSh3d(app.S, bytes!, { file, level }); } catch (err) {
      shown = null;
      $('mPreview').innerHTML = '';
      fail(err instanceof Sh3dError ? err.message : 'Файлът не се чете.');
    }
    // the level of the first import is not in the file: the app asks, and „Приложи“ waits for the answer (§14 т. 9)
    const ask = !!shown?.levelMissing && level === undefined;
    $<HTMLButtonElement>('mOk').disabled = !shown || ask;
    if (!shown) return;
    $('mPreview').innerHTML = reimportPreviewHtml(shown, linked?.file ?? '', ask);
    const sel = document.getElementById('mLevel') as HTMLSelectElement | null;
    if (sel) sel.onchange = () => show(sel.value);
  };
  $('mFile').onchange = async (e) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
    file = f.name; bytes = new Uint8Array(await f.arrayBuffer());
    show();
  };
  $('mOk').onclick = async () => {
    if (!shown || !editable()) return;
    const btn = $<HTMLButtonElement>('mOk'); btn.disabled = true;
    const level = shown.level;
    try {
      // the state before the import is kept as an Автоматична Версия: „Отмени вноса“ goes back to it (§14 т. 9)
      if (!(await hooks.savedNow())) { btn.disabled = false; return; }
      const version = await api.printVersion(app.projectId!, 'import');
      // read again on the state as it is now: what was unsaved has just gone up with it
      const r = reimportSh3d(app.S, bytes!, { file, level });
      r.project.report!.undo = version.id;
      pushHistory();
      app.S = r.project; app.sel = null; app.draft = null;
      commit(); closeModal();
      toast(r.counts.changes.detached ? `Вносът е приложен. Откачени обекти: ${r.counts.changes.detached}, вижте Доклада от вноса.` : 'Вносът е приложен. Докладът от вноса е в свойствата на Проекта.');
    } catch (err) { fail(err instanceof Sh3dError ? err.message : errText(err)); btn.disabled = false; }
  };
  $('mNo').onclick = closeModal;
}

/** The preview of a Повторен внос (§14 т. 8–9): the warnings, the level, what the file brings and what it changes. */
function reimportPreviewHtml(r: Reimport, was: string, ask: boolean): string {
  const c = r.counts;
  const warn = [
    r.otherFile ? `Файлът се казва „${esc(r.project.sh3d!.file)}“, а Проектът е внесен от „${esc(was)}“. Проверете, че е същото жилище.` : '',
    r.levelMissing ? 'Нивото, от което е внесен Проектът, го няма във файла. Изберете ниво.' : '',
  ].filter(Boolean).map((t) => `<p class="small" role="alert"><b>${t}</b></p>`).join('');
  const level = r.levels.length > 1 || r.levelMissing
    ? `<label for="mLevel">Ниво</label><select id="mLevel">${ask ? '<option value="" selected disabled>изберете…</option>' : ''}${r.levels.map((l) => `<option value="${esc(l.id)}"${!ask && l.id === r.level ? ' selected' : ''}>${esc(l.name || l.id)}</option>`).join('')}</select>`
    : '';
  const rows = r.project.report!.rows;
  return `${warn}${originWarningHtml(c.changes)}${oldFileNoteHtml(c.changes)}<h3 class="sec">Какво се променя</h3><div class="props">${level}
    <label>Стени във файла</label><div class="num">${c.walls}</div>${changesHtml(c.changes)}
    <label>Таван</label><div class="num">${Math.round(r.project.layout.H * 100)} см</div></div>
    ${rows.length ? `<p class="small">Редове в Доклада от вноса:</p><ul class="small">${rows.map((row) => reportRowHtml(row, app.S)).join('')}</ul>` : ''}
    <p class="small muted">При „Приложи“ сегашното състояние се пази като Автоматична Версия, а „Отмени вноса“ в Доклада я връща.</p>`;
}

/** „Отмени вноса“ (§14 т. 9): the Автоматична Версия made before the import becomes the state of the Project. */
export async function undoImport(versionId: string): Promise<void> {
  if (!editable() || !confirm('Да се върне ли Проектът както беше преди вноса? Сегашното състояние остава във „Версии“.')) return;
  try {
    if (!(await hooks.savedNow())) return;
    hooks.load(await api.restoreVersion(app.projectId!, versionId));
    toast('Вносът е отменен. Състоянието след него остава във „Версии“.');
  } catch (err) { toast(err instanceof ApiError && err.status === 404 ? 'Версията отпреди вноса вече я няма.' : errText(err)); }
}

/** „Откачи от Sweet Home 3D“ (§14 т. 6, ADR 0002): one way; the layout can be edited here from then on. */
export function detachSh3d(): void {
  if (!editable() || !app.S.sh3d) return;
  if (!confirm('Да се откачи ли Проектът от Sweet Home 3D? Стените ще се редактират тук, а връзката с файла се губи и не може да се върне.')) return;
  pushHistory();
  delete app.S.sh3d;
  commit(); toast('Проектът е откачен от Sweet Home 3D: стените се редактират тук.');
}
