// Side panel (bottom sheet on phones): properties, Проверки, list with cable totals, Разгъвка of a wall.
import { amps, FRAME_SLOTS_MAX, LAYING_PLACES, mm2, LayingPlaceSchema, RoomKindSchema, SECTIONS, SocketKindSchema, WallMaterialSchema, type CablePoint, type Frame, type ImportReport, type Room, type Wall } from '@electro/shared';
import { CABLE_RESERVE, cableTypeLabel, ROOM_KINDS, sectionColour, WALL_MATERIALS, WALL_T } from './constants.ts';
import { addModule, deviceLabel, freeSlots, moduleLabel, removeModule, setKeys, setSlots, slotCells } from './frames.ts';
import { frameOf, renderElevation } from './elevation.ts';
import { bindExplanations, calcCell, calcDetail, calcRow, textRow } from './explanation.ts';
import { cableById, devById, devPos, deviceCables, ptPos, roomById, roomName, wallById, wallLen, ceilH } from './geometry.ts';
import { openGuide } from './guide/view.ts';
import { commit, deleteSelected, editable, markOnWall, pushHistory, setMaterial, structureEditable } from './model.ts';
import { isStructureKind, structureEditableIn } from './structure.ts';
import { fmtDate, originText } from './origin.ts';
import { reportRowHtml } from './report.ts';
import { app } from './state.ts';
import { C, readColors } from './theme.ts';
import { openElevation, render, setMode, toast, updateUI } from './ui.ts';
import { $, clamp, cm, esc, fmt, numIn } from './util.ts';
import { cableShown, projectShown } from './shown.ts';
import { renderChecks } from './checksPanel.ts';
import type { SelKind } from './validate.ts';
import { bindNodeProps, cableCircuitSelect, deviceCircuitRow, nodePropsHtml, renderBoards } from './boardsPanel.ts';
import { breakerById, circuitById } from './circuits.ts';
import { cableIZ, minSection, wrappedHint } from './rating.ts';
import { cableSegments, reversePoints, setSegment } from './segments.ts';
import { applianceRows, appliancesOverview, bindApplianceRows, bindAppliancesOverview } from './appliancesPanel.ts';
import { bindGroupProps, bindKeyGroups, bindLampGroup, groupPropsHtml, keyGroupRows, lampGroupRow, renderGroups } from './groupsPanel.ts';
import { groupById, hasKeys, pruneGroups } from './lighting.ts';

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
  renderProps(); if (app.readOnly) lockProps(); renderList(); renderChecks(); renderBoards(); renderGroups();
  for (const tab of ['props', 'list', 'groups']) bindExplanations($('tab-' + tab), (place) => openGuide(place, tab));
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
  if (sel && sel.kind === 'room' && !roomById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'breaker' && !breakerById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'circuit' && !circuitById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'group' && !groupById(S, sel.id)) sel = app.sel = null;
  if (sel && sel.kind === 'beam' && !S.beams.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (sel && sel.kind === 'column' && !S.columns.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (sel && sel.kind === 'hole' && !S.holes.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (!sel) {
    const tot = projectShown(S).total;
    el.innerHTML = `<h3>Проект</h3>
      <div class="props"><label>Стени</label><div class="num">${S.layout.walls.length}</div><label>Елементи</label><div class="num">${S.devices.length}</div><label>Кабели</label><div class="num">${S.cables.length}</div>
      ${calcRow('total', 'Общо кабел', tot.length)}<label>Таван</label><div class="num">${cm(ceilH(S))} см</div>
      ${S.origin ? `<label>Произход</label><div class="small">${esc(originText(S.origin, app.projects))}</div>` : ''}
      ${S.layout.rooms.length ? `<label>Стаи</label><div>${S.layout.rooms.map((r) => `<button class="pill${r.kind ? '' : ' warn'}" data-room="${esc(r.id)}" title="${r.kind ? esc(ROOM_KINDS[r.kind]) : 'без вид'}">${esc(roomName(S, r))}</button>`).join(' ')}</div>` : ''}
      ${appliancesOverview()}</div>
      ${S.report ? reportHtml(S.report) : ''}
      <h3 class="sec">Как да започнете</h3>
      <p class="small muted">Маркирайте стена, елемент, кабел или Стая (в Плана), за да видите и промените свойствата му. Изберете инструмент от лентата и кликнете в 3D сцената, за да чертаете. Разделът „Проверки“ показва какво не е наред, а „Списък“ показва метража.</p>`;
    el.querySelectorAll<HTMLElement>('[data-room]').forEach((b) => b.onclick = () => { app.sel = { kind: 'room', id: b.dataset.room! }; commit(); });
    bindAppliancesOverview(el);
    return;
  }
  if (sel.kind === 'room') { renderRoom(roomById(S, sel.id)!); return; }
  if (sel.kind === 'breaker' || sel.kind === 'circuit') { const node = { kind: sel.kind, id: sel.id }; el.innerHTML = nodePropsHtml(node); bindNodeProps(el, node); return; }
  if (sel.kind === 'group') { el.innerHTML = groupPropsHtml(sel.id); bindGroupProps(el, sel.id); return; }
  if (isStructureKind(sel.kind)) { renderStructure(sel.kind, sel.id); return; }
  if (sel.kind === 'wall') {
    const w = wallById(S, sel.id)!; const devs = S.devices.filter((d) => d.wallId === w.id);
    el.innerHTML = `<h3>Стена</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(w.name)}">
      <label>Дължина</label><div class="num">${fmt(wallLen(w))} м</div>
      <label for="pTh">Дебелина</label><div><input type="number" id="pTh" step="1" min="5" max="60" value="${cm(w.th || WALL_T)}"> см</div>
      <label for="pMat">Материал</label><div class="row"><select id="pMat" ${structureEditableIn(app.mode) ? '' : 'disabled'}>${WallMaterialSchema.options.map((m) => `<option value="${m}" ${m === w.material ? 'selected' : ''}>${WALL_MATERIALS[m]}</option>`).join('')}</select>${structureEditableIn(app.mode) ? '' : toConstruction}</div>
      ${structureEditableIn(app.mode) ? `<label>Конструкция</label><div class="row"><button id="pMarkBeam" title="Греда по оста на стената, колкото нея">Отбележи греда</button><button id="pMarkColumn" title="Колона колкото стената в плана">Отбележи колона</button></div>` : ''}
      <label>Врати</label><div class="num">${S.layout.doors.filter((o) => o.wallId === w.id).length}</div>
      <label>Елементи</label><div>${devs.length ? devs.map((d) => `<span class="pill">${esc(d.name)}</span>`).join(' ') : '<span class="muted">няма</span>'}</div>
      <div class="full row"><button id="pDel" class="danger">Изтрий стената</button></div></div>
      <h4>Разгъвка</h4><button id="elevMini" class="elevmini" title="Отвори голямата Разгъвка" aria-label="Отвори голямата Разгъвка на стената"></button>
      <p class="small muted">Кликнете върху Разгъвката, за да я отворите на цял екран и да чертаете в нея. Пунктир: кабелът напуска стената към тавана или към друга стена. Височините са в см от пода. Краищата на маркираната стена се влачат.</p>`;
    $('pName').onchange = (e) => { pushHistory(); w.name = val(e); commit(); };
    $('pTh').onchange = (e) => { pushHistory(); w.th = Math.max(.05, (numIn(val(e)) || 12) / 100); commit(); };
    $('pMat').onchange = (e) => setMaterial(w, WallMaterialSchema.parse(val(e)));
    bindToConstruction(el);
    document.getElementById('pMarkBeam')?.addEventListener('click', () => markOnWall(w, 'beam'));
    document.getElementById('pMarkColumn')?.addEventListener('click', () => markOnWall(w, 'column'));
    $('pDel').onclick = deleteSelected;
    $('elevMini').onclick = () => { closeSide(); openElevation(w.id); };
    requestAnimationFrame(() => { const b = document.getElementById('elevMini'); if (b) drawElevationPreview(b, w); });
    return;
  }
  if (sel.kind === 'device') {
    const d = devById(S, sel.id)!; const p = devPos(S, d); const w = d.wallId ? wallById(S, d.wallId) : null; const cabs = deviceCables(S, d);
    el.innerHTML = `<h3>${esc(deviceLabel(d))}</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(d.name)}">
      <label>Място</label><div>${w ? 'стена ' + esc(w.name) : 'таван'}</div>
      ${w ? `<label for="pZ">Височина</label><div><input type="number" id="pZ" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(p.z)}"> см от пода</div>
      <label for="pT">По стената</label><div><input type="number" id="pT" step="0.05" min="0" max="${fmt(wallLen(w))}" value="${(d.t! * wallLen(w)).toFixed(2)}"> м от началото</div>
      <label>Лице</label><div><button id="pFlip">Обърни към другата страна</button></div>`
      : `<label>Позиция</label><div class="num">${fmt(p.x)} ; ${fmt(p.y)} м</div>`}
      ${(d.type === 'box' || d.type === 'outlet') && w ? `<label>Монтаж</label><div><button id="pToCeil">Премести на тавана</button></div>` : ''}
      ${d.type === 'light' ? `<label for="pPow">Мощност</label><div><input type="number" id="pPow" step="1" min="0" value="${d.power}"> W</div>${ipSelect(d.ip)}${lampGroupRow(d)}` : ''}
      ${d.type === 'frame' ? frameProps(d) + (hasKeys(d) ? keyGroupRows(d) : '') : ''}
      ${d.type === 'outlet' ? ipSelect(d.ip) + lampGroupRow(d) : ''}
      ${applianceRows(d)}
      ${deviceCircuitRow(d)}
      <label>Кабели</label><div>${cabs.length ? cabs.map((c) => `<span class="pill" style="border-color:${c.color}">${esc(c.name)}</span>`).join(' ') : '<span class="pill warn">няма</span>'}</div>
      <div class="full row"><button id="pCable" class="primary">Нов кабел от тук</button><button id="pDel" class="danger">Изтрий</button></div></div>
      <p class="small muted">Маркиран елемент се мести с влачене. Закачените кабели го следват.</p>`;
    $('pName').onchange = (e) => { pushHistory(); d.name = val(e); commit(); };
    if (w) {
      $('pZ').onchange = (e) => { pushHistory(); d.z = clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)); commit(); };
      $('pT').onchange = (e) => { pushHistory(); d.t = clamp((numIn(val(e)) || 0) / wallLen(w), 0, 1); commit(); };
      $('pFlip').onclick = () => { pushHistory(); d.side = -(d.side || 1); commit(); };
    }
    if (d.type === 'light') {
      $('pPow').onchange = (e) => { pushHistory(); d.power = Math.max(0, numIn(val(e)) || 0); commit(); };
      $('pIp').onchange = (e) => { pushHistory(); d.ip = val(e); commit(); };
      bindLampGroup(el, d);
    }
    if (d.type === 'frame') { bindFrameProps(el, d); bindKeyGroups(el, d); }
    if (d.type === 'outlet') { $('pIp').onchange = (e) => { pushHistory(); d.ip = val(e); commit(); }; bindLampGroup(el, d); }
    bindApplianceRows(el, d);
    if ((d.type === 'box' || d.type === 'outlet') && w) { $('pToCeil').onclick = () => { pushHistory(); d.x = p.x; d.y = p.y; d.wallId = null; d.z = null; commit(); }; }
    $('pCable').onclick = () => { app.tool = 'cable'; app.draft = { type: 'cable', pts: [{ kind: 'device', deviceId: d.id }] }; updateUI(); render(); closeSide(); toast('Посочете следващата точка на кабела'); };
    $('pDel').onclick = deleteSelected;
    return;
  }
  if (sel.kind === 'cable') {
    const c = cableById(S, sel.id)!; const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    const endName = (p: CablePoint) => p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : '<span class="pill warn">отворен</span>';
    const P = c.points.map((p) => ptPos(S, p)); const L = cableShown(S, c); const hint = wrappedHint(c), iz = cableIZ(c), min = minSection(S, c);
    el.innerHTML = `<h3>Кабел</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(c.name)}">
      <label for="pKind">Вид</label><input type="text" id="pKind" list="cableKinds" value="${esc(c.kind)}"><datalist id="cableKinds"><option value="СВТ"><option value="NYM"></datalist>
      <label for="pCores">Жила</label><select id="pCores">${[2, 3, 4, 5].map((n) => `<option value="${n}" ${n === c.cores ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <label for="pSection">Сечение</label><div><select id="pSection">${SECTIONS.map((v) => `<option value="${v}" ${v === c.section ? 'selected' : ''}>${esc(mm2(v))}</option>`).join('')}</select></div>
      <label for="pColor">Цвят</label><input type="color" id="pColor" value="${c.color}">
      ${cableCircuitSelect(c.circuitId)}
      ${textRow('iz:' + c.id, 'I_Z', amps(iz.value), iz.derivation)}
      ${textRow('minsec:' + c.id, 'Мин. сечение', mm2(min.value), min.derivation)}
      ${hint ? `<p class="full small muted">${esc(hint)}</p>` : ''}
      ${calcRow('cable:' + c.id, 'Дължина', L.length)}
      ${calcRow('cable+:' + c.id, 'Със запас', L.withReserve)}
      <label>От → до</label><div>${endName(a)} → ${endName(b)}</div>
      <label for="pAllH">Всички точки по стени</label><div class="row"><input type="number" id="pAllH" step="5" min="0" max="${cm(ceilH(S))}" placeholder="см"><button id="pAllHBtn">Приложи</button></div>
      <div class="full row"><button id="pRev">Обърни посоката</button><button id="pDel" class="danger">Изтрий</button></div></div>
      <h4>Точки на трасето</h4><div class="ptlist">
      ${c.points.map((p, i) => {
        const q = P[i]!; const kind = p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : p.kind === 'wall' ? 'стена ' + esc((wallById(S, p.wallId) || { name: '?' }).name) : p.kind === 'floor' ? 'под' : 'таван';
        return `<span class="num muted">${i + 1}</span><span>${kind}${p.kind !== 'device' ? ` <span class="muted small num">${fmt(q.x)}; ${fmt(q.y)}</span>` : ''}</span><span>${p.kind === 'wall' ? `<input type="number" data-i="${i}" class="ptz" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(q.z)}" aria-label="Височина на точка ${i + 1}"> см` : `<span class="num muted">${cm(q.z)} см</span>`}</span>`;
      }).join('')}</div>
      <h4>Участъци</h4><div class="seglist">
      ${cableSegments(c).map((s, i) => `<span class="num muted">${i + 1}–${i + 2}</span>
        <select data-seg="${i}" class="segPlace" aria-label="Къде е положен участък ${i + 1}">${LayingPlaceSchema.options.map((k) => `<option value="${k}" ${k === s.place ? 'selected' : ''}>${LAYING_PLACES[k]}</option>`).join('')}</select>
        <label class="small"><input type="checkbox" data-seg="${i}" class="segConduit" ${s.conduit ? 'checked' : ''}> в тръба</label>
        <span>${s.conduit ? `<input type="number" data-seg="${i}" class="segDia" min="0" step="1" value="${s.conduitDia ?? ''}" aria-label="Диаметър на гофрето на участък ${i + 1}"> мм` : ''}</span>`).join('')}</div>
      <p class="small muted">Участъкът е частта от Трасето между две точки. Къде е положен и дали е в тръба дават начина на полагане, а I_Z на Кабела е по най-лошия Участък. Диаметърът на гофрето се въвежда ръчно, по желание.</p>
      <p class="small muted">Точките на маркирания кабел се влачат: по стена остават на стената, по тавана се местят свободно. Дължината включва вертикалните спускания.</p>`;
    $('pName').onchange = (e) => { pushHistory(); c.name = val(e); commit(); };
    $('pKind').onchange = (e) => { pushHistory(); c.kind = val(e).trim() || c.kind; commit(); };
    $('pCores').onchange = (e) => { pushHistory(); c.cores = Number(val(e)); commit(); };
    // the colour goes with the сечение, unless it was set by hand
    $('pSection').onchange = (e) => { pushHistory(); const was = sectionColour(c.section); c.section = Number(val(e)); if (c.color === was) c.color = sectionColour(c.section); commit(); };
    $('pColor').onchange = (e) => { pushHistory(); c.color = val(e); commit(); };
    $('pCirc').onchange = (e) => { pushHistory(); c.circuitId = val(e) || null; commit(); };
    $('pAllHBtn').onclick = () => { const v = numIn($<HTMLInputElement>('pAllH').value); if (isNaN(v)) return; pushHistory(); c.points.forEach((p) => { if (p.kind === 'wall') p.z = clamp(v / 100, 0, ceilH(S)); }); commit(); };
    $('pRev').onclick = () => { pushHistory(); reversePoints(c); commit(); };
    const bindSegmentField = (cls: string, fn: (i: number, x: HTMLInputElement) => void) => el.querySelectorAll<HTMLInputElement>('.' + cls).forEach((x) => x.onchange = () => { pushHistory(); fn(+x.dataset.seg!, x); commit(); });
    bindSegmentField('segPlace', (i, x) => setSegment(c, i, { place: LayingPlaceSchema.parse(x.value) }));
    bindSegmentField('segConduit', (i, x) => setSegment(c, i, { conduit: x.checked }));
    bindSegmentField('segDia', (i, x) => { const v = numIn(x.value); setSegment(c, i, { conduitDia: v > 0 ? v : undefined }); });
    $('pDel').onclick = deleteSelected;
    el.querySelectorAll<HTMLInputElement>('.ptz').forEach((inp) => inp.onchange = (e) => {
      pushHistory(); const p = c.points[+(e.target as HTMLInputElement).dataset.i!]!; if (p.kind === 'wall') p.z = clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)); commit();
    });
  }
}

/** „Към Конструкция“: beside what of the Конструкция is only read outside its mode (§8 т. 2). */
const toConstruction = '<button data-to-construction title="Режим „Конструкция“, в който Конструкцията се променя">Към Конструкция</button>';
function bindToConstruction(el: HTMLElement): void {
  el.querySelectorAll<HTMLButtonElement>('[data-to-construction]').forEach((b) => b.onclick = () => setMode('construction'));
}

const HOST_LABEL = { beam: 'Греда', column: 'Колона', wall: 'стена' } as const;
/**
 * The properties of a Греда, a Колона or an Отвор (§8 т. 4): changed with numbers in „Конструкция“,
 * only read elsewhere, with „Към Конструкция“.
 */
function renderStructure(kind: 'beam' | 'column' | 'hole', id: string): void {
  const S = app.S, el = $('tab-props'), edit = structureEditableIn(app.mode) && !app.readOnly;
  const dis = edit ? '' : 'disabled';
  /** A number field in cm (`k` 100) or as it is (`k` 1). */
  const numF = (fid: string, label: string, v: number, unit: string, k = 100, step = 1) => `<label for="${fid}">${label}</label><div><input type="number" id="${fid}" step="${step}" value="${Math.round(v * k * 100) / 100}" ${dis}> ${unit}</div>`;
  const onNum = (fid: string, set: (v: number) => void, k = 100) => { const i = document.getElementById(fid) as HTMLInputElement | null; if (i) i.onchange = () => { const v = numIn(i.value); if (isNaN(v) || !structureEditable()) { renderSide(); return; } pushHistory(); set(v / k); commit(); }; };
  let html = '', bind = () => {};
  if (kind === 'beam') {
    const b = S.beams.find((o) => o.id === id)!;
    html = `<h3>Греда</h3><div class="props"><label for="pName">Име</label><input type="text" id="pName" value="${esc(b.name)}" ${dis}>
      <label>Дължина</label><div class="num">${fmt(Math.hypot(b.x2 - b.x1, b.y2 - b.y1))} м</div>
      ${numF('pW', 'Ширина', b.w, 'см')}${numF('pDepth', 'Под тавана', b.depth, 'см')}${numF('pOff', 'Изместване', b.off, 'см')}
      ${numF('pX1', 'Начало x', b.x1, 'м', 1, 0.05)}${numF('pY1', 'Начало y', b.y1, 'м', 1, 0.05)}${numF('pX2', 'Край x', b.x2, 'м', 1, 0.05)}${numF('pY2', 'Край y', b.y2, 'м', 1, 0.05)}`;
    bind = () => {
      onNum('pW', (v) => { b.w = Math.max(0.05, v); }); onNum('pDepth', (v) => { b.depth = clamp(v, 0.05, ceilH(S)); }); onNum('pOff', (v) => { b.off = v; });
      onNum('pX1', (v) => { b.x1 = v; }, 1); onNum('pY1', (v) => { b.y1 = v; }, 1); onNum('pX2', (v) => { b.x2 = v; }, 1); onNum('pY2', (v) => { b.y2 = v; }, 1);
    };
  } else if (kind === 'column') {
    const c = S.columns.find((o) => o.id === id)!;
    html = `<h3>Колона</h3><div class="props"><label for="pName">Име</label><input type="text" id="pName" value="${esc(c.name)}" ${dis}>
      ${numF('pW', 'Ширина', c.w, 'см')}${numF('pD', 'Дълбочина', c.d, 'см')}
      ${numF('pX', 'Център x', c.x, 'м', 1, 0.05)}${numF('pY', 'Център y', c.y, 'м', 1, 0.05)}${numF('pA', 'Завъртане', c.a * 180 / Math.PI, '°', 1, 5)}
      <label>Височина</label><div class="muted">от пода до тавана</div>`;
    bind = () => {
      onNum('pW', (v) => { c.w = Math.max(0.05, v); }); onNum('pD', (v) => { c.d = Math.max(0.05, v); });
      onNum('pX', (v) => { c.x = v; }, 1); onNum('pY', (v) => { c.y = v; }, 1); onNum('pA', (v) => { c.a = v * Math.PI / 180; }, 1);
    };
  } else {
    const o = S.holes.find((x) => x.id === id)!;
    const host = o.host === 'beam' ? S.beams.find((x) => x.id === o.hostId)?.name : o.host === 'column' ? S.columns.find((x) => x.id === o.hostId)?.name : wallById(S, o.hostId)?.name;
    html = `<h3>Отвор</h3><div class="props"><label for="pName">Име</label><input type="text" id="pName" value="${esc(o.name)}" ${dis}>
      <label>В</label><div>${HOST_LABEL[o.host]} ${esc(host ?? '?')}</div>
      ${numF('pDia', 'Диаметър', o.dia, 'мм', 1000, 5)}${numF('pZ', 'Височина', o.z, 'см от пода', 100, 5)}${numF('pT', 'Място', o.t, '% по дължината', 100, 1)}
      <label for="pStatus">Състояние</label><select id="pStatus" ${dis}><option value="existing" ${o.status === 'existing' ? 'selected' : ''}>съществуващ</option><option value="permitted" ${o.status === 'permitted' ? 'selected' : ''}>разрешен</option></select>
      ${o.status === 'permitted' ? `<label for="pReason">Причина</label><textarea id="pReason" rows="2" placeholder="Задължителна: кой и как е съгласувал Отвора" ${dis}>${esc(o.reason)}</textarea>` : ''}`;
    bind = () => {
      onNum('pDia', (v) => { o.dia = Math.max(0.005, v); }, 1000); onNum('pZ', (v) => { o.z = clamp(v, 0, ceilH(S)); }); onNum('pT', (v) => { o.t = clamp(v, 0, 1); });
      const st = $<HTMLSelectElement>('pStatus');
      st.onchange = () => {
        if (!structureEditable()) { renderSide(); return; }
        // a разрешен Отвор has a reason (§8, §9 т. 6): it is asked for before the change is kept
        if (st.value === 'permitted' && !o.reason.trim()) { const r = window.prompt('Причина за разрешения Отвор (задължителна):', ''); if (!r?.trim()) { toast('Разрешеният Отвор иска причина'); renderSide(); return; } pushHistory(); o.reason = r.trim(); o.status = 'permitted'; commit(); return; }
        pushHistory(); o.status = st.value === 'permitted' ? 'permitted' : 'existing'; commit();
      };
      const rs = document.getElementById('pReason') as HTMLTextAreaElement | null;
      if (rs) rs.onchange = () => { if (!structureEditable()) { renderSide(); return; } if (!rs.value.trim()) { toast('Разрешеният Отвор иска причина'); renderSide(); return; } pushHistory(); o.reason = rs.value.trim(); commit(); };
    };
  }
  el.innerHTML = html + `<div class="full row">${edit ? '<button id="pDel" class="danger">Изтрий</button>' : toConstruction}</div></div>
    <p class="small muted">${edit ? (kind === 'hole' ? 'Кабел през Отвор не дава Пробив. Разрешеният Отвор има причина, която излиза в документацията.' : 'В Плана маркираната ' + (kind === 'beam' ? 'Греда се променя с дръжките на краищата си.' : 'Колона се мести с влачене и се оразмерява с ъглите си.')) : 'Конструкцията тук е само за четене. Променя се в режим „Конструкция“.'}</p>`;
  const nameIn = $<HTMLInputElement>('pName');
  nameIn.onchange = () => { if (!structureEditable()) { renderSide(); return; } pushHistory(); const o = kind === 'beam' ? S.beams.find((x) => x.id === id) : kind === 'column' ? S.columns.find((x) => x.id === id) : S.holes.find((x) => x.id === id); if (o) o.name = nameIn.value; commit(); };
  bind();
  document.getElementById('pDel')?.addEventListener('click', deleteSelected);
  bindToConstruction(el);
}

/** IP of a Рамка or a лампа: the choices of §7 т. 2, and the one it has if it is another. */
const IP_CHOICES = ['IP20', 'IP44'];
function ipSelect(ip: string): string {
  const ips = IP_CHOICES.includes(ip) ? IP_CHOICES : [...IP_CHOICES, ip];
  return `<label for="pIp">IP</label><select id="pIp">${ips.map((v) => `<option ${v === ip ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
}
const SOCKET_KINDS: Record<string, string> = { schuko: 'шуко с капачета', 'schuko-ip44': 'шуко IP44', usb: 'USB' };

/** The properties of a Рамка: IP, orientation and the editor of its Модули with the places 1–5 (§7 т. 1). */
function frameProps(d: Frame): string {
  const used = d.slots - freeSlots(d);
  const cells = slotCells(d).map((c, i) => {
    const n = i + 1;
    if (c.kind === 'none') return `<button class="slot none" data-slots="${n}" title="Направи Рамката с ${n} места" aria-label="Място ${n} е извън Рамката: направи я с ${n} места">${n}</button>`;
    if (c.kind === 'free') return `<span class="slot free" title="Място ${n}: свободно">${n}</span>`;
    const m = d.modules[c.index]!;
    return `<span class="slot ${m.kind}${c.first ? '' : ' cont'}" title="Място ${n}: ${esc(moduleLabel(m))}">${n}</span>`;
  }).join('');
  const rows = d.modules.map((m, i) => `<div class="modrow"><span>${i + 1}. ${m.kind === 'socket' ? 'Гнездо' : 'Ключ'}</span>
    ${m.kind === 'socket'
      ? `<select data-sock="${i}" aria-label="Вид на гнездо ${i + 1}">${SocketKindSchema.options.map((v) => `<option value="${v}" ${v === m.socket ? 'selected' : ''}>${SOCKET_KINDS[v]}</option>`).join('')}</select>`
      : `<select data-keys="${i}" aria-label="Клавиши на ключ ${i + 1}"><option value="1" ${m.keys.length === 1 ? 'selected' : ''}>1 Клавиш</option><option value="2" ${m.keys.length === 2 ? 'selected' : ''}>2 Клавиша</option></select>`}
    <button data-rm="${i}" class="danger" aria-label="Махни Модул ${i + 1}">✕</button></div>`).join('');
  const full = freeSlots(d) < 1;
  return `${ipSelect(d.ip)}
    <label for="pOrient">Ориентация</label><select id="pOrient"><option value="h" ${d.orient === 'h' ? 'selected' : ''}>хоризонтална</option><option value="v" ${d.orient === 'v' ? 'selected' : ''}>вертикална</option></select>
    <label for="pSlots">Места</label><select id="pSlots">${Array.from({ length: FRAME_SLOTS_MAX }, (_, i) => i + 1).map((n) => `<option ${n === d.slots ? 'selected' : ''} ${n < Math.max(1, used) ? 'disabled' : ''}>${n}</option>`).join('')}</select>
    <div class="full"><h4>Модули</h4><div class="slots" role="group" aria-label="Местата на Рамката">${cells}</div>
    ${rows || '<p class="small muted">Рамката е празна.</p>'}
    <div class="row"><button id="pAddSock" ${full ? 'disabled' : ''}>+ Гнездо</button><button id="pAddSw" ${full ? 'disabled' : ''}>+ Ключ</button>${full ? '<span class="small muted">Няма свободно място</span>' : ''}</div></div>`;
}
function bindFrameProps(el: HTMLElement, d: Frame): void {
  // a ключ taken out takes its Клавиши: a група left with nothing goes, and the active Клавиш of this Рамка is let go,
  // as it is kept by the place of its Модул
  const change = (fn: () => unknown) => {
    if (!editable()) return;
    pushHistory(); if (fn() === false) toast('Модулите не се побират в толкова места'); pruneGroups(app.S);
    if (app.litKey?.frameId === d.id) app.litKey = null;
    commit();
  };
  $('pIp').onchange = (e) => change(() => { d.ip = val(e); });
  $('pOrient').onchange = (e) => change(() => { d.orient = val(e) === 'v' ? 'v' : 'h'; });
  $('pSlots').onchange = (e) => change(() => setSlots(d, Number(val(e))));
  $('pAddSock').onclick = () => change(() => addModule(d, 'socket'));
  $('pAddSw').onclick = () => change(() => addModule(d, 'switch'));
  el.querySelectorAll<HTMLElement>('[data-slots]').forEach((b) => b.onclick = () => change(() => setSlots(d, Number(b.dataset.slots))));
  el.querySelectorAll<HTMLElement>('[data-rm]').forEach((b) => b.onclick = () => change(() => removeModule(d, Number(b.dataset.rm))));
  el.querySelectorAll<HTMLSelectElement>('[data-sock]').forEach((s) => s.onchange = () => change(() => {
    const m = d.modules[Number(s.dataset.sock)]; if (m?.kind === 'socket') m.socket = SocketKindSchema.parse(s.value);
  }));
  el.querySelectorAll<HTMLSelectElement>('[data-keys]').forEach((s) => s.onchange = () => change(() => {
    const m = d.modules[Number(s.dataset.keys)]; if (m) setKeys(m, s.value === '2' ? 2 : 1);
  }));
}

/** The properties of a Стая: its name, its Вид (§7 т. 6) and the additional bonding (§5). The polygon comes with the layout. */
function renderRoom(r: Room): void {
  const S = app.S, el = $('tab-props');
  el.innerHTML = `<h3>Стая</h3><div class="props">
    <label for="pName">Име</label><input type="text" id="pName" value="${esc(r.name)}" placeholder="${esc(roomName(S, r))}">
    <label for="pKind">Вид</label><select id="pKind"><option value="" ${r.kind ? '' : 'selected'}>без вид (жилищна)</option>${RoomKindSchema.options.map((k) => `<option value="${k}" ${k === r.kind ? 'selected' : ''}>${ROOM_KINDS[k]}</option>`).join('')}</select>
    <label for="pBond">Изравняване</label><label class="small"><input type="checkbox" id="pBond" ${r.bonding ? 'checked' : ''}> допълнително изравняване на потенциалите</label>
    ${r.area ? `<label>Площ</label><div class="num">${fmt(r.area)} м²</div>` : ''}</div>
    <p class="small muted">Видът решава подразбиранията и Проверките за устройствата в Стаята: гнездо и лампа в баня например са IP44. Стая без вид се смята за жилищна и дава Предупреждение Л7. Баня без допълнително изравняване на потенциалите дава Грешка Б6.</p>`;
  $('pName').onchange = (e) => { pushHistory(); r.name = val(e).trim(); commit(); };
  $('pKind').onchange = (e) => { pushHistory(); const v = val(e); r.kind = v ? RoomKindSchema.parse(v) : null; commit(); };
  $('pBond').onchange = (e) => { pushHistory(); r.bonding = (e.target as HTMLInputElement).checked; commit(); };
}

function renderList(): void {
  const S = app.S;
  const el = $('tab-list'); const shown = projectShown(S); const tot = shown.total;
  const selIs = (k: SelKind, id: string) => app.sel && app.sel.kind === k && app.sel.id === id ? 'sel' : '';
  el.innerHTML = `<h3>Кабели по тип</h3>
    <table class="list"><tr><th>Тип</th><th class="num">м</th><th class="num">+${CABLE_RESERVE * 100} %</th></tr>
    ${shown.byType.map(([k, L]) => { const c = S.cables.find((x) => cableTypeLabel(x) === k); return `<tr><td><span class="swatch" style="background:${sectionColour(c?.section ?? 0)}"></span>${esc(k)}</td>${calcCell('type:' + k, L.length)}${calcCell('type+:' + k, L.withReserve)}</tr>${calcDetail(3, [['type:' + k, L.length], ['type+:' + k, L.withReserve]])}`; }).join('')}
    <tr><td><b>Общо</b></td>${calcCell('all', tot.length, true)}${calcCell('all+', tot.withReserve, true)}</tr>${calcDetail(3, [['all', tot.length], ['all+', tot.withReserve]])}</table>
    <h3 class="sec">Кабели</h3>
    <table class="list"><tr><th>Име</th><th>Трасе</th><th class="num">м</th></tr>
    ${shown.cables.map(([c, L]) => { const a = c.points[0]!, b = c.points[c.points.length - 1]!; const n = (p: CablePoint) => p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : '<span class="pill warn">отв.</span>'; return `<tr data-sel="cable:${c.id}" class="${selIs('cable', c.id)}"><td><span class="swatch" style="background:${c.color}"></span>${esc(c.name)}</td><td>${n(a)} → ${n(b)}</td>${calcCell('len:' + c.id, L.length)}</tr>${calcDetail(3, [['len:' + c.id, L.length]])}`; }).join('') || '<tr><td colspan="3" class="muted">Няма кабели</td></tr>'}</table>
    <h3 class="sec">Елементи</h3>
    <table class="list"><tr><th>Име</th><th>Вид</th><th>Място</th><th class="num">h см</th></tr>
    ${S.devices.map((d) => { const p = devPos(S, d); const w = d.wallId ? wallById(S, d.wallId) : null; return `<tr data-sel="device:${d.id}" class="${selIs('device', d.id)}"><td>${esc(d.name)}</td><td>${esc(deviceLabel(d))}</td><td>${w ? esc(w.name) : 'таван'}</td><td class="num">${cm(p.z)}</td></tr>`; }).join('') || '<tr><td colspan="4" class="muted">Няма елементи</td></tr>'}</table>`;
  el.querySelectorAll<HTMLElement>('[data-sel]').forEach((tr) => tr.onclick = () => { const [k, id] = tr.dataset.sel!.split(':') as [SelKind, string]; app.sel = { kind: k, id }; showTab('props'); commit(); });
}
export function showTab(name: string): void {
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
  ['props', 'boards', 'groups', 'checks', 'list', 'help'].forEach((t) => $('tab-' + t).hidden = t !== name);
}
/** The tab the side panel shows now. */
export const currentTab = (): string => document.querySelector<HTMLElement>('.tabs button.on')?.dataset.tab ?? 'props';
export function closeSide(): void { $('side').classList.remove('open'); }
export function initPanel(): void {
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab!));
  $('btnSide').onclick = () => { $('side').classList.toggle('open'); };
  $('btnSideClose').onclick = closeSide;
}

/** The Доклад от вноса (§14 т. 18): where the layout came from and what did not come in. */
function reportHtml(r: ImportReport): string {
  return `<h3 class="sec">Доклад от вноса</h3><p class="small muted">${esc(r.file)}, ${esc(fmtDate(r.at))}</p>
    ${r.rows.length ? `<ul class="small">${r.rows.map(reportRowHtml).join('')}</ul>` : '<p class="small muted">Всички врати и прозорци са закачени към стени.</p>'}`;
}
