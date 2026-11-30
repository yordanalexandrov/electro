// The list of Projects and the open Project (spec #27, §4.3 т. 1, §4.4).
// The app opens on the list; `#p=<id>` in the address is the open Project, so
// a reload stays in it and „Назад“ goes back to the list. The open Project is
// saved to the server by `sync.ts`; localStorage is not where it lives.
import { readProject, sampleProject } from '@electro/shared';
import { api, ApiError, type NewProject } from './api.ts';
import { redoStack, setOnCommit, undoStack } from './model.ts';
import { fmtDate } from './origin.ts';
import { renderSide } from './panel.ts';
import { app } from './state.ts';
import { createSync, type SyncStatus } from './sync.ts';
import { closeModal, fitBtn, openModal, rebuild, showImportErrors, toast, updateUI } from './ui.ts';
import { $, esc } from './util.ts';

const SYNC_TEXT: Record<SyncStatus, string> = { saved: 'Записано', saving: 'Записва…', offline: 'Няма връзка', rejected: 'Не е записано' };

/** what was last sent or loaded, so a commit that changed nothing (a selection) writes nothing */
let lastJson = '';

const sync = createSync({
  read: () => app.S,
  put: (data, baseRev, keepalive) => api.put(app.projectId!, data, baseRev, keepalive),
  onStatus: showStatus,
  onRejected: (err) => toast(err instanceof ApiError ? err.message : 'Сървърът отказа записа.'),
});

function showStatus(s: SyncStatus): void {
  const el = $('syncState');
  el.textContent = SYNC_TEXT[s];
  el.dataset.state = s;
}

function noteChange(): void {
  if (!app.projectId) return;
  const json = JSON.stringify(app.S);
  if (json === lastJson) return;
  lastJson = json;
  sync.changed();
}

// --- routing

function routeId(): string | null {
  return new URLSearchParams(location.hash.slice(1)).get('p');
}

async function route(): Promise<void> {
  const id = routeId();
  if (id && id === app.projectId) { showList(false); return; }
  await sync.flush();
  if (id) await openProject(id);
  else await showProjects();
}

const go = (id: string | null) => { location.hash = id ? `p=${encodeURIComponent(id)}` : ''; };

async function openProject(id: string): Promise<void> {
  let p;
  try { p = await api.get(id); } catch (err) {
    toast(err instanceof ApiError && err.status === 404 ? 'Няма такъв Проект.' : 'Проектът не се отвори: няма връзка със сървъра.');
    go(null); return;
  }
  app.projectId = p.id;
  app.S = p.data;
  app.sel = null; app.draft = null;
  undoStack.length = 0; redoStack.length = 0;
  lastJson = JSON.stringify(app.S);
  sync.open(p.rev);
  showList(false);
  rebuild(); renderSide(); updateUI(); fitBtn(false);
  // the list is for the origin of a Вариант in the properties; it may come later
  api.list().then((l) => { app.projects = l; renderSide(); }, () => { /* the properties show the stored name */ });
}

// --- the list

function showList(on: boolean): void {
  $('projects').hidden = !on;
  $('pBack').hidden = !app.projectId;
}

async function showProjects(): Promise<void> {
  showList(true);
  const ul = $('pItems');
  try {
    app.projects = await api.list();
  } catch {
    ul.innerHTML = `<li class="perr">Няма връзка със сървъра. <button id="pRetry">Опитай пак</button></li>`;
    $('pRetry').onclick = () => void showProjects();
    return;
  }
  renderItems();
}

function renderItems(): void {
  const live = app.projects.filter((p) => !p.deletedAt);
  const ul = $('pItems');
  ul.innerHTML = live.length
    ? live.map((p) => `<li data-id="${esc(p.id)}"${p.id === app.projectId ? ' class="cur"' : ''}>
        <button class="pOpen" data-act="open"><b>${esc(p.name)}</b><span class="muted small">променен ${fmtDate(p.updatedAt)} ${fmtTime(p.updatedAt)}</span></button>
        <button data-act="rename">Преименувай</button><button data-act="duplicate" title="Нов Вариант от текущото състояние">Дублирай</button></li>`).join('')
    : `<li class="muted">Няма Проекти. Създайте първия отгоре.</li>`;
}

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });

async function onItem(e: MouseEvent): Promise<void> {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]'); if (!btn) return;
  const id = btn.closest<HTMLElement>('li')!.dataset.id!;
  const p = app.projects.find((x) => x.id === id)!;
  if (btn.dataset.act === 'open') { go(id); return; }
  if (btn.dataset.act === 'rename') {
    askName('Преименувай проекта', p.name, 'Преименувай', async (name) => {
      // the open Project is renamed in its document, so the next save does not undo it
      if (id === app.projectId && !(await savedNow())) return;
      const m = await api.rename(id, name);
      if (id === app.projectId) { app.S.name = m.name; lastJson = JSON.stringify(app.S); sync.open(m.rev); updateUI(); }
      await showProjects();
    });
    return;
  }
  if (btn.dataset.act === 'duplicate') {
    if (id === app.projectId && !(await savedNow())) return;
    await guard(async () => { const v = await api.duplicate(id); toast(`Направен е Вариант „${v.name}“`); await showProjects(); });
  }
}

/** Writes the open Project now; false (and a toast) when it could not be saved. */
async function savedNow(): Promise<boolean> {
  await sync.flush();
  if (sync.status === 'saved') return true;
  toast('Отвореният Проект още не е записан. Опитайте пак след малко.');
  return false;
}

/** Runs a request from the list; a refusal or a lost connection is shown, not thrown. */
async function guard(fn: () => Promise<void>): Promise<boolean> {
  try { await fn(); return true; } catch (err) {
    toast(err instanceof ApiError ? err.message : 'Няма връзка със сървъра.');
    return false;
  }
}

function askName(title: string, value: string, ok: string, then: (name: string) => Promise<void>): void {
  openModal(`<h2>${esc(title)}</h2><input type="text" id="mName" value="${esc(value)}" aria-label="Име на проекта"><div class="row"><button id="mOk" class="primary">${esc(ok)}</button><button id="mNo">Отказ</button></div>`);
  const input = $<HTMLInputElement>('mName'); input.focus(); input.select();
  const submit = async () => { const name = input.value.trim(); if (!name) { input.focus(); return; } if (await guard(() => then(name))) closeModal(); };
  $('mOk').onclick = () => void submit();
  input.onkeydown = (e) => { if (e.key === 'Enter') void submit(); };
  $('mNo').onclick = closeModal;
}

async function createAndOpen(p: NewProject): Promise<void> {
  const m = await api.create(p);
  go(m.id);
}

function newFromJson(): void {
  openModal(`<h2>Нов проект от JSON</h2><p class="muted small">Поставете JSON от „Запази“ или изберете файл.</p><input type="file" id="mFile" accept="application/json,.json"><textarea id="mTxt" placeholder="{ ... }"></textarea><div id="mErr" class="errs small" role="alert" hidden></div><div class="row"><button id="mOk" class="primary">Създай</button><button id="mNo">Отказ</button></div>`);
  const apply = async (txt: string) => {
    let raw: unknown; try { raw = JSON.parse(txt); } catch { showImportErrors([{ path: '', message: 'Текстът не е валиден JSON.' }]); return; }
    const r = readProject(raw); if (!r.ok) { showImportErrors(r.errors); return; }
    try { await createAndOpen({ from: 'json', data: r.project }); closeModal(); } catch (err) {
      if (err instanceof ApiError && err.body.errors) showImportErrors(err.body.errors);
      else showImportErrors([{ path: '', message: err instanceof ApiError ? err.message : 'Няма връзка със сървъра.' }]);
    }
  };
  $('mFile').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => void apply(rd.result as string); rd.readAsText(f); };
  $('mOk').onclick = () => void apply($<HTMLTextAreaElement>('mTxt').value); $('mNo').onclick = closeModal;
}

// --- start

export function initProjects(): void {
  setOnCommit(noteChange);
  $('pItems').onclick = (e) => void onItem(e);
  $('pNewEmpty').onclick = () => askName('Нов празен проект', 'Нов проект', 'Създай', (name) => createAndOpen({ from: 'empty', name }));
  $('pNewSample').onclick = () => askName('Нов примерен проект', sampleProject().name, 'Създай', (name) => createAndOpen({ from: 'sample', name }));
  $('pNewJson').onclick = newFromJson;
  $('pBack').onclick = () => go(app.projectId);
  $('btnProjects').onclick = () => go(null);
  // the open Project goes up at once when the tab is hidden or the page is left
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void sync.flush(true); });
  window.addEventListener('pagehide', () => void sync.flush(true));
  window.addEventListener('hashchange', () => void route());
  showStatus(sync.status);
  void route();
}
