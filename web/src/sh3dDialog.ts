// „От Sweet Home 3D“ in the list of Projects (spec #27, §14 т. 1–5, 8): the
// user picks a .sh3d, sees what it brings, and „Приложи“ makes a new Project
// from it; „Откажи“ leaves nothing behind.
import type { Project, ReportRow } from '@electro/shared';
import { importSh3d, Sh3dError, type Sh3dImport } from './sh3d.ts';
import { closeModal, openModal } from './ui.ts';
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
  const c = r.counts;
  const level = r.levels.length > 1
    ? `<label for="mLevel">Ниво</label><select id="mLevel">${r.levels.map((l) => `<option value="${esc(l.id)}"${l.id === r.level ? ' selected' : ''}>${esc(l.name || l.id)}</option>`).join('')}</select>`
    : '';
  const row = (label: string, n: number, note = '') => `<label>${label}</label><div><span class="num">${n}</span>${note ? ` <span class="muted small">${note}</span>` : ''}</div>`;
  return `<h3 class="sec">Какво ще се внесе</h3><div class="props">${level}
    ${row('Стени', c.walls, c.arcWalls ? `от тях ${c.arcWalls === 1 ? '1 извита стена, внесена' : `${c.arcWalls} извити стени, внесени`} като прави` : '')}
    ${row('Врати', c.doors)}${row('Прозорци', c.windows)}${row('Стаи', c.rooms)}${row('Мебели', c.furniture)}
    <label>Таван</label><div class="num">${Math.round(r.project.layout.H * 100)} см</div></div>
    ${c.unattached ? `<p class="small"><b>${c.unattached} ${c.unattached === 1 ? 'врата или прозорец не се закачи' : 'врати и прозорци не се закачиха'} към стена.</b> Остават в Доклада от вноса:</p><ul class="small">${r.project.report!.rows.map(reportRowHtml).join('')}</ul>` : ''}`;
}

/** One line of the Доклад от вноса. */
export function reportRowHtml(row: ReportRow): string {
  const [what, taken] = row.what === 'window' ? ['Прозорец', 'закачен'] : ['Врата', 'закачена'];
  return `<li>${what}${row.name ? ` „${esc(row.name)}“` : ''}, ${Math.round(row.w * 100)} см, при (${row.x.toFixed(2)}; ${row.y.toFixed(2)}) м: не е ${taken} към стена</li>`;
}
