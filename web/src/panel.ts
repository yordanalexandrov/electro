// Side panel (bottom sheet on phones): properties, list with Проверки and cable totals, Разгъвка of a wall.
import type { CablePoint, Wall } from '@electro/shared';
import { CABLE_RESERVE, CABLE_TYPES, TYPES, WALL_T } from './constants.ts';
import { frameOf, renderElevation } from './elevation.ts';
import { bindExplanations, calcCell, calcDetail, calcRow } from './explanation.ts';
import { cableById, devById, devPos, deviceCables, ptPos, wallById, wallLen, ceilH } from './geometry.ts';
import { openGuide } from './guide/view.ts';
import { commit, deleteSelected, pushHistory } from './model.ts';
import { originText } from './origin.ts';
import { app } from './state.ts';
import { C, readColors } from './theme.ts';
import { openElevation, render, toast, updateUI } from './ui.ts';
import { $, clamp, cm, esc, fmt, numIn } from './util.ts';
import { cableShown, projectShown } from './shown.ts';
import { validate, type SelKind } from './validate.ts';

/** The small Разгъвка under a wall's properties: only for a look, a click opens the big one (§9 т. 2). */
function drawElevationPreview(box: HTMLElement, w: Wall): void {
  readColors();
  const f = frameOf(app.S, w.id, 1); if (!f) return;
  const cw = box.clientWidth || 280, pad = 28;
  const s = Math.max(1, Math.min((cw - pad * 2) / Math.max(f.L, 0.1), (260 - pad * 2) / f.H)), ch = Math.round(f.H * s + pad * 2);
  box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" aria-hidden="true">${renderElevation({
    S: app.S, wallId: w.id, side: 1, view: { s, ox: (cw - f.L * s) / 2, oy: pad }, W: cw, H: ch, colors: C,
    sel: app.sel, draft: null, snap: null, showGrid: true, showLabels: true, isTouchOnly: false, draftColor: '',
  })}</svg>`;
}

const val = (e: Event) => (e.target as HTMLInputElement).value;

export function renderSide(): void {
  renderProps(); if (app.readOnly) lockProps(); renderList();
  for (const tab of ['props', 'list']) bindExplanations($('tab-' + tab), (place) => openGuide(place, tab));
}
/** An Изтрит Проект is only read: its properties are shown, and nothing in them takes a change. */
function lockProps(): void {
  // ⓘ only unfolds an Обяснение, so it stays on
  $('tab-props').querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button:not([data-explain])').forEach((el) => { el.disabled = true; });
}
function renderProps(): void {
  const S = app.S;
  const el = $('tab-props');
  let sel = app.sel;
  if (sel && sel.kind === 'wall' && !wallById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'device' && !devById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'cable' && !cableById(S, sel.id)) sel = app.sel = null;
  if (!sel) {
    const tot = projectShown(S).total;
    el.innerHTML = `<h3>Проект</h3>
      <div class="props"><label>Стени</label><div class="num">${S.layout.walls.length}</div><label>Елементи</label><div class="num">${S.devices.length}</div><label>Кабели</label><div class="num">${S.cables.length}</div>
      ${calcRow('total', 'Общо кабел', tot.length)}<label>Таван</label><div class="num">${cm(ceilH(S))} см</div>
      ${S.origin ? `<label>Произход</label><div class="small">${esc(originText(S.origin, app.projects))}</div>` : ''}</div>
      <h3 class="sec">Как да започнете</h3>
      <p class="small muted">Маркирайте стена, елемент или кабел, за да видите и промените свойствата му. Изберете инструмент от лентата и кликнете в 3D сцената, за да чертаете. Разделът „Списък“ показва метража и проверките.</p>`;
    return;
  }
  if (sel.kind === 'wall') {
    const w = wallById(S, sel.id)!; const devs = S.devices.filter((d) => d.wallId === w.id);
    el.innerHTML = `<h3>Стена</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(w.name)}">
      <label>Дължина</label><div class="num">${fmt(wallLen(w))} м</div>
      <label for="pTh">Дебелина</label><div><input type="number" id="pTh" step="1" min="5" max="60" value="${cm(w.th || WALL_T)}"> см</div>
      <label>Врати</label><div class="num">${S.layout.doors.filter((o) => o.wallId === w.id).length}</div>
      <label>Елементи</label><div>${devs.length ? devs.map((d) => `<span class="pill">${esc(d.name)}</span>`).join(' ') : '<span class="muted">няма</span>'}</div>
      <div class="full row"><button id="pDel" class="danger">Изтрий стената</button></div></div>
      <h4>Разгъвка</h4><button id="elevMini" class="elevmini" title="Отвори голямата Разгъвка" aria-label="Отвори голямата Разгъвка на стената"></button>
      <p class="small muted">Кликнете върху Разгъвката, за да я отворите на цял екран и да чертаете в нея. Пунктир: кабелът напуска стената към тавана или към друга стена. Височините са в см от пода. Краищата на маркираната стена се влачат.</p>`;
    $('pName').onchange = (e) => { pushHistory(); w.name = val(e); commit(); };
    $('pTh').onchange = (e) => { pushHistory(); w.th = Math.max(.05, (numIn(val(e)) || 12) / 100); commit(); };
    $('pDel').onclick = deleteSelected;
    $('elevMini').onclick = () => { closeSide(); openElevation(w.id); };
    requestAnimationFrame(() => { const b = document.getElementById('elevMini'); if (b) drawElevationPreview(b, w); });
    return;
  }
  if (sel.kind === 'device') {
    const d = devById(S, sel.id)!; const T = TYPES[d.type]; const p = devPos(S, d); const w = d.wallId ? wallById(S, d.wallId) : null; const cabs = deviceCables(S, d);
    el.innerHTML = `<h3>${esc(T.label)}</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(d.name)}">
      <label>Място</label><div>${w ? 'стена ' + esc(w.name) : 'таван'}</div>
      ${w ? `<label for="pZ">Височина</label><div><input type="number" id="pZ" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(p.z)}"> см от пода</div>
      <label for="pT">По стената</label><div><input type="number" id="pT" step="0.05" min="0" max="${fmt(wallLen(w))}" value="${(d.t! * wallLen(w)).toFixed(2)}"> м от началото</div>
      <label>Лице</label><div><button id="pFlip">Обърни към другата страна</button></div>`
      : `<label>Позиция</label><div class="num">${fmt(p.x)} ; ${fmt(p.y)} м</div>`}
      ${d.type === 'box' && w ? `<label>Монтаж</label><div><button id="pToCeil">Премести на тавана</button></div>` : ''}
      <label>Кабели</label><div>${cabs.length ? cabs.map((c) => `<span class="pill" style="border-color:${c.color}">${esc(c.name)}</span>`).join(' ') : '<span class="pill warn">няма</span>'}</div>
      <div class="full row"><button id="pCable" class="primary">Нов кабел от тук</button><button id="pDel" class="danger">Изтрий</button></div></div>
      <p class="small muted">Маркиран елемент се мести с влачене. Закачените кабели го следват.</p>`;
    $('pName').onchange = (e) => { pushHistory(); d.name = val(e); commit(); };
    if (w) {
      $('pZ').onchange = (e) => { pushHistory(); d.z = clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)); commit(); };
      $('pT').onchange = (e) => { pushHistory(); d.t = clamp((numIn(val(e)) || 0) / wallLen(w), 0, 1); commit(); };
      $('pFlip').onclick = () => { pushHistory(); d.side = -(d.side || 1); commit(); };
    }
    if (d.type === 'box' && w) { $('pToCeil').onclick = () => { pushHistory(); d.x = p.x; d.y = p.y; d.wallId = null; d.z = null; commit(); }; }
    $('pCable').onclick = () => { app.tool = 'cable'; app.draft = { type: 'cable', pts: [{ kind: 'device', deviceId: d.id }] }; updateUI(); render(); closeSide(); toast('Посочете следващата точка на кабела'); };
    $('pDel').onclick = deleteSelected;
    return;
  }
  if (sel.kind === 'cable') {
    const c = cableById(S, sel.id)!; const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    const endName = (p: CablePoint) => p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : '<span class="pill warn">отворен</span>';
    const P = c.points.map((p) => ptPos(S, p)); const L = cableShown(S, c);
    el.innerHTML = `<h3>Кабел</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(c.name)}">
      <label for="pType">Тип</label><select id="pType">${CABLE_TYPES.map((t) => `<option value="${t.id}" ${t.id === c.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
      <label for="pColor">Цвят</label><input type="color" id="pColor" value="${c.color}">
      ${calcRow('cable:' + c.id, 'Дължина', L.length)}
      ${calcRow('cable+:' + c.id, 'Със запас', L.withReserve)}
      <label>От → до</label><div>${endName(a)} → ${endName(b)}</div>
      <label for="pAllH">Всички точки по стени</label><div class="row"><input type="number" id="pAllH" step="5" min="0" max="${cm(ceilH(S))}" placeholder="см"><button id="pAllHBtn">Приложи</button></div>
      <div class="full row"><button id="pRev">Обърни посоката</button><button id="pDel" class="danger">Изтрий</button></div></div>
      <h4>Точки на трасето</h4><div class="ptlist">
      ${c.points.map((p, i) => {
        const q = P[i]!; const kind = p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : p.kind === 'wall' ? 'стена ' + esc((wallById(S, p.wallId) || { name: '?' }).name) : 'таван';
        return `<span class="num muted">${i + 1}</span><span>${kind}${p.kind !== 'device' ? ` <span class="muted small num">${fmt(q.x)}; ${fmt(q.y)}</span>` : ''}</span><span>${p.kind === 'wall' ? `<input type="number" data-i="${i}" class="ptz" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(q.z)}" aria-label="Височина на точка ${i + 1}"> см` : `<span class="num muted">${cm(q.z)} см</span>`}</span>`;
      }).join('')}</div>
      <p class="small muted">Точките на маркирания кабел се влачат: по стена остават на стената, по тавана се местят свободно. Дължината включва вертикалните спускания.</p>`;
    $('pName').onchange = (e) => { pushHistory(); c.name = val(e); commit(); };
    $('pType').onchange = (e) => { pushHistory(); c.type = val(e); c.color = (CABLE_TYPES.find((t) => t.id === c.type) || { color: '' }).color || c.color; commit(); };
    $('pColor').onchange = (e) => { pushHistory(); c.color = val(e); commit(); };
    $('pAllHBtn').onclick = () => { const v = numIn($<HTMLInputElement>('pAllH').value); if (isNaN(v)) return; pushHistory(); c.points.forEach((p) => { if (p.kind === 'wall') p.z = clamp(v / 100, 0, ceilH(S)); }); commit(); };
    $('pRev').onclick = () => { pushHistory(); c.points.reverse(); commit(); };
    $('pDel').onclick = deleteSelected;
    el.querySelectorAll<HTMLInputElement>('.ptz').forEach((inp) => inp.onchange = (e) => {
      pushHistory(); const p = c.points[+(e.target as HTMLInputElement).dataset.i!]!; if (p.kind === 'wall') p.z = clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)); commit();
    });
  }
}
function renderList(): void {
  const S = app.S;
  const el = $('tab-list'); const shown = projectShown(S); const tot = shown.total; const warns = validate(S);
  const selIs = (k: SelKind, id: string) => app.sel && app.sel.kind === k && app.sel.id === id ? 'sel' : '';
  el.innerHTML = `<h3>Проверки</h3>
    <ul class="warnlist">${warns.length ? warns.map((w, i) => `<li data-w="${i}">${esc(w.msg)}</li>`).join('') : '<li class="ok">Всички елементи са свързани, кабелите имат два края.</li>'}</ul>
    <h3 class="sec">Кабели по тип</h3>
    <table class="list"><tr><th>Тип</th><th class="num">м</th><th class="num">+${CABLE_RESERVE * 100} %</th></tr>
    ${shown.byType.map(([k, L]) => { const t = CABLE_TYPES.find((x) => x.id === k) || { label: k, color: '#888888' }; return `<tr><td><span class="swatch" style="background:${t.color}"></span>${esc(t.label)}</td>${calcCell('type:' + k, L.length)}${calcCell('type+:' + k, L.withReserve)}</tr>${calcDetail(3, [['type:' + k, L.length], ['type+:' + k, L.withReserve]])}`; }).join('')}
    <tr><td><b>Общо</b></td>${calcCell('all', tot.length, true)}${calcCell('all+', tot.withReserve, true)}</tr>${calcDetail(3, [['all', tot.length], ['all+', tot.withReserve]])}</table>
    <h3 class="sec">Кабели</h3>
    <table class="list"><tr><th>Име</th><th>Трасе</th><th class="num">м</th></tr>
    ${shown.cables.map(([c, L]) => { const a = c.points[0]!, b = c.points[c.points.length - 1]!; const n = (p: CablePoint) => p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : '<span class="pill warn">отв.</span>'; return `<tr data-sel="cable:${c.id}" class="${selIs('cable', c.id)}"><td><span class="swatch" style="background:${c.color}"></span>${esc(c.name)}</td><td>${n(a)} → ${n(b)}</td>${calcCell('len:' + c.id, L.length)}</tr>${calcDetail(3, [['len:' + c.id, L.length]])}`; }).join('') || '<tr><td colspan="3" class="muted">Няма кабели</td></tr>'}</table>
    <h3 class="sec">Елементи</h3>
    <table class="list"><tr><th>Име</th><th>Вид</th><th>Място</th><th class="num">h см</th></tr>
    ${S.devices.map((d) => { const p = devPos(S, d); const w = d.wallId ? wallById(S, d.wallId) : null; return `<tr data-sel="device:${d.id}" class="${selIs('device', d.id)}"><td>${esc(d.name)}</td><td>${esc(TYPES[d.type].label)}</td><td>${w ? esc(w.name) : 'таван'}</td><td class="num">${cm(p.z)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">Няма елементи</td></tr>'}</table>`;
  el.querySelectorAll<HTMLElement>('[data-sel]').forEach((tr) => tr.onclick = () => { const [k, id] = tr.dataset.sel!.split(':') as [SelKind, string]; app.sel = { kind: k, id }; showTab('props'); commit(); });
  el.querySelectorAll<HTMLElement>('[data-w]').forEach((li) => li.onclick = () => { const w = warns[+li.dataset.w!]!; if (w.sel) { app.sel = w.sel; showTab('props'); commit(); } });
}
export function showTab(name: string): void {
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  ['props', 'list', 'help'].forEach((t) => $('tab-' + t).hidden = t !== name);
}
/** The tab the side panel shows now. */
export const currentTab = (): string => document.querySelector<HTMLElement>('.tabs button.on')?.dataset.tab ?? 'props';
export function closeSide(): void { $('side').classList.remove('open'); }
export function initPanel(): void {
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab!));
  $('btnSide').onclick = () => { $('side').classList.toggle('open'); };
  $('btnSideClose').onclick = closeSide;
}
