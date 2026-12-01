// The history of the open Project (spec #27, §4.3 т. 5–8): „Запази версия“,
// rename, delete, „Възстанови“ and „Нов Вариант от тази Версия“. The server
// makes the Автоматични Версии; this only shows them and acts on them.
import { api, ApiError, type ProjectWithData, type VersionMeta } from './api.ts';
import { fmtDate } from './origin.ts';
import { app } from './state.ts';
import { closeModal, openModal, toast } from './ui.ts';
import { $, esc } from './util.ts';

export interface HistoryHooks {
  /** writes what is unsaved in the open Project; false when it could not */
  savedNow: () => Promise<boolean>;
  /** shows a Project as the server returned it, as the open one */
  load: (p: ProjectWithData) => void;
}

let hooks: HistoryHooks;
let items: VersionMeta[] = [];

const errText = (err: unknown) => err instanceof ApiError ? err.message : 'Няма връзка със сървъра.';
const fmtTime = (iso: string) => new Date(iso).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });

/** How the history names a Версия: its name, or that the system made it and why. */
function title(v: VersionMeta): string {
  if (v.kind === 'named') return v.label ?? '';
  return v.label ? `Автоматична · ${v.label}` : 'Автоматична';
}
const shortName = (v: VersionMeta) => v.label ?? `от ${fmtDate(v.createdAt)} ${fmtTime(v.createdAt)}`;

export function initHistory(h: HistoryHooks): void {
  hooks = h;
  $('btnVersions').onclick = () => void openHistory();
}

async function openHistory(): Promise<void> {
  if (!app.projectId) return;
  openModal(`<h2>Версии</h2>
    <div class="row"><input type="text" id="vLabel" placeholder="Име на версията" aria-label="Име на версията"><button id="vSave" class="primary">Запази версия</button></div>
    <ul id="vItems" class="vlist"><li class="muted">Зарежда…</li></ul>
    <div class="row"><button id="mNo">Затвори</button></div>`);
  $('mNo').onclick = closeModal;
  $('vSave').onclick = () => void saveVersion();
  $<HTMLInputElement>('vLabel').onkeydown = (e) => { if (e.key === 'Enter') void saveVersion(); };
  $('vItems').onclick = (e) => void onItem(e);
  await refresh();
}

async function refresh(): Promise<void> {
  const ul = $('vItems');
  try { items = await api.versions(app.projectId!); } catch (err) {
    ul.innerHTML = `<li class="perr">${esc(errText(err))}</li>`; return;
  }
  ul.innerHTML = items.length
    ? items.map((v) => `<li data-id="${esc(v.id)}" class="${v.kind}">
        <div class="vtitle"><b>${esc(title(v))}</b><span class="muted small">${fmtDate(v.createdAt)} ${fmtTime(v.createdAt)}</span></div>
        <div class="row"><button data-act="restore">Възстанови</button><button data-act="variant">Нов Вариант от тази Версия</button><button data-act="rename">Преименувай</button><button data-act="delete">Изтрий</button></div></li>`).join('')
    : `<li class="muted">Още няма Версии. Сървърът прави Автоматична Версия при запис най-много веднъж на 10 минути.</li>`;
}

/** „Запази версия“: first writes what is unsaved, then keeps the state on the server under the name. */
async function saveVersion(): Promise<void> {
  const input = $<HTMLInputElement>('vLabel');
  const label = input.value.trim();
  if (!label) { input.focus(); return; }
  if (!(await hooks.savedNow())) return;
  try { await api.saveVersion(app.projectId!, label); } catch (err) { toast(errText(err)); return; }
  input.value = '';
  toast(`Запазена е Версия „${label}“`);
  await refresh();
}

async function onItem(e: MouseEvent): Promise<void> {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-act]'); if (!btn) return;
  const li = btn.closest<HTMLElement>('li')!;
  const v = items.find((x) => x.id === li.dataset.id); if (!v) return;
  const id = app.projectId!;
  try {
    switch (btn.dataset.act) {
      case 'restore': {
        // what is unsaved goes up first, so the server keeps it as the Автоматична Версия before the restore
        if (!(await hooks.savedNow())) return;
        hooks.load(await api.restoreVersion(id, v.id));
        closeModal();
        toast(`Възстановена е Версия „${shortName(v)}“. Предишното състояние остава в историята.`);
        return;
      }
      case 'variant': {
        const m = await api.create({ from: 'version', versionId: v.id });
        toast(`Направен е Вариант „${m.name}“ в списъка с Проекти`);
        return;
      }
      case 'rename': return renameInline(li, v);
      case 'delete': {
        if (!confirm(`Да се изтрие ли Версия „${shortName(v)}“?`)) return;
        await api.deleteVersion(id, v.id);
        await refresh();
        return;
      }
    }
  } catch (err) { toast(errText(err)); }
}

/** Naming an Автоматична Версия makes it Именувана. */
function renameInline(li: HTMLElement, v: VersionMeta): void {
  const box = li.querySelector<HTMLElement>('.vtitle')!;
  box.innerHTML = `<div class="row"><input type="text" value="${esc(v.label ?? '')}" aria-label="Име на версията"><button class="primary" data-ok>Запиши</button></div>`;
  const input = box.querySelector('input')!; input.focus(); input.select();
  const submit = async () => {
    const label = input.value.trim(); if (!label) { input.focus(); return; }
    try { await api.renameVersion(app.projectId!, v.id, label); } catch (err) { toast(errText(err)); return; }
    await refresh();
  };
  box.querySelector<HTMLButtonElement>('[data-ok]')!.onclick = (e) => { e.stopPropagation(); void submit(); };
  input.onkeydown = (e) => { if (e.key === 'Enter') void submit(); };
}
