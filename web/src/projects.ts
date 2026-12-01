// The list of Projects and the open Project (spec #27, §4.3 т. 1, §4.4).
// The app opens on the list; `#p=<id>` in the address is the open Project, so
// a reload stays in it and „Назад“ goes back to the list. The open Project is
// saved to the server by `sync.ts`; localStorage is not where it lives.
import { sampleProject } from '@electro/shared';
import { api, ApiError, type NewProject, type ProjectMeta, type ProjectWithData } from './api.ts';
import { initHistory } from './history.ts';
import { redoStack, setOnCommit, undoStack } from './model.ts';
import { fmtDate } from './origin.ts';
import { renderSide } from './panel.ts';
import { app } from './state.ts';
import { createSync, type SyncStatus } from './sync.ts';
import { askJson, closeModal, fitBtn, openModal, rebuild, toast, updateUI } from './ui.ts';
import { $, esc } from './util.ts';

const SYNC_TEXT: Record<SyncStatus, string> = { saved: 'Записано', saving: 'Записва…', offline: 'Няма връзка', rejected: 'Не е записано' };

/** what was last sent or loaded, so a commit that changed nothing (a selection) writes nothing */
let lastJson = '';
/** the open Project, once the server answered a write with 410: what was unsaved is in an Автоматична Версия, so it may be left */
let goneId: string | null = null;

const sync = createSync({
  read: () => app.S,
  put: (data, baseRev, keepalive) => api.put(app.projectId!, data, baseRev, keepalive),
  onStatus: showStatus,
  onRejected: (err) => { if (err instanceof ApiError && err.status === 410) { goneId = app.projectId; askRestoreDeleted(); } else toast(errText(err)); },
});

/** What to tell the user about a failed request: the server's message, or that it could not be reached. */
const errText = (err: unknown) => err instanceof ApiError ? err.message : 'Няма връзка със сървъра.';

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
  if (!id) { await showProjects(); return; }
  // the open Project stays open until what is unsaved in it is on the server
  if (app.projectId && !(await savedNow())) { go(app.projectId); return; }
  await openProject(id);
}

const go = (id: string | null) => { location.hash = id ? `p=${encodeURIComponent(id)}` : ''; };

async function openProject(id: string): Promise<void> {
  let p;
  try { p = await api.get(id); } catch (err) {
    toast(err instanceof ApiError && err.status === 404 ? 'Няма такъв Проект.' : 'Проектът не се отвори: няма връзка със сървъра.');
    go(null); return;
  }
  if (routeId() !== id) return; // the address moved on while this was loading
  load(p);
  showList(false);
  fitBtn(false);
  // the list is for the origin of a Вариант in the properties; until it comes, the stored name stands in
  app.projects = null;
  api.list().then((l) => { app.projects = l; renderSide(); }, () => { /* keeps the stored name */ });
}

/** Makes `p` the open Project at its rev: a fresh start for undo and for saving. */
function load(p: ProjectWithData): void {
  app.projectId = p.id;
  goneId = null;
  app.S = p.data;
  app.sel = null; app.draft = null;
  undoStack.length = 0; redoStack.length = 0;
  lastJson = JSON.stringify(app.S);
  sync.open(p.rev);
  rebuild(); renderSide(); updateUI();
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
  const live = (app.projects ?? []).filter((p) => !p.deletedAt);
  renderDeleted((app.projects ?? []).filter((p) => p.deletedAt));
  const ul = $('pItems');
  ul.innerHTML = live.length
    ? live.map((p) => `<li data-id="${esc(p.id)}"${p.id === app.projectId ? ' class="cur"' : ''}>
        <button class="pOpen" data-act="open"><b>${esc(p.name)}</b><span class="muted small">променен ${fmtDate(p.updatedAt)} ${fmtTime(p.updatedAt)}</span></button>
        <button data-act="rename">Преименувай</button><button data-act="duplicate" title="Нов Вариант от текущото състояние">Дублирай</button><button data-act="delete" class="danger">Изтрий</button></li>`).join('')
    : `<li class="muted">Няма Проекти. Създайте първия отгоре.</li>`;
}

/** The folded „Изтрити“ under the list (§4.4 т. 3); hidden while there are none. */
function renderDeleted(gone: ProjectMeta[]): void {
  $('pDeletedBox').hidden = !gone.length;
  $('pDeletedN').textContent = String(gone.length);
  $('pDeleted').innerHTML = gone.map((p) => `<li data-id="${esc(p.id)}">
      <span class="pName"><b>${esc(p.name)}</b><span class="muted small">изтрит ${fmtDate(p.deletedAt!)} ${fmtTime(p.deletedAt!)}</span></span>
      <button data-act="restore">Възстанови</button><button data-act="forever" class="danger">Изтрий завинаги</button></li>`).join('');
}

const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });

async function onItem(e: MouseEvent): Promise<void> {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]'); if (!btn) return;
  const id = btn.closest<HTMLElement>('li')!.dataset.id!;
  const p = app.projects?.find((x) => x.id === id); if (!p) return;
  if (btn.dataset.act === 'open') { go(id); return; }
  if (btn.dataset.act === 'rename') {
    askName('Преименувай проекта', p.name, 'Преименувай', async (name) => {
      // the open Project is renamed in its document, so the next save does not undo it
      if (id === app.projectId && !(await savedNow())) return;
      const m = await api.rename(id, name);
      if (id === app.projectId) {
        // the rename is a write of its own; what changed meanwhile goes up after it, against the new rev
        app.S.name = m.name; sync.open(m.rev); lastJson = ''; noteChange(); updateUI();
      }
      await showProjects();
    });
    return;
  }
  if (btn.dataset.act === 'duplicate') {
    if (id === app.projectId && !(await savedNow())) return;
    await guard(async () => { const v = await api.duplicate(id); toast(`Направен е Вариант „${v.name}“`); await showProjects(); });
    return;
  }
  if (btn.dataset.act === 'delete') {
    if (id === app.projectId && !(await savedNow())) return;
    await guard(async () => {
      await api.remove(id);
      if (id === app.projectId) closeProject();
      toast(`„${p.name}“ е в Изтрити`);
      await showProjects();
    });
    return;
  }
  if (btn.dataset.act === 'restore') {
    await guard(async () => { await api.restore(id); toast(`„${p.name}“ е възстановен`); await showProjects(); });
    return;
  }
  if (btn.dataset.act === 'forever') askForever(p);
}

/** „Изтрий завинаги“ asks first: the Project and all its Версии go and cannot be brought back. */
function askForever(p: ProjectMeta): void {
  openModal(`<h2>Изтрий завинаги</h2><p>„${esc(p.name)}“ ще бъде изтрит заедно с всичките си Версии. Това не може да се отмени.</p>
    <div class="row"><button id="mOk" class="danger">Изтрий завинаги</button><button id="mNo">Отказ</button></div>`);
  $('mOk').onclick = () => void guard(async () => {
    await api.remove(p.id, true);
    closeModal();
    toast(`„${p.name}“ е изтрит завинаги`);
    await showProjects();
  });
  $('mNo').onclick = closeModal;
}

/**
 * The open Project was deleted (410, §4.4 т. 4). The server kept what
 * was sent as an Автоматична Версия; bringing the Project back writes it again
 * on top, against the rev it had.
 */
function askRestoreDeleted(): void {
  const id = app.projectId!;
  openModal(`<h2>Проектът е изтрит</h2><p>„${esc(app.S.name)}“ е изтрит. Промените ви са запазени като Автоматична Версия.</p>
    <div class="row"><button id="mOk" class="primary">Възстанови го с моите промени</button><button id="mNo">Затвори</button></div>`);
  $('mOk').onclick = () => void guard(async () => {
    await api.restore(id);
    closeModal();
    if (id !== app.projectId) return;
    goneId = null;
    sync.open(sync.rev); lastJson = ''; noteChange();
    await sync.flush();
  });
  $('mNo').onclick = () => { closeModal(); if (id === app.projectId) { closeProject(); go(null); } };
}

/** Leaves the open Project without saving: it is gone from the server, or deleted. */
function closeProject(): void {
  app.projectId = null;
  sync.open(0);
}

/** Writes the open Project now; false (and a toast) when it could not be saved. */
async function savedNow(): Promise<boolean> {
  await sync.flush();
  if (sync.status === 'saved' || app.projectId === goneId) return true;
  toast('Отвореният Проект още не е записан. Опитайте пак след малко.');
  return false;
}

/** Runs a request from the list; a refusal or a lost connection is shown, not thrown. */
async function guard(fn: () => Promise<void>): Promise<boolean> {
  try { await fn(); return true; } catch (err) {
    toast(errText(err));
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
  askJson('Нов проект от JSON', 'Създай', async (data) => {
    try { await createAndOpen({ from: 'json', data }); } catch (err) {
      throw err instanceof ApiError && err.body.errors ? err.body.errors : [{ path: '', message: errText(err) }];
    }
  });
}

// --- start

export function initProjects(): void {
  setOnCommit(noteChange);
  $('pItems').onclick = (e) => void onItem(e);
  $('pDeleted').onclick = (e) => void onItem(e);
  $('pNewEmpty').onclick = () => askName('Нов празен проект', 'Нов проект', 'Създай', (name) => createAndOpen({ from: 'empty', name }));
  $('pNewSample').onclick = () => askName('Нов примерен проект', sampleProject().name, 'Създай', (name) => createAndOpen({ from: 'sample', name }));
  $('pNewJson').onclick = newFromJson;
  $('pBack').onclick = () => go(app.projectId);
  $('btnProjects').onclick = () => go(null);
  initHistory({ savedNow, load });
  // the open Project goes up at once when the tab is hidden or the page is left
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void sync.flush(true); });
  window.addEventListener('pagehide', () => void sync.flush(true));
  window.addEventListener('hashchange', () => void route());
  showStatus(sync.status);
  void route();
}
