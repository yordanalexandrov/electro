// Предложена промяна in the app (ADR 0005): what Claude has prepared for a Project it may not write in. A button in
// the top bar says there is one; it opens in place of the Project, only read, with what it changes in „Свойства“,
// and the bar on the stage has „Приложи“ and „Отхвърли“. Nothing but these two buttons writes it or takes it away.
import { api, ApiError, errText, type ChangedObject, type Proposal, type ProposalMeta, type ProjectMeta, type ProjectWithData, type ReviewRow } from './api.ts';
import { commit, redoStack, undoStack } from './model.ts';
import { fmtDate } from './origin.ts';
import { openSide, showTab } from './panel.ts';
import { app, type Selection } from './state.ts';
import { closeModal, focusSel, openModal, toast, updateUI } from './ui.ts';
import { $, esc } from './util.ts';

export interface ProposalHooks {
  /** writes what is unsaved in the open Project; false when it could not */
  savedNow: () => Promise<boolean>;
  /** shows a Project as the server returned it, as the open one, or its Предложена промяна `review` in its place */
  load: (p: ProjectWithData, review?: Proposal) => void;
}

let hooks: ProposalHooks;
/** undo and redo of the Project as they were before the Предложена промяна was opened over it */
let before: { id: string; rev: number; undo: string[]; redo: string[] } | null = null;

/** The mark in the list of Projects. */
export const proposalMark = (p: ProjectMeta) =>
  (p.proposal ? `<span class="pill proposal" title="Claude е подготвил промяна. Отворете Проекта, за да я прегледате.">Предложена промяна${p.proposal.stale ? ' (остаряла)' : ''}</span>` : '');

export function initProposal(h: ProposalHooks): void {
  hooks = h;
  $('btnProposal').onclick = () => void openProposal();
  $('btnProposalWhat').onclick = showSummary;
  $('btnProposalApply').onclick = () => void apply();
  $('btnProposalReject').onclick = askReject;
  $('btnProposalClose').onclick = () => void guard(leave);
}

/** The open Project has this Предложена промяна now; says so when it is a new one. */
export function noteProposal(p: ProposalMeta | null): void {
  const fresh = p && !p.stale && p.state !== app.proposal?.state;
  app.proposal = p;
  renderProposalBar();
  if (fresh) toast('Claude подготви Предложена промяна');
}

/** The button in the top bar and the bar on the stage, as `app` says. */
export function renderProposalBar(): void {
  const r = app.review;
  $('btnProposal').hidden = !app.proposal || !!r || app.readOnly;
  $('proposalBar').hidden = !r || !$('projects').hidden;
  if (!r) return;
  $('proposalText').innerHTML = r.stale ? '<b>Остаряла Предложена промяна</b> · не може да се приложи' : '<b>Предложена промяна</b> · още не е в Проекта';
  $('btnProposalApply').hidden = r.stale;
}

/** Shows the Предложена промяна as it is now over the open Project; when it is gone, the Project. */
export async function openProposal(): Promise<void> {
  const id = app.projectId;
  if (!id || !(await hooks.savedNow())) return;
  await guard(async () => {
    const [p, review] = await Promise.all([api.get(id), api.proposal(id)]);
    // what was changed while this was loading goes up before the Предложена промяна covers it
    if (app.projectId !== id || !(await hooks.savedNow())) return;
    if (!app.review) before = { id, rev: p.rev, undo: [...undoStack], redo: [...redoStack] };
    hooks.load(p, review);
    showSummary();
  });
}

/** Back to the Project as the server has it, with its undo when it is still the same. */
export async function leave(): Promise<void> {
  const id = app.projectId!, p = await api.get(id);
  if (app.projectId !== id) return;
  hooks.load(p);
  if (before?.id === id && before.rev === p.rev) { undoStack.push(...before.undo); redoStack.push(...before.redo); updateUI(); }
  before = null;
}

/** While it is open: Claude has added to it, the Project was changed, or another device has applied or rejected it. */
export async function reviewMoved(remote: { rev: number; proposal: ProposalMeta | null }): Promise<void> {
  const r = app.review;
  if (!r || (remote.proposal?.state === r.state && remote.proposal.stale === r.stale)) return;
  if (remote.proposal) { await openProposal(); toast(remote.proposal.stale ? 'Проектът е променен: Предложената промяна вече е остаряла' : 'Claude промени Предложената промяна'); return; }
  await guard(async () => { await leave(); toast('Предложената промяна е приложена или отхвърлена от друго устройство'); });
}

async function apply(): Promise<void> {
  const id = app.projectId!, r = app.review!;
  await guard(async () => {
    const p = await api.applyProposal(id, r.state);
    if (app.projectId !== id) return;
    before = null;
    hooks.load(p);
    toast('Приложено. Предишното състояние е във „Версии“.');
  });
}

function askReject(): void {
  const id = app.projectId!, r = app.review!;
  openModal(`<h2>Отхвърли</h2><p>Предложената промяна ще бъде махната и не може да се върне. Проектът не се променя.</p>
    <div class="row"><button id="mOk" class="danger">Отхвърли</button><button id="mNo">Отказ</button></div>`);
  $('mNo').onclick = closeModal;
  $('mOk').onclick = () => {
    closeModal();
    void guard(async () => {
      await api.rejectProposal(id, r.state);
      if (app.projectId !== id) return;
      await leave();
      toast('Предложената промяна е отхвърлена');
    });
  };
}

/** Runs a request; what is refused because the Предложена промяна is not what is shown is told and shown as it is now. */
async function guard(fn: () => Promise<void>): Promise<void> {
  try { await fn(); } catch (err) {
    const error = err instanceof ApiError ? err.body.error : null;
    if (error === 'no-proposal') { app.proposal = null; renderProposalBar(); if (app.review) await leave().catch(() => { /* the next poll tries again */ }); }
    else if (app.review && (error === 'proposal-changed' || error === 'proposal-stale')) await openProposal();
    toast(errText(err));
  }
}

function showSummary(): void {
  app.sel = null; commit();
  showTab('props'); openSide();
}

// --- what it changes, in „Свойства“ in place of the Project's own

/** The kinds that can be selected; an object of any other is only named. */
const selectionOf = (id: string): Selection | null => {
  const S = app.S;
  const all: [Selection['kind'], readonly { id: string }[]][] = [
    ['device', S.devices], ['cable', S.cables], ['circuit', S.circuits], ['breaker', S.breakers], ['group', S.groups], ['hole', S.holes], ['beam', S.beams],
    ['column', S.columns], ['ceiling', S.ceilings], ['lining', S.linings], ['zone', S.zones], ['wall', S.layout.walls], ['room', S.layout.rooms],
  ];
  const kind = all.find(([, list]) => list.some((o) => o.id === id))?.[0];
  return kind ? { kind, id } : null;
};

export function reviewHtml(r: Proposal): string {
  const { added, changed, removed, other } = r.changes, { fresh, gone } = r.checks;
  const one = (o: ChangedObject) => {
    const text = `${esc(o.kind)}${o.name ? ` <b>${esc(o.name)}</b>` : ''}`;
    return `<li>${selectionOf(o.id) ? `<button class="link" data-look="${esc(o.id)}" title="Покажи обекта">${text}</button>` : text}</li>`;
  };
  const objects = (title: string, list: ChangedObject[]) => (list.length ? `<h4>${title} (${list.length})</h4><ul class="rlist">${list.map(one).join('')}</ul>` : '');
  const level: Record<ReviewRow['group'], [name: string, cls: string]> = {
    Грешки: ['Грешка', 'err'], Предупреждения: ['Предупреждение', 'warn'], 'Приети отклонения': ['Прието отклонение', ''], 'Нерешени стойности': ['Нерешена стойност', 'warn'],
  };
  const row = (x: ReviewRow) => `<li><span class="pill ${level[x.group][1]}">${level[x.group][0]}</span> ${[x.name && `<b>${esc(x.name)}</b>`, x.title && esc(x.title)].filter(Boolean).join(': ')}${x.detail ? ` <span class="muted">(${esc(x.detail)})</span>` : ''}</li>`;
  const checks = (title: string, rows: ReviewRow[], none: string) => `<h4>${title}${rows.length ? ` (${rows.length})` : ''}</h4>${rows.length ? `<ul class="rlist">${rows.map(row).join('')}</ul>` : `<p class="small muted">${none}</p>`}`;
  const nothing = !added.length && !changed.length && !removed.length && !other.length;
  const time = new Date(r.updatedAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit' });
  return `<h3>Предложена промяна</h3>
    <p class="small muted">Подготвена от Claude, ${fmtDate(r.updatedAt)} ${time}. На чертежа е Проектът, какъвто би станал.</p>
    ${r.stale ? '<p class="stale small"><b>Не може да се приложи.</b> Проектът е променен, след като Claude я подготви, и тези промени щяха да изчезнат. Кажете на Claude да я направи наново или я отхвърлете.</p>' : ''}
    ${nothing ? '<p>Няма разлика от Проекта.</p>' : ''}
    ${objects('Добавени', added)}${objects('Променени', changed)}${objects('Изтрити', removed)}
    ${other.length ? `<p class="small">Променя и ${esc(other.join(', '))}.</p>` : ''}
    <h3 class="sec">Проверки</h3>
    ${checks('Нови', fresh, 'Няма нови Грешки и Предупреждения.')}
    ${checks('Отпаднали', gone, 'Няма отпаднали.')}`;
}

export function bindReview(el: HTMLElement): void {
  el.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((b) => b.onclick = () => { app.sel = selectionOf(b.dataset.look!); commit(); focusSel(); });
}
