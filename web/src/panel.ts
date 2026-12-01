// Side panel (bottom sheet on phones): properties, list with Проверки and cable totals, Разгъвка of a wall.
import type { CablePoint, Wall } from '@electro/shared';
import { CABLE_RESERVE, CABLE_TYPES, CEIL_EPS, TYPES, WALL_T } from './constants.ts';
import { bindExplanations, calcCell, calcDetail, calcRow } from './explanation.ts';
import { cableById, devById, devPos, deviceCables, isCeil, projWall, ptPos, wallById, wallLen, ceilH } from './geometry.ts';
import { openGuide } from './guide/view.ts';
import { commit, deleteSelected, pushHistory } from './model.ts';
import { originText } from './origin.ts';
import { app } from './state.ts';
import { C, readColors } from './theme.ts';
import { render, toast, updateUI } from './ui.ts';
import { $, clamp, cm, esc, fmt, numIn } from './util.ts';
import { cableShown, projectShown } from './shown.ts';
import { validate, type SelKind } from './validate.ts';

// wall elevation (unfolded view)
export function drawElevation(canvas: HTMLCanvasElement, w: Wall): void {
  readColors();
  const S = app.S;
  const L = wallLen(w), H = ceilH(S); const cw = canvas.clientWidth || 280; const pad = 28;
  const sc = Math.min((cw - pad * 2) / L, (260 - pad * 2) / H); const ch = Math.round(H * sc + pad * 2);
  const dpr = window.devicePixelRatio || 1; canvas.width = cw * dpr; canvas.height = ch * dpr; canvas.style.height = ch + 'px';
  const g = canvas.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const X = (t: number) => pad + t * L * sc, Y = (z: number) => pad + (H - z) * sc;
  g.fillStyle = C.paper; g.fillRect(0, 0, cw, ch);
  g.strokeStyle = C.gm; g.lineWidth = 1; for (let z = 0.5; z < H; z += 0.5) { g.beginPath(); g.moveTo(X(0), Y(z)); g.lineTo(X(1), Y(z)); g.stroke(); }
  g.strokeStyle = C.wall; g.lineWidth = 2; g.strokeRect(X(0), Y(H), L * sc, H * sc);
  for (const o of S.layout.doors) { if (o.wallId !== w.id) continue; const a = clamp(o.t - o.w / 2 / L, 0, 1), b = clamp(o.t + o.w / 2 / L, 0, 1); g.fillStyle = C.dev; g.fillRect(X(a), Y(Math.min(o.h, H)), (b - a) * L * sc, Math.min(o.h, H) * sc); g.strokeStyle = C.acc; g.lineWidth = 1.5; g.strokeRect(X(a), Y(Math.min(o.h, H)), (b - a) * L * sc, Math.min(o.h, H) * sc); }
  g.fillStyle = C.muted; g.font = '10px ' + C.mono; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(fmt(L) + ' м', X(.5), Y(0) + 6);
  g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText(cm(H) + '', X(0) - 4, Y(H)); g.fillText('0', X(0) - 4, Y(0));
  for (const c of S.cables) {
    const pts = c.points; const P = pts.map((p) => ptPos(S, p));
    const onWall = (i: number) => { const p = pts[i]!; if (p.kind === 'wall') return p.wallId === w.id; if (p.kind === 'device') { const d = devById(S, p.deviceId); return !!d && d.wallId === w.id; } return false; };
    const tOf = (i: number) => projWall(w, P[i]!.x, P[i]!.y).t;
    g.strokeStyle = c.color; g.lineWidth = 2; g.lineCap = 'round';
    for (let i = 0; i < pts.length; i++) {
      if (!onWall(i)) continue; const t = tOf(i), z = P[i]!.z;
      for (const j of [i - 1, i + 1]) {
        if (j < 0 || j >= pts.length) continue;
        if (onWall(j)) { if (j > i) { const tj = tOf(j), zj = P[j]!.z; g.setLineDash([]); g.beginPath(); g.moveTo(X(t), Y(z)); if (Math.abs(zj - z) > CEIL_EPS) { if (z < zj) g.lineTo(X(t), Y(zj)); else g.lineTo(X(tj), Y(z)); } g.lineTo(X(tj), Y(zj)); g.stroke(); } }
        else if (P[j]!.z > z + CEIL_EPS || isCeil(S, P[j]!.z)) { g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(t), Y(z)); g.lineTo(X(t), Y(H)); g.stroke(); }
        else { g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(t), Y(z)); g.lineTo(X(clamp(tOf(j), 0, 1)), Y(z)); g.stroke(); }
      }
      g.setLineDash([]); g.fillStyle = C.dev; g.beginPath(); g.arc(X(t), Y(z), 3, 0, 7); g.fill(); g.stroke();
    }
  }
  for (const d of S.devices) {
    if (d.wallId !== w.id) continue; const p = devPos(S, d); const x = X(d.t!), y = Y(p.z);
    g.setLineDash([]); g.fillStyle = C.dev; g.strokeStyle = C.fg; g.lineWidth = 1.5;
    if (d.type === 'panel') { g.fillStyle = C.fg; g.fillRect(x - 9, y - 12, 18, 24); }
    else if (d.type === 'box') { g.save(); g.translate(x, y); g.rotate(Math.PI / 4); g.fillRect(-5, -5, 10, 10); g.strokeRect(-5, -5, 10, 10); g.restore(); }
    else { g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); g.stroke(); }
    g.fillStyle = C.fg; g.font = '10px ' + C.mono; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText(d.name, x, y + (d.type === 'panel' ? 14 : 8));
    g.fillStyle = C.muted; g.fillText(cm(p.z) + ' см', x, y + (d.type === 'panel' ? 26 : 20));
  }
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
      <h4>Разгънат изглед на стената</h4><canvas id="elev"></canvas>
      <p class="small muted">Пунктир: кабелът напуска стената към тавана или към друга стена. Височините са в см от пода. Краищата на маркираната стена се влачат.</p>`;
    $('pName').onchange = (e) => { pushHistory(); w.name = val(e); commit(); };
    $('pTh').onchange = (e) => { pushHistory(); w.th = Math.max(.05, (numIn(val(e)) || 12) / 100); commit(); };
    $('pDel').onclick = deleteSelected;
    requestAnimationFrame(() => { const c = $<HTMLCanvasElement>('elev'); if (c) drawElevation(c, w); });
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
