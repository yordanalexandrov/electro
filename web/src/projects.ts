// The list of Projects and the open Project (spec #27, §4.3, §4.4, §4.1 т. 5).
// The app opens on the list; `#p=<id>` in the address is the open Project, so
// a reload stays in it and „Назад“ goes back to the list. The open Project is
// saved to the server by `sync.ts`; what is not on the server yet waits in
// localStorage (`buffer.ts`) and goes up from there after a reload.
import { sampleProject, SCHEMA_VERSION, type Project } from '@electro/shared';
import { api, ApiError, errText, type NewProject, type ProjectMeta, type Proposal, type ProposalMeta } from './api.ts';
import { dropUnsaved, loadUnsaved, saveUnsaved, toSend } from './buffer.ts';
import { deviceName } from './device.ts';
import { initHistory } from './history.ts';
import { initPackage } from './packageDialog.ts';
import { initBom } from './bomPanel.ts';
import { runChecks } from './checksPanel.ts';
import { readOnlyText, redoStack, setOnCommit, undoStack } from './model.ts';
import { fmtDate } from './origin.ts';
import { renderSide } from './panel.ts';
import { showPocOffer } from './pocOffer.ts';
import { initProposal, leave, noteProposal, proposalMark, renderProposalBar, reviewMoved } from './proposal.ts';
import { askSh3d, initSh3d } from './sh3dDialog.ts';
import { app, resetViz } from './state.ts';
import { createSync, type SyncStatus } from './sync.ts';
import { askJson, closeModal, fitAll, isViewTool, openModal, rebuild, setTool, toast, updateUI } from './ui.ts';
import { $, esc } from './util.ts';
import { initWorking, workingMark } from './working.ts';

/** How often the open Project asks the server for its rev while the tab is visible (§4.3 т. 3). */
const CHECK_MS = 30_000;

const SYNC_TEXT: Record<SyncStatus, string> = { saved: 'Записано', saving: 'Записва…', offline: 'Няма връзка', rejected: 'Не е записано' };

/** what was last sent or loaded, so a commit that changed nothing (a selection) writes nothing */
let lastJson = '';
/**
 * The open Project is read-only (`app.readOnly`) and shows what the server
 * refused with 410, not what it has: the user's changes, kept there as an
 * Автоматична Версия. „Възстанови“ writes them again on top.
 */
let mineShown = false;

/** where this client's writes come from, for the labels of Автоматични Версии */
const DEVICE = deviceName(navigator.userAgent);

/**
 * Set by „Презапиши с моето“: the write that overwrites the other device's
 * state asks the server to keep that state as an Автоматична Версия (#33).
 * It stays until a write is taken, so a retry after a lost connection asks too.
 */
let keepLabel: string | null = null;

/**
 * The write last sent and the rev it was sent against (#82). The buffer keeps
 * its writeId while it is still on that rev, so after a reload it can tell
 * whether the server took the write the page did not hear back from.
 */
let sent: { writeId: string; baseRev: number } | null = null;

const sync = createSync({
  read: () => app.S,
  put: (data, baseRev, keepalive) => {
    // a retry against the same rev is the same write: if the first one was taken and its answer lost, the server
    // takes the retry on top of it, and after a reload the buffer still names the write that was taken
    if (sent?.baseRev !== baseRev) sent = { writeId: newWriteId(), baseRev };
    // in the buffer before it goes out, so a reload while it is on its way can tell whether it was taken
    keepUnsaved(baseRev);
    return api.put(app.projectId!, data, baseRev, keepalive, { device: DEVICE, writeId: sent.writeId, ...(keepLabel ? { keep: keepLabel } : {}) });
  },
  onStatus: showStatus,
  onRejected,
  // what is still unsaved after a write is now based on the new rev; once nothing is, the buffer goes
  onSaved: (rev, clean) => { keepLabel = null; if (clean) dropUnsaved(store(), app.projectId!); else keepUnsaved(rev); },
});

/** localStorage; reading it may throw where the browser blocks it, and then a store that keeps nothing stands in. */
function store(): Storage {
  try { return localStorage; } catch { return NO_STORAGE; }
}
const NO_STORAGE: Storage = { length: 0, key: () => null, getItem: () => null, setItem: () => { throw new Error('no storage'); }, removeItem: () => {}, clear: () => {} };

/** A write the server refused: a Конфликт (409), a client from before a deploy (409 reload), an Изтрит Проект (410). */
function onRejected(err: unknown): void {
  const refused = err instanceof ApiError ? err : null;
  if (refused?.status === 409 && refused.body.error === 'conflict') showConflict(refused.body.rev as number, (refused.body.data as Project | null) ?? null);
  else if (refused?.status === 409 && refused.body.error === 'reload') showNewVersion();
  else if (refused?.status === 410) {
    // the server kept what was sent as an Автоматична Версия, so the buffer has nothing more to bring back;
    // what is shown stays, only read, so a further change makes no 410 and no Версия of its own
    dropUnsaved(store(), app.projectId!);
    mineShown = true;
    lastJson = JSON.stringify(app.S);
    setReadOnly(true);
    askRestoreDeleted();
  } else toast(errText(err));
}

/** the browser did not take the buffer once already; said once per page */
let bufferWarned = false;

/** Keeps what is unsaved in the open Project at `baseRev`; says once when the browser will not keep it. */
function keepUnsaved(baseRev: number): void {
  const writeId = sent?.baseRev === baseRev ? sent.writeId : undefined;
  if (saveUnsaved(store(), app.projectId!, app.S, baseRev, writeId) || bufferWarned) return;
  bufferWarned = true;
  toast('Браузърът не пази незаписаното: не презареждайте, докато няма връзка.');
}

/** A name for one write, unique enough that the server's last one is told from any other (#82). */
function newWriteId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; }
}

function showStatus(s: SyncStatus): void {
  const el = $('syncState');
  el.textContent = SYNC_TEXT[s];
  el.dataset.state = s;
}

function noteChange(): void {
  if (!app.projectId) return;
  const json = JSON.stringify(app.S);
  if (json === lastJson) return;
  if (app.readOnly) {
    // the tools take no change in an Изтрит Проект; one that came some other way (a field, „Отвори“) is undone, not sent
    app.S = JSON.parse(lastJson) as Project;
    toast(readOnlyText());
    return;
  }
  lastJson = json;
  // kept before it is sent, so a reload or a lost connection does not lose it
  keepUnsaved(sync.rev);
  sync.changed();
}

/** Sends the open Project now, even if it is what was last loaded. */
function sendNow(): void {
  lastJson = ''; noteChange(); void sync.flush();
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
  // what was unsaved here last time (a reload, no connection, a deploy) goes up now, migrated, against the rev it was based on
  const unsaved = loadUnsaved(store(), p.id);
  if (unsaved === 'unreadable') toast('Незаписаните промени от миналия път не се четат. Пазят се в браузъра настрана.');
  // a write from it the server took before the reload is not a Конфликт with itself (#82)
  const pending = toSend(unsaved === 'unreadable' ? null : unsaved, p);
  if (pending) {
    // into an Изтрит Проект too: it opens read-only, and the server keeps what was unsaved as an Автоматична Версия (410)
    load({ ...p, data: pending.data, rev: pending.baseRev });
    sync.changed(); void sync.flush();
    toast('Изпращат се незаписаните промени');
  } else {
    if (unsaved) dropUnsaved(store(), p.id); // the same as on the server: nothing to send
    load(p);
  }
  showList(false);
  fitAll();
  // the list is for the origin of a Вариант in the properties; until it comes, the stored name stands in
  app.projects = null;
  api.list().then((l) => { app.projects = l; renderSide(); }, () => { /* keeps the stored name */ });
}

/**
 * Makes `p` the open Project at its rev: a fresh start for undo and for
 * saving, nothing unsaved and no Конфликт waiting. Opening, a restored Версия,
 * a quiet reload and „Зареди тяхното“ all come through here. A deleted one
 * is only read, and so is its Предложена промяна `review`, shown in its place.
 */
function load(p: { id: string; data: Project; rev: number; deletedAt?: string | null; proposal?: ProposalMeta | null }, review: Proposal | null = null): void {
  if (p.id !== app.projectId) resetViz();
  app.projectId = p.id;
  mineShown = false;
  app.review = review;
  app.proposal = p.proposal ?? null;
  app.S = review?.data ?? p.data;
  app.sel = null; app.draft = null; app.lit = null;
  // a Верига or a група in „Покажи“ is of the Project it was picked in
  if (/^[cg]:/.test(app.show)) app.show = 'all';
  undoStack.length = 0; redoStack.length = 0;
  lastJson = JSON.stringify(app.S);
  sent = null;
  sync.open(p.rev);
  setConflict(null);
  keepLabel = null;
  rebuild(); setReadOnly(!!p.deletedAt || !!review); runChecks();
}

/** The bars on the stage of what is only read. */
function showBars(): void {
  $('deletedBar').hidden = !app.readOnly || !!app.review || !$('projects').hidden;
  renderProposalBar();
}

/**
 * An Изтрит Проект is shown with the bar „Проектът е изтрит“ and „Възстанови“,
 * and nothing in it is edited (§4.4 т. 3–4): the model refuses changes
 * (`editable`), and `updateUI` turns off the tools and fields that write it.
 */
function setReadOnly(on: boolean): void {
  app.readOnly = on;
  showBars();
  if (on) {
    undoStack.length = 0; redoStack.length = 0;
    // a wall or a Кабел half drawn is not in the document: it goes with the tool
    if (!isViewTool(app.tool)) setTool('select');
    app.draft = null;
  }
  renderSide(); updateUI();
}

/** „Възстанови“: the Project takes edits again; what is shown from a 410 is written on top, against the rev it had. */
async function restoreDeleted(): Promise<void> {
  const id = app.projectId!;
  await guard(async () => {
    await api.restore(id);
    if (id !== app.projectId) return;
    setReadOnly(false);
    toast('Проектът е възстановен');
    if (!mineShown) return;
    mineShown = false;
    // a write from another device meanwhile makes this a Конфликт: its 409 opens the dialog through onRejected
    sync.open(sync.rev); sendNow();
    await sync.flush();
  });
}

// --- changes from another device, Конфликт, a new version of the app (§4.3 т. 2–3, §4.1 т. 5)

/**
 * Asks the server for the rev of the open Project and loads it quietly when it
 * is ahead. With something unsaved here, `sync.check` sends it instead: the
 * server keeps it as an Автоматична Версия and its 409 opens the dialog.
 */
async function checkRemote(): Promise<void> {
  const id = app.projectId;
  // not while the list covers the Project, nor while a Конфликт waits for an answer
  if (!id || document.visibilityState !== 'visible' || !$('projects').hidden || conflict) return;
  let remote;
  try { remote = await api.rev(id); } catch { return; /* no connection: the status says so; gone for good: nothing to load */ }
  if (app.projectId !== id) return;
  if (app.review) {
    if (!remote.deletedAt) { await reviewMoved(remote); return; }
    await leave().catch(() => { /* asked again at the next poll */ });
    return;
  }
  noteProposal(remote.proposal);
  if (app.readOnly) {
    // brought back from another device: editable again with what the server has, unless what is shown is the user's from a 410
    // nor while what was unsaved here is still going up: its 410 decides what is shown
    if (remote.deletedAt || mineShown || sync.status !== 'saved') return;
    let p;
    try { p = await api.get(id); } catch { return; }
    if (app.projectId !== id || !app.readOnly || mineShown || sync.status !== 'saved') return;
    load(p);
    if (!p.deletedAt) toast('Проектът е възстановен от друго устройство');
    return;
  }
  const verdict = sync.check(remote);
  if (verdict === 'deleted') { setReadOnly(true); toast('Проектът е изтрит от друго устройство. Отворен е само за четене.'); return; }
  // a wall or a Кабел half drawn is not in the document yet; it is not pulled away under the pen
  if (verdict !== 'reload' || app.draft) return;
  let p;
  try { p = await api.get(id); } catch { return; }
  if (app.projectId !== id) return;
  // something may have changed here while it was loading
  if (sync.check(p) === 'reload') { load(p); toast('Проектът е обновен с промени от друго устройство'); }
}

/** A Конфликт waiting for an answer: the rev the server had, and its state when the answer had it. */
interface Conflict { rev: number; theirs: Project | null }
let conflict: Conflict | null = null;

function setConflict(c: Conflict | null): void {
  conflict = c;
  const el = $('syncState');
  if (!c) { delete el.dataset.conflict; el.title = ''; } else { el.dataset.conflict = ''; el.title = 'Конфликт: изберете кое състояние да остане'; }
}

/**
 * „Проектът е променен от друго устройство“. Merge няма: the user keeps one of
 * the two. Closed without a choice, it comes back from the status in the header.
 */
function showConflict(rev: number, theirs: Project | null): void {
  setConflict({ rev, theirs });
  openModal(`<h2>Проектът е променен от друго устройство</h2><p>Тук има промени, които не са записани, а на сървъра вече има по-ново състояние. Двете не се сливат: изберете кое да остане. Другото остава във „Версии“.</p><div class="row"><button id="cfTheirs">Зареди тяхното</button><button id="cfMine" class="primary">Презапиши с моето</button></div>`);
  $('cfTheirs').onclick = () => { closeModal(); void loadTheirs(); };
  $('cfMine').onclick = () => { closeModal(); overwriteWithMine(); };
}

async function loadTheirs(): Promise<void> {
  const id = app.projectId!;
  let { rev, theirs: data } = conflict!;
  if (!data) {
    // the rev goes with the data that came, which may be newer than the one the Конфликт saw
    try { ({ rev, data } = await api.get(id)); } catch { toast('Няма връзка със сървъра. Опитайте пак.'); return; }
    if (app.projectId !== id) return;
  }
  // mine is the rejected state: the server kept it as an Автоматична Версия „преди Конфликт, от <device>“ on the 409 (#33)
  dropUnsaved(store(), id);
  load({ id, data, rev });
  toast('Заредено е състоянието от другото устройство');
  // the other device may have deleted it meanwhile: asked at once, so it goes read-only before an edit makes a 410
  void checkRemote();
}

function overwriteWithMine(): void {
  // theirs is the state rejected here: the write asks the server to keep it as an Автоматична Версия (#33)
  sync.open(conflict!.rev);
  setConflict(null);
  keepLabel = `преди „Презапиши с моето“ от ${DEVICE}`;
  sendNow();
}

/** The server writes a newer schema than this client knows: nothing more can be saved until a reload. */
function showNewVersion(): void {
  $('newVersion').hidden = false;
}

async function checkSchema(): Promise<void> {
  try { if ((await api.health()).schema > SCHEMA_VERSION) showNewVersion(); } catch { /* no connection */ }
}


// --- the list

function showList(on: boolean): void {
  $('projects').hidden = !on;
  showBars();
  $('pBack').hidden = !app.projectId;
}

async function showProjects(): Promise<void> {
  showList(true);
  showPocOffer(go);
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
        <button class="pOpen" data-act="open"><b>${esc(p.name)}</b><span class="muted small">променен ${fmtDate(p.updatedAt)} ${fmtTime(p.updatedAt)}</span>${workingMark(p)}${proposalMark(p)}</button>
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
      // what is shown is not the Project while its Предложена промяна is open over it
      if (id === app.projectId && app.review) await leave();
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
    dropUnsaved(store(), p.id);
    // the open Project, read-only in Изтрити, has nothing left to show or bring back
    if (p.id === app.projectId) closeProject();
    closeModal();
    toast(`„${p.name}“ е изтрит завинаги`);
    await showProjects();
  });
  $('mNo').onclick = closeModal;
}

/**
 * The open Project was deleted (410, §4.4 т. 4). The server kept what
 * was sent as an Автоматична Версия; bringing the Project back writes it again
 * on top, against the rev it had. „Затвори“ leaves it open, only read, with
 * „Възстанови“ in the bar.
 */
function askRestoreDeleted(): void {
  openModal(`<h2>Проектът е изтрит</h2><p>„${esc(app.S.name)}“ е изтрит. Промените ви са запазени като Автоматична Версия.</p>
    <div class="row"><button id="mOk" class="primary">Възстанови го с моите промени</button><button id="mNo">Затвори</button></div>`);
  $('mOk').onclick = () => { closeModal(); void restoreDeleted(); };
  $('mNo').onclick = closeModal;
}

/** Leaves the open Project without saving: it is gone from the server, or deleted. */
function closeProject(): void {
  // nothing unsaved of it may come back on the next open: it is on the server or in an Автоматична Версия
  if (app.projectId) dropUnsaved(store(), app.projectId);
  app.projectId = null;
  app.review = null; app.proposal = null;
  sync.open(0);
  setConflict(null);
  mineShown = false;
  setReadOnly(false);
}

/** Writes the open Project now; false (and a toast) when it could not be saved. */
async function savedNow(): Promise<boolean> {
  await sync.flush();
  if (sync.status === 'saved' || app.readOnly) return true;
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
  $('pNewSh3d').onclick = () => askSh3d(async (data) => {
    try { await createAndOpen({ from: 'json', data }); } catch (err) {
      throw new Error(err instanceof ApiError && err.body.errors ? 'Сървърът не прие Проекта.' : errText(err));
    }
  });
  $('pBack').onclick = () => go(app.projectId);
  $('btnProjects').onclick = () => go(null);
  initHistory({ savedNow, load });
  initPackage({ savedNow });
  initWorking({ savedNow });
  initProposal({ savedNow, load });
  initBom({ savedNow });
  initSh3d({ savedNow, load });
  $('btnRestoreDeleted').onclick = () => void restoreDeleted();
  $('syncState').onclick = () => { if (conflict) showConflict(conflict.rev, conflict.theirs); };
  // the buffer keeps what is unsaved, so the reload loses nothing
  $('btnReload').onclick = () => location.reload();
  // the open Project goes up at once when the tab is hidden or the page is left;
  // when the tab comes back, it asks whether another device changed it and whether the app is still current
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { void sync.flush(true); return; }
    void checkRemote(); void checkSchema();
  });
  setInterval(() => void checkRemote(), CHECK_MS);
  window.addEventListener('pagehide', () => void sync.flush(true));
  window.addEventListener('hashchange', () => void route());
  showStatus(sync.status);
  void checkSchema();
  void route();
}
