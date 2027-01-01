// Side panel (bottom sheet on phones): properties, Проверки, list with cable totals, Разгъвка of a wall.
import { FRAME_SLOTS_MAX, num, outerDia, LAYING_PLACES, mm2, PointLampKindSchema, LayingPlaceSchema, type LayingPlace, RoomKindSchema, SECTIONS, SocketKindSchema, WallMaterialSchema, type Cable, type CablePoint, type Frame, type ImportReport, type Module, type Project, type Room, type Strip, type Wall } from '@electro/shared';
import { cableTypeLabel, IP_CHOICES, LAMP_KINDS, ROOM_KINDS, sectionColour, WALL_MATERIALS, WALL_T } from '@electro/shared/constants.ts';
import { changeDevice, moveDevice, setLampKind } from '@electro/shared/devices.ts';
import { addModule, deviceLabel, freeSlots, moduleLabel, moveModule, needsCable, removeModule, setKeys, setSlots, slotCells } from '@electro/shared/frames.ts';
import { faceLabel, frameOf, otherFace, renderElevation, type Face } from '@electro/shared/elevation.ts';
import { backOnSheet } from './elevSheet.ts';
import { bindExplanations, calcCell, calcDetail, calcRow, explainedRow } from './explanation.ts';
import { cableById, devById, devPos, deviceCables, isNiche, isStrip, ptPos, roomById, roomName, wallById, wallLen, ceilH } from '@electro/shared/geometry.ts';
import { openGuide } from './guide/view.ts';
import { addRoomCeiling, commit, deleteSelected, editable, geometryEditable, layoutEditable, markOnWall, pushHistory, setMaterial, structureEditable } from './model.ts';
import { boxInCavity, effectivePlace, effectiveSegments, insulated, segmentCavity, type Cavity } from '@electro/shared/cavityChecks.ts';
import { ceilingArea, dragLiningEnd, dragZoneEdge, MIN } from '@electro/shared/cavity.ts';
import { NICHE_GAP_MAX, NICHE_GAP_MIN, nicheCeiling } from '@electro/shared/niche.ts';
import { flipStrip, STRIP_MOUNTS, stripMount } from '@electro/shared/strips.ts';
import { stripExplained } from '@electro/shared/explained.ts';
import { isStructureKind, structureEditableIn } from '@electro/shared/structure.ts';
import { fmtDate, originText } from './origin.ts';
import { bindReview, reviewHtml } from './proposal.ts';
import { changesHtml, oldFileNoteHtml, originWarningHtml, reportRowHtml, reportRowLive, rowTarget } from './report.ts';
import { acceptSuggestion, declineSuggestion } from './suggest.ts';
import { askReimport, detachSh3d, undoImport } from './sh3dDialog.ts';
import { app, geometryOff } from './state.ts';
import { noteSelection, setSheet } from './layout.ts';
import { unfoldSide } from './sideWidth.ts';
import { fieldOnPhone } from './phone.ts';
import { C, readColors } from './theme.ts';
import { focusSel, openElevation, rebuild, render, setMode, setView, toast, turnWall, updateUI } from './ui.ts';
import { center2D } from './view2d.ts';
import { clamp, cm, fmt } from '@electro/shared/util.ts';
import { $, esc, numIn } from './util.ts';
import { cableExplained, holeExplained } from '@electro/shared/explained.ts';
import { projectShown } from '@electro/shared/shown.ts';
import { bindUnresolved, unresolvedControl } from './unresolvedPanel.ts';
import { renderChecks } from './checksPanel.ts';
import { renderBom } from './bomPanel.ts';
import type { SelKind } from '@electro/shared/validate.ts';
import { bindNodeProps, bindPanelProps, cableCircuitSelect, deviceCircuitRow, nodePropsHtml, panelPropsHtml, renderBoards } from './boardsPanel.ts';
import { breakerById, circuitById } from '@electro/shared/circuits.ts';
import { wrappedHint } from '@electro/shared/rating.ts';
import { changeCable } from '@electro/shared/cables.ts';
import { cableSegments, reversePoints, setSegment } from '@electro/shared/segments.ts';
import { permitHole } from '@electro/shared/holes.ts';
import { DRILL_DIA, holeCables, obstacleName, segmentCrossings, type Crossing } from '@electro/shared/obstacles.ts';
import { applianceRows, appliancesOverview, bindApplianceRows, bindAppliancesOverview } from './appliancesPanel.ts';
import { bindGroupProps, bindKeyGroups, bindLampGroup, groupPropsHtml, keyGroupRows, lampGroupRow, renderGroups } from './groupsPanel.ts';
import { groupById, hasKeys, pruneGroups } from '@electro/shared/lighting.ts';
import { bindWorking, workingHtml } from './working.ts';

/** The Лице in the small Разгъвка: that of the big one when they are of the same wall. */
const smallSide = (w: Wall): Face => (app.elev.wallId === w.id ? app.elev.side : app.smallElev?.wallId === w.id ? app.smallElev.side : 1);
/** The small Разгъвка under a wall's properties: only for a look, a click opens the big one (§9 т. 2). */
function drawElevationPreview(box: HTMLElement, w: Wall): void {
  readColors();
  const f = frameOf(app.S, w.id, smallSide(w)); if (!f) return;
  const cw = box.clientWidth || 280, pad = 28;
  const s = Math.max(1, Math.min((cw - pad * 2) / Math.max(f.L, 0.1), (260 - pad * 2) / f.H)), ch = Math.round(f.H * s + pad * 2);
  box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" aria-hidden="true">${renderElevation({
    S: app.S, wallId: w.id, side: f.side, back: backOnSheet(), view: { s, ox: (cw - f.L * s) / 2, oy: pad }, W: cw, H: ch, colors: C,
    sel: app.sel, draft: null, snap: null, showGrid: true, showLabels: true, byFinger: false, draftColor: '', handle: geometryOff() ? 0 : undefined, byCircuit: app.planColor === 'circuit',
  })}</svg>`;
}

const val = (e: Event) => (e.target as HTMLInputElement).value;

export function renderSide(): void {
  renderProps(); bindUnresolved($('tab-props')); if (app.readOnly) lockProps(); renderList(); renderChecks(); renderBom(); renderBoards(); renderGroups();
  for (const tab of ['props', 'list', 'groups']) bindExplanations($('tab-' + tab), (place) => openGuide(place, tab));
  noteSelection();
}
/** An Изтрит Проект or a Предложена промяна is only read: its properties are shown, and nothing in them takes a change. */
function lockProps(): void {
  // ⓘ only unfolds an Обяснение and an object of a Предложена промяна is only shown, so they stay on
  $('tab-props').querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button:not([data-explain]):not([data-look])').forEach((el) => { el.disabled = true; });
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
  if (sel && sel.kind === 'ceiling' && !S.ceilings.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (sel && sel.kind === 'lining' && !S.linings.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (sel && sel.kind === 'zone' && !S.zones.some((o) => o.id === sel!.id)) sel = app.sel = null;
  if (!sel && app.review) { el.innerHTML = reviewHtml(app.review); bindReview(el); return; }
  if (!sel) {
    const tot = projectShown(S).total;
    el.innerHTML = `<h3>Проект</h3>
      <div class="props"><label>Стени</label><div class="num">${S.layout.walls.length}</div><label>Елементи</label><div class="num">${S.devices.length}</div><label>Кабели</label><div class="num">${S.cables.length}</div>
      ${calcRow('total', 'Общо кабел', tot.length)}<label>Таван</label><div class="num">${cm(ceilH(S))} см</div>
      ${S.origin ? `<label>Произход</label><div class="small">${esc(originText(S.origin, app.projects))}</div>` : ''}
      ${workingHtml(S)}
      ${S.layout.rooms.length ? `<label>Стаи</label><div>${S.layout.rooms.map((r) => `<button class="pill${r.kind ? '' : ' warn'}" data-room="${esc(r.id)}" title="${r.kind ? esc(ROOM_KINDS[r.kind]) : 'без вид'}">${esc(roomName(S, r))}</button>`).join(' ')}</div>` : ''}
      ${appliancesOverview()}</div>
      ${sh3dHtml(S)}
      ${S.report ? reportHtml(S, S.report) : ''}
      <h3 class="sec">Как да започнете</h3>
      <p class="small muted">Маркирайте стена, елемент, кабел или Стая (в Плана), за да видите и промените свойствата му. Изберете инструмент от лентата и кликнете в 3D сцената, за да чертаете. Разделът „Проверки“ показва какво не е наред, а „Списък“ показва метража.</p>`;
    el.querySelectorAll<HTMLElement>('[data-room]').forEach((b) => b.onclick = () => { app.sel = { kind: 'room', id: b.dataset.room! }; commit(); });
    bindAppliancesOverview(el);
    bindSh3d(el);
    bindWorking(el, renderSide);
    return;
  }
  if (sel.kind === 'room') { renderRoom(roomById(S, sel.id)!); return; }
  if (sel.kind === 'breaker' || sel.kind === 'circuit') { const node = { kind: sel.kind, id: sel.id }; el.innerHTML = nodePropsHtml(node); bindNodeProps(el, node); return; }
  if (sel.kind === 'group') { el.innerHTML = groupPropsHtml(sel.id); bindGroupProps(el, sel.id); return; }
  if (sel.kind === 'ceiling' || sel.kind === 'lining' || sel.kind === 'zone') { renderCavity(sel.kind, sel.id); return; }
  if (isStructureKind(sel.kind)) { renderStructure(sel.kind, sel.id); return; }
  if (sel.kind === 'wall') {
    const w = wallById(S, sel.id)!; const devs = S.devices.filter((d) => d.wallId === w.id);
    el.innerHTML = `<h3>Стена</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(w.name)}">
      <label>Дължина</label><div class="num">${fmt(wallLen(w))} м</div>
      <label for="pTh">Дебелина</label><div><input type="number" id="pTh" step="1" min="5" max="60" value="${cm(w.th || WALL_T)}" ${placeOff('wall', 'th')}${S.sh3d ? ' disabled title="Идва от Sweet Home 3D"' : ''}> см</div>
      <label for="pMat">Материал</label><div class="row"><select id="pMat" ${structureEditableIn(app.mode) ? '' : 'disabled'}>${WallMaterialSchema.options.map((m) => `<option value="${m}" ${m === w.material ? 'selected' : ''}>${WALL_MATERIALS[m]}</option>`).join('')}</select>${structureEditableIn(app.mode) ? '' : toConstruction}</div>
      ${structureEditableIn(app.mode) ? `<label class="geom">Конструкция</label><div class="row geom"><button id="pMarkBeam" title="Греда по оста на стената, колкото нея">Отбележи греда</button><button id="pMarkColumn" title="Колона колкото стената в плана">Отбележи колона</button></div>` : ''}
      <label>Врати</label><div class="num">${S.layout.doors.filter((o) => o.wallId === w.id).length}</div>
      <label>Елементи</label><div>${devs.length ? devs.map((d) => `<span class="pill">${esc(d.name)}</span>`).join(' ') : '<span class="muted">няма</span>'}</div>
      ${S.sh3d ? '<p class="full small muted">Стената идва от Sweet Home 3D: мести се, сменя и изтрива там, а тук идва с „Повторен внос“.</p>' : '<div class="full row"><button id="pDel" class="danger geom">Изтрий стената</button></div>'}</div>
      <h4>Разгъвка</h4><div class="row elevturn"><button id="elevMiniFlip" data-look title="Завърти стената и я виж от другото ѝ Лице">⟲ Завърти</button><span class="muted">${esc(faceLabel(S, frameOf(S, w.id, smallSide(w))!))}</span></div><button id="elevMini" class="elevmini" title="Отвори голямата Разгъвка" aria-label="Отвори голямата Разгъвка на стената"></button>
      <p class="small muted">Кликнете върху Разгъвката, за да я отворите на цял екран и да чертаете в нея. Пунктир: кабелът напуска стената към тавана или към друга стена. Височините са в см от пода. Краищата на маркираната стена се влачат.</p>`;
    $('pName').onchange = (e) => { pushHistory(); w.name = val(e); commit(); };
    $('pTh').onchange = (e) => { if (!placeEditable('wall', 'th') || !layoutEditable()) return; pushHistory(); w.th = Math.max(.05, (numIn(val(e)) || 12) / 100); commit(); };
    $('pMat').onchange = (e) => setMaterial(w, WallMaterialSchema.parse(val(e)));
    bindToConstruction(el);
    document.getElementById('pMarkBeam')?.addEventListener('click', () => markOnWall(w, 'beam'));
    document.getElementById('pMarkColumn')?.addEventListener('click', () => markOnWall(w, 'column'));
    document.getElementById('pDel')?.addEventListener('click', deleteSelected);
    $('elevMini').onclick = () => { closeSide(); openElevation(w.id, smallSide(w)); };
    $('elevMiniFlip').onclick = () => {
      if (app.elev.wallId === w.id) turnWall(); else { app.smallElev = { wallId: w.id, side: otherFace(smallSide(w)) }; renderSide(); }
      document.getElementById('elevMiniFlip')?.focus();
    };
    requestAnimationFrame(() => { const b = document.getElementById('elevMini'); if (b) drawElevationPreview(b, w); });
    return;
  }
  if (sel.kind === 'device') {
    const d = devById(S, sel.id)!; const p = devPos(S, d); const w = d.wallId ? wallById(S, d.wallId) : null; const cabs = deviceCables(S, d);
    el.innerHTML = `<h3>${esc(deviceLabel(d))}</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(d.name)}">
      <label>Място</label><div>${w ? 'стена ' + esc(w.name) : 'таван'}</div>
      ${w ? `<label for="pZ">Височина</label><div><input type="number" id="pZ" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(p.z)}" ${placeOff('device', 'z')}> см от пода</div>
      <label for="pT">По стената</label><div><input type="number" id="pT" step="0.05" min="0" max="${fmt(wallLen(w))}" value="${(d.t! * wallLen(w)).toFixed(2)}" ${placeOff('device', 't')}> м от началото</div>
      <label>Лице</label><div><button id="pFlip" ${placeOff('device', 'side')}>Обърни към другата страна</button></div>`
      : `<label>${isStrip(d) ? 'Захранен край' : 'Позиция'}</label><div class="num">${fmt(p.x)} ; ${fmt(p.y)} м${isStrip(d) ? ` <button id="pFed" title="Захранва лентата от другия край; Кабелът го следва" ${placeOff('device', 'fed')}>Обърни</button>` : ''}</div>`}
      ${(d.type === 'box' || d.type === 'outlet') && w ? `<label class="geom">Монтаж</label><div class="geom"><button id="pToCeil">Премести на тавана</button></div>` : ''}
      ${isStrip(d) ? stripRows(d) + ipSelect(d.ip) + lampGroupRow(d) : d.type === 'light' ? `<label for="pLamp">Вид</label><select id="pLamp">${PointLampKindSchema.options.map((k) => `<option value="${k}" ${k === d.kind ? 'selected' : ''}>${LAMP_KINDS[k].label}</option>`).join('')}</select><label for="pPow">Мощност</label><div><input type="number" id="pPow" step="1" min="0" value="${d.power}"> W</div>${ipSelect(d.ip)}${lampGroupRow(d)}` : ''}
      ${d.type === 'frame' ? frameProps(d) + (hasKeys(d) ? keyGroupRows(d) : '') : ''}
      ${d.type === 'outlet' ? ipSelect(d.ip) + lampGroupRow(d) : ''}
      ${applianceRows(d)}
      ${d.type === 'box' ? boxAccessRow(d.access ?? false, boxInCavity(S, d)) : ''}
      ${d.type === 'panel' ? panelPropsHtml(d) : ''}
      ${deviceCircuitRow(d)}
      <label>Кабели</label><div>${cabs.length ? cabs.map((c) => `<span class="pill" style="border-color:${c.color}">${esc(c.name)}</span>`).join(' ') : `<span class="${needsCable(d) ? 'pill warn' : 'muted'}">няма</span>`}</div>
      <div class="full row"><button id="pCable" class="primary geom">Нов кабел от тук</button><button id="pDel" class="danger geom">Изтрий</button></div></div>
      <p class="small muted">${isNiche(d) ? 'Лентата е скрита в процепа до стената и следва Окачения таван. В Плана краищата ѝ се местят с дръжките по края на тавана, а цялата лента – с влачене по линията. Кабелът следва захранения край, а с Ctrl (⌘) останалите му точки не мърдат.' : isStrip(d) ? 'В Плана краищата и чупките на лентата се местят с дръжките, а цялата лента – с влачене по линията. Кабелът следва захранения край, а с Ctrl (⌘) останалите му точки не мърдат.' : 'Маркиран елемент се мести с влачене. Закачените кабели го следват, а с Ctrl (⌘) остават на място.'}</p>`;
    $('pName').onchange = (e) => { pushHistory(); changeDevice(d, { name: val(e) }); commit(); };
    if (w) {
      $('pZ').onchange = (e) => { if (!placeEditable('device', 'z')) return; pushHistory(); changeDevice(d, { z: clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)) }); commit(); };
      $('pT').onchange = (e) => { if (!placeEditable('device', 't')) return; pushHistory(); changeDevice(d, { t: clamp((numIn(val(e)) || 0) / wallLen(w), 0, 1) }); commit(); };
      $('pFlip').onclick = () => { if (!placeEditable('device', 'side')) return; pushHistory(); changeDevice(d, { side: -(d.side || 1) }); commit(); };
    }
    if (d.type === 'light') {
      if (isStrip(d)) {
        $('pFed').onclick = () => { if (!placeEditable('device', 'fed')) return; pushHistory(); flipStrip(d); commit(); };
        if (isNiche(d)) $('pGap').onchange = (e) => { if (!placeEditable('device', 'gap')) return; const v = numIn(val(e)); if (!(v > 0)) { renderSide(); return; } pushHistory(); changeDevice(d, { gap: v / 100 }); commit(); };
        $('pPerM').onchange = (e) => { pushHistory(); changeDevice(d, { wattsPerMetre: Math.max(0, numIn(val(e)) || 0) }); commit(); };
        $('pDriver').onchange = (e) => { pushHistory(); changeDevice(d, { driverPlace: val(e) }); commit(); };
      } else {
        $('pLamp').onchange = (e) => { pushHistory(); setLampKind(S, d, PointLampKindSchema.parse(val(e))); commit(); };
        $('pPow').onchange = (e) => { pushHistory(); changeDevice(d, { power: Math.max(0, numIn(val(e)) || 0) }); commit(); };
      }
      $('pIp').onchange = (e) => { pushHistory(); changeDevice(d, { ip: val(e) }); commit(); };
      bindLampGroup(el, d);
    }
    if (d.type === 'frame') { bindFrameProps(el, d); bindKeyGroups(el, d); }
    if (d.type === 'outlet') { $('pIp').onchange = (e) => { pushHistory(); changeDevice(d, { ip: val(e) }); commit(); }; bindLampGroup(el, d); }
    bindApplianceRows(el, d);
    if ((d.type === 'box' || d.type === 'outlet') && w) { $('pToCeil').onclick = () => { if (!geometryEditable()) return; pushHistory(); moveDevice(S, d, { wallId: null, x: p.x, y: p.y, z: null }); commit(); }; }
    if (d.type === 'panel') bindPanelProps(el, d);
    if (d.type === 'box') $('pAccess').onchange = (e) => { pushHistory(); changeDevice(d, { access: (e.target as HTMLInputElement).checked }); commit(); };
    $('pCable').onclick = () => { if (!geometryEditable()) return; app.tool = 'cable'; app.draft = { type: 'cable', pts: [{ kind: 'device', deviceId: d.id }], segs: [] }; updateUI(); render(); closeSide(); toast('Посочете следващата точка на кабела'); };
    $('pDel').onclick = deleteSelected;
    return;
  }
  if (sel.kind === 'cable') {
    const c = cableById(S, sel.id)!; const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    const endName = (p: CablePoint) => p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : '<span class="pill warn">отворен</span>';
    const P = c.points.map((p) => ptPos(S, p)); const laid = effectiveSegments(S, c), hint = wrappedHint(c, laid);
    // a Нерешена стойност shows each of its possibilities (§11): the сечение in I_Z, the мощност in the Вид of the Верига
    // the heights of the points are where the Трасе goes: on a phone they are only shown (§16 т. 9)
    const ptzOff = placeOff('cable', 'pointZ');
    const x = cableExplained(S, c);
    el.innerHTML = `<h3>Кабел</h3><div class="props">
      <label for="pName">Име</label><input type="text" id="pName" value="${esc(c.name)}">
      <label for="pKind">Вид</label><input type="text" id="pKind" list="cableKinds" value="${esc(c.kind)}"><datalist id="cableKinds"><option value="СВТ"><option value="NYM"></datalist>
      <label for="pCores">Жила</label>${unresolvedControl({ owner: 'cable', id: c.id, field: 'cores' }, `<select id="pCores">${[2, 3, 4, 5].map((n) => `<option value="${n}" ${n === c.cores ? 'selected' : ''}>${n}</option>`).join('')}</select>`)}
      <label for="pSection">Сечение</label>${unresolvedControl({ owner: 'cable', id: c.id, field: 'section' }, `<div><select id="pSection">${SECTIONS.map((v) => `<option value="${v}" ${v === c.section ? 'selected' : ''}>${esc(mm2(v))}</option>`).join('')}</select></div>`)}
      <label for="pOuter">Външен диаметър</label><div><input type="number" id="pOuter" min="0" step="0.5" value="${c.outerDia ?? ''}" placeholder="${esc(fmtMm(outerDia(c.cores, c.section)))}"> мм <span class="small muted">${c.outerDia === undefined ? 'по таблицата' : 'зададен'}</span></div>
      <label for="pColor">Цвят</label><input type="color" id="pColor" value="${c.color}">
      ${cableCircuitSelect(c.circuitId)}
      ${explainedRow('iz:' + c.id, x.iz)}
      ${explainedRow('minsec:' + c.id, x.minSection)}
      ${hint ? `<p class="full small muted">${esc(hint)}</p>` : ''}
      ${explainedRow('cable:' + c.id, x.length)}
      ${explainedRow('cable+:' + c.id, x.withReserve)}
      <label>От → до</label><div>${endName(a)} → ${endName(b)}</div>
      <label for="pAllH">Всички точки по стени</label><div class="row"><input type="number" id="pAllH" step="5" min="0" max="${cm(ceilH(S))}" placeholder="см" ${ptzOff}><button id="pAllHBtn" ${ptzOff}>Приложи</button></div>
      <div class="full row"><button id="pRev">Обърни посоката</button><button id="pDel" class="danger geom">Изтрий</button></div></div>
      <h4>Точки на трасето</h4><div class="ptlist">
      ${c.points.map((p, i) => {
        const q = P[i]!; const kind = p.kind === 'device' ? esc((devById(S, p.deviceId) || { name: '?' }).name) : p.kind === 'wall' ? 'стена ' + esc((wallById(S, p.wallId) || { name: '?' }).name) : p.kind === 'floor' ? 'под' : p.kind === 'hole' ? 'Отвор ' + esc(S.holes.find((o) => o.id === p.holeId)?.name ?? '?') : 'таван';
        return `<span class="num muted">${i + 1}</span><span>${kind}${p.kind !== 'device' ? ` <span class="muted small num">${fmt(q.x)}; ${fmt(q.y)}</span>` : ''}</span><span>${p.kind === 'wall' ? `<input type="number" data-i="${i}" class="ptz" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(q.z)}" ${ptzOff} aria-label="Височина на точка ${i + 1}"> см` : `<span class="num muted">${cm(q.z)} см</span>`}</span>`;
      }).join('')}</div>
      <h4>Участъци</h4><div class="seglist">
      ${cableSegments(c).map((s, i) => `<span class="num muted">${i + 1}–${i + 2}</span>
        ${segmentPlace(segmentCavity(S, c, i), s.place, i)}
        <label class="small"><input type="checkbox" data-seg="${i}" class="segConduit" ${s.conduit ? 'checked' : ''}> в тръба</label>
        <span>${s.conduit ? `<input type="number" data-seg="${i}" class="segDia" min="0" step="1" value="${s.conduitDia ?? ''}" aria-label="Диаметър на гофрето на участък ${i + 1}"> мм` : ''}</span>
        ${segmentDrill(S, c, i, s.drill)}`).join('')}</div>
      <p class="small muted">Участъкът е частта от Трасето между две точки. Къде е положен и дали е в тръба дават начина на полагане, а I_Z на Кабела е по най-лошия Участък. Дали участъкът е в кухина на Окачен таван или Обшивка, се вижда от Конструкцията; в кухина с вата се избира „в изолацията“ или „над изолацията“. Диаметърът на гофрето се въвежда ръчно, по желание. Пробивът е отметка с диаметър за участък през Греда, Колона или стоманобетонна стена: извън Отвор дава К1 или К2.</p>
      ${laid.some((s) => s.place === 'insulation') ? `<p class="small muted">${esc(IZ_242)}</p>` : ''}
      <p class="small muted">Точките на маркирания кабел се влачат: по стена остават на стената, по тавана се местят свободно. Дължината включва вертикалните спускания.</p>`;
    $('pName').onchange = (e) => { pushHistory(); c.name = val(e); commit(); };
    $('pKind').onchange = (e) => { pushHistory(); c.kind = val(e).trim() || c.kind; commit(); };
    $('pCores')?.addEventListener('change', (e) => { pushHistory(); changeCable(S, c, { cores: Number(val(e)) }); commit(); });
    // the colour goes with the сечение, unless it was set by hand
    $('pSection')?.addEventListener('change', (e) => { pushHistory(); changeCable(S, c, { section: Number(val(e)) }); commit(); });
    // the outer diameter for В10а: set by hand, or empty for the one of the table by Жила and сечение
    $('pOuter').onchange = (e) => { pushHistory(); const v = numIn(val(e)); if (v > 0) c.outerDia = v; else delete c.outerDia; commit(); };
    $('pColor').onchange = (e) => { pushHistory(); c.color = val(e); commit(); };
    $('pCirc').onchange = (e) => { pushHistory(); changeCable(S, c, { circuitId: val(e) || null }); commit(); };
    $('pAllHBtn').onclick = () => { const v = numIn($<HTMLInputElement>('pAllH').value); if (isNaN(v) || !placeEditable('cable', 'pointZ')) return; pushHistory(); c.points.forEach((p) => { if (p.kind === 'wall') p.z = clamp(v / 100, 0, ceilH(S)); }); commit(); };
    $('pRev').onclick = () => { pushHistory(); reversePoints(c); commit(); };
    const bindSegmentField = (cls: string, fn: (i: number, x: HTMLInputElement) => void) => el.querySelectorAll<HTMLInputElement>('.' + cls).forEach((x) => x.onchange = () => { pushHistory(); fn(+x.dataset.seg!, x); commit(); });
    bindSegmentField('segPlace', (i, x) => setSegment(c, i, { place: LayingPlaceSchema.parse(x.value) }));
    bindSegmentField('segConduit', (i, x) => setSegment(c, i, { conduit: x.checked }));
    bindSegmentField('segDia', (i, x) => { const v = numIn(x.value); setSegment(c, i, { conduitDia: v > 0 ? v : undefined }); });
    // a Пробив through one obstacle of the участък: the others keep theirs
    const setDrill = (i: number, id: string, dia: number | undefined) => {
      const { [id]: _, ...others } = cableSegments(c)[i]?.drill ?? {};
      const drill = dia ? { ...others, [id]: dia } : others;
      setSegment(c, i, { drill: Object.keys(drill).length ? drill : undefined });
    };
    bindSegmentField('segDrill', (i, x) => setDrill(i, x.dataset.obstacle!, x.checked ? DRILL_DIA : undefined));
    bindSegmentField('segDrillDia', (i, x) => { const v = numIn(x.value); if (v > 0) setDrill(i, x.dataset.obstacle!, v); });
    $('pDel').onclick = deleteSelected;
    el.querySelectorAll<HTMLInputElement>('.ptz').forEach((inp) => inp.onchange = (e) => {
      if (!placeEditable('cable', 'pointZ')) return;
      pushHistory(); const p = c.points[+(e.target as HTMLInputElement).dataset.i!]!; if (p.kind === 'wall') p.z = clamp((numIn(val(e)) || 0) / 100, 0, ceilH(S)); commit();
    });
  }
}

/** ` disabled` for a field that says where something is or how big, on a phone (§16 т. 9). */
const placeOff = (kind: SelKind, field: string): string => (geometryOff() && !fieldOnPhone(kind, field) ? 'disabled' : '');
/** A change of such a field goes ahead, or it is refused with the toast of the phone and the panel drawn again. */
function placeEditable(kind: SelKind, field: string): boolean {
  if (!placeOff(kind, field) || geometryEditable()) return true;
  renderSide(); return false;
}
/** What the properties say on a phone, where the place and the size are only shown (§16 т. 9). */
const PLACE_READ_ONLY = 'На телефона мястото и размерите само се гледат. Променят се на таблет или компютър.';
/** „Към Конструкция“: beside what of the Конструкция is only read outside its mode (§8 т. 2). */
const toConstruction = '<button data-to-construction title="Режим „Конструкция“, в който Конструкцията се променя">Към Конструкция</button>';
function bindToConstruction(el: HTMLElement): void {
  el.querySelectorAll<HTMLButtonElement>('[data-to-construction]').forEach((b) => b.onclick = () => setMode('construction'));
}

/**
 * What the properties of every object of the Конструкция share (§8 т. 4): number fields and boxes that
 * change it only in „Конструкция“, and `show`, which puts them on the panel with the name, the footer
 * („Изтрий“, or „Към Конструкция“ where it is only read) and the note.
 */
function structureKit(kind: 'beam' | 'column' | 'hole' | 'ceiling' | 'lining' | 'zone') {
  const edit = structureEditableIn(app.mode) && !app.readOnly, dis = edit ? '' : 'disabled';
  /** `field` says where the object is or how big: on a phone it is only shown (§16 т. 9). */
  const fixed = (field: string) => !!placeOff(kind, field);
  /** the field an input sets, by its id: `pX1` sets `x1` */
  const fieldOf = (fid: string) => fid.slice(1, 2).toLowerCase() + fid.slice(2);
  /** A number field in cm (`k` 100) or as it is (`k` 1). */
  const numF = (fid: string, label: string, v: number, unit: string, k = 100, step = 1) => `<label for="${fid}">${label}</label><div><input type="number" id="${fid}" step="${step}" value="${Math.round(v * k * 100) / 100}" ${fixed(fieldOf(fid)) ? 'disabled' : dis}> ${unit}</div>`;
  const onNum = (fid: string, set: (v: number) => void, k = 100) => { const i = document.getElementById(fid) as HTMLInputElement | null; if (i) i.onchange = () => { const v = numIn(i.value); if (isNaN(v) || !structureEditable() || (fixed(fieldOf(fid)) && !geometryEditable())) { renderSide(); return; } pushHistory(); set(v / k); commit(); }; };
  const onCheck = (fid: string, set: (v: boolean) => void) => { const i = document.getElementById(fid) as HTMLInputElement | null; if (i) i.onchange = () => { if (!structureEditable()) { renderSide(); return; } pushHistory(); set(i.checked); commit(); }; };
  /** `title`, the name of `o` and `fields`; `note` under them while it is edited, `after` below everything. */
  const show = (title: string, o: { name: string }, fields: string, note: string, bind: () => void, after = '') => {
    const el = $('tab-props');
    el.innerHTML = `<h3>${title}</h3><div class="props"><label for="pName">Име</label><input type="text" id="pName" value="${esc(o.name)}" ${dis}>${fields}
      <div class="full row">${edit ? '<button id="pDel" class="danger geom">Изтрий</button>' : toConstruction}</div></div>
      <p class="small muted">${edit ? (geometryOff() ? PLACE_READ_ONLY : note) : 'Конструкцията тук е само за четене. Променя се в режим „Конструкция“.'}</p>${after}`;
    const nameIn = $<HTMLInputElement>('pName');
    nameIn.onchange = () => { if (!structureEditable()) { renderSide(); return; } pushHistory(); o.name = nameIn.value; commit(); };
    bind();
    document.getElementById('pDel')?.addEventListener('click', deleteSelected);
    bindToConstruction(el);
  };
  return { edit, dis, numF, onNum, onCheck, show, fixed };
}

const HOST_LABEL = { beam: 'Греда', column: 'Колона', wall: 'стена' } as const;
/**
 * The properties of a Греда, a Колона or an Отвор (§8 т. 4): changed with numbers in „Конструкция“,
 * only read elsewhere, with „Към Конструкция“.
 */
function renderStructure(kind: 'beam' | 'column' | 'hole', id: string): void {
  const S = app.S, { dis, numF, onNum, show } = structureKit(kind);
  if (kind === 'beam') {
    const b = S.beams.find((o) => o.id === id)!;
    show('Греда', b, `<label>Дължина</label><div class="num">${fmt(Math.hypot(b.x2 - b.x1, b.y2 - b.y1))} м</div>
      ${numF('pW', 'Ширина', b.w, 'см')}${numF('pDepth', 'Под тавана', b.depth, 'см')}${numF('pOff', 'Изместване', b.off, 'см')}
      ${numF('pX1', 'Начало x', b.x1, 'м', 1, 0.05)}${numF('pY1', 'Начало y', b.y1, 'м', 1, 0.05)}${numF('pX2', 'Край x', b.x2, 'м', 1, 0.05)}${numF('pY2', 'Край y', b.y2, 'м', 1, 0.05)}`,
    'В Плана маркираната Греда се променя с дръжките на краищата си.', () => {
      onNum('pW', (v) => { b.w = Math.max(0.05, v); }); onNum('pDepth', (v) => { b.depth = clamp(v, 0.05, ceilH(S)); }); onNum('pOff', (v) => { b.off = v; });
      onNum('pX1', (v) => { b.x1 = v; }, 1); onNum('pY1', (v) => { b.y1 = v; }, 1); onNum('pX2', (v) => { b.x2 = v; }, 1); onNum('pY2', (v) => { b.y2 = v; }, 1);
    });
  } else if (kind === 'column') {
    const c = S.columns.find((o) => o.id === id)!;
    show('Колона', c, `${numF('pW', 'Ширина', c.w, 'см')}${numF('pD', 'Дълбочина', c.d, 'см')}
      ${numF('pX', 'Център x', c.x, 'м', 1, 0.05)}${numF('pY', 'Център y', c.y, 'м', 1, 0.05)}${numF('pA', 'Завъртане', c.a * 180 / Math.PI, '°', 1, 5)}
      <label>Височина</label><div class="muted">от пода до тавана</div>`,
    'В Плана маркираната Колона се мести с влачене и се оразмерява с ъглите си.', () => {
      onNum('pW', (v) => { c.w = Math.max(0.05, v); }); onNum('pD', (v) => { c.d = Math.max(0.05, v); });
      onNum('pX', (v) => { c.x = v; }, 1); onNum('pY', (v) => { c.y = v; }, 1); onNum('pA', (v) => { c.a = v * Math.PI / 180; }, 1);
    });
  } else {
    const o = S.holes.find((x) => x.id === id)!;
    const host = o.host === 'beam' ? S.beams.find((x) => x.id === o.hostId)?.name : o.host === 'column' ? S.columns.find((x) => x.id === o.hostId)?.name : wallById(S, o.hostId)?.name;
    show('Отвор', o, `<label>В</label><div>${HOST_LABEL[o.host]} ${esc(host ?? '?')}</div>
      ${numF('pDia', 'Диаметър', o.dia, 'мм', 1000, 5)}${numF('pZ', 'Височина', o.z, 'см от пода', 100, 5)}${numF('pT', 'Място', o.t, '% по дължината', 100, 1)}
      ${explainedRow('fill:' + o.id, holeExplained(S, o))}
      <label>Кабели</label><div>${esc(holeCables(S, o).map((x) => x.name).join(', ') || 'няма')}</div>
      <label for="pStatus">Състояние</label><select id="pStatus" ${dis}><option value="existing" ${o.status === 'existing' ? 'selected' : ''}>съществуващ</option><option value="permitted" ${o.status === 'permitted' ? 'selected' : ''}>разрешен</option></select>
      ${o.status === 'permitted' ? `<label for="pReason">Причина</label><textarea id="pReason" rows="2" placeholder="Задължителна: кой и как е съгласувал Отвора" ${dis}>${esc(o.reason)}</textarea>` : ''}`,
    'Кабел през Отвор не дава Пробив, а точката му следва Отвора. Ако Отворът се изтрие, участъците през него стават Пробив. Разрешеният Отвор има причина, която излиза в документацията.', () => {
      onNum('pDia', (v) => { o.dia = Math.max(0.005, v); }, 1000); onNum('pZ', (v) => { o.z = clamp(v, 0, ceilH(S)); }); onNum('pT', (v) => { o.t = clamp(v, 0, 1); });
      const st = $<HTMLSelectElement>('pStatus');
      st.onchange = () => {
        if (!structureEditable()) { renderSide(); return; }
        // a разрешен Отвор has a reason (§8, §9 т. 6): it is asked for before the change is kept
        if (st.value === 'permitted' && !o.reason.trim()) { const r = window.prompt('Причина за разрешения Отвор (задължителна):', ''); if (!r?.trim()) { toast('Разрешеният Отвор иска причина'); renderSide(); return; } pushHistory(); permitHole(o, r); commit(); return; }
        pushHistory(); if (st.value !== 'permitted' || !permitHole(o, o.reason)) o.status = 'existing'; commit();
      };
      const rs = document.getElementById('pReason') as HTMLTextAreaElement | null;
      if (rs) rs.onchange = () => { if (!structureEditable()) { renderSide(); return; } if (!rs.value.trim()) { toast('Разрешеният Отвор иска причина'); renderSide(); return; } pushHistory(); permitHole(o, rs.value); commit(); };
    });
  }
}

/**
 * The Пробиви of участък `i` (§5.2): a mark with a diameter for each Греда, Колона or стоманобетонна
 * стена it goes through, and any it still has. Through a Греда it takes away the detour on its surface.
 */
function segmentDrill(S: Project, c: Cable, i: number, drill: Record<string, number> | undefined): string {
  const ids = [...new Set([...segmentCrossings(S, c, i).filter((x) => x.kind !== 'zone').map((x) => x.kind + ':' + x.id), ...Object.keys(drill ?? {}).map((id) => kindOf(S, id) + ':' + id)])];
  return ids.map((k) => {
    const [kind, id] = k.split(':') as [Crossing['kind'] | '', string], dia = drill?.[id];
    const name = kind ? obstacleName(S, { kind, id }) : 'изтрито препятствие';
    return `<span class="full small"><label><input type="checkbox" data-seg="${i}" data-obstacle="${esc(id)}" class="segDrill" ${dia ? 'checked' : ''}> Пробив през ${esc(name)}</label>
    ${dia ? ` Ø <input type="number" data-seg="${i}" data-obstacle="${esc(id)}" class="segDrillDia" min="1" step="1" value="${dia}" aria-label="Диаметър на пробива през ${esc(name)} на участък ${i + 1}"> мм` : ''}</span>`;
  }).join('');
}
/** What an obstacle of a Пробив is, by its id: a Греда, a Колона or a wall; '' when it is gone. */
function kindOf(S: Project, id: string): Crossing['kind'] | '' {
  return S.beams.some((o) => o.id === id) ? 'beam' : S.columns.some((o) => o.id === id) ? 'column' : wallById(S, id) ? 'wall' : '';
}

/** Із-1971 чл. 242 (§8 т. 8): only a hint, for the material of the conduit is not modelled. */
export const IZ_242 = 'Із-1971 чл. 242: Кабел през или върху горима топлоизолация (клас B–F, например стъклена вата с покритие или EPS) е в метална тръба. При каменна вата (клас A1) PVC гофре е допустимо. Материалът на тръбата не се моделира, затова това е само подсказка.';
const cavityName = (cv: Cavity): string => (cv.kind === 'ceiling' ? 'Окачен таван ' + cv.ceiling.name : 'Обшивка ' + cv.lining.name);
/** „С ревизионен отвор“ of a кутия, with the cavity it is in: in one it needs it (К5). */
function boxAccessRow(access: boolean, cv: Cavity | null): string {
  return `<label for="pAccess">Ревизионен отвор</label><div><label class="small"><input type="checkbox" id="pAccess" ${access ? 'checked' : ''}> с ревизионен отвор</label>${cv ? `<div class="small muted">В кухина: ${esc(cavityName(cv))}</div>` : ''}</div>`;
}
/**
 * Where участък `i` is laid (§5.2), with `place` kept for it. In a cavity of the Конструкция: with
 * вата, „в изолацията“ (the default) or „над изолацията“; without вата nothing to choose. Out of a
 * cavity: „в мазилка“ or „открито“.
 */
function segmentPlace(cv: Cavity | null, place: LayingPlace, i: number): string {
  const now = effectivePlace(cv, place), opts: LayingPlace[] = cv ? ['insulation', 'cavity'] : ['plaster', 'surface'];
  const words: Record<LayingPlace, string> = { insulation: 'в изолацията', cavity: 'над изолацията', plaster: LAYING_PLACES.plaster, surface: LAYING_PLACES.surface };
  const where = cv ? `<span class="small muted">${esc(cavityName(cv))}</span> ` : '';
  if (cv && !insulated(cv)) return `<span>${where}<span class="small">кухина без вата</span></span>`;
  return `<span>${where}<select data-seg="${i}" class="segPlace" aria-label="Къде е положен участък ${i + 1}">${opts.map((k) => `<option value="${k}" ${k === now ? 'selected' : ''}>${words[k]}</option>`).join('')}</select></span>`;
}

/**
 * The properties of an Окачен таван, an Обшивка or a Забранена зона (§8 т. 4): changed with numbers
 * in „Конструкция“, only read elsewhere, with „Към Конструкция“.
 */
function renderCavity(kind: 'ceiling' | 'lining' | 'zone', id: string): void {
  const S = app.S, H = ceilH(S), { edit, dis, numF, onNum, onCheck, show, fixed } = structureKit(kind);
  const insulation = (v: boolean) => `<label for="pIns">Топлоизолация</label><label class="small"><input type="checkbox" id="pIns" ${v ? 'checked' : ''} ${dis}> с вата в кухината</label>`;
  const iz = `<p class="small muted">${esc(IZ_242)}</p>`;
  if (kind === 'ceiling') {
    const c = S.ceilings.find((o) => o.id === id)!;
    show('Окачен таван', c, `${numF('pH', 'Височина', c.h, 'см от пода', 100, 5)}<label>Кухина</label><div class="num">${cm(H - c.h)} см до плочата</div>
      <label>Площ</label><div class="num">${fmt(ceilingArea(c))} м²</div><label>Ъгли</label><div class="num">${c.pts.length}</div>
      ${insulation(c.insulation)}`,
    'Лампите и кутиите на тавана в участъка му са на неговата височина. Празнината до плочата е обща за всички Окачени тавани, а стъпалото между два не е препятствие. Ъглите се местят с дръжките в Плана.',
    () => { onNum('pH', (v) => { c.h = clamp(v, 0.5, H); }); onCheck('pIns', (v) => { c.insulation = v; }); }, iz);
  } else if (kind === 'lining') {
    const l = S.linings.find((o) => o.id === id)!, w = wallById(S, l.wallId), L = w ? wallLen(w) : 1;
    show('Предстенна обшивка', l, `<label>Стена</label><div>${esc(w?.name ?? '?')} · ${l.side > 0 ? 'лице 1' : 'лице 2'}${edit && !fixed('side') ? ' <button id="pFlipL">Другото лице</button>' : ''}</div>
      ${numF('pT1', 'От', l.t1 * L, 'м от началото', 1, 0.05)}${numF('pT2', 'До', l.t2 * L, 'м от началото', 1, 0.05)}
      ${numF('pDepth', 'Кухина', l.depth, 'см', 100, 1)}<label>Височина</label><div class="muted">от пода до тавана</div>
      ${insulation(l.insulation)}`,
    'Кабел в кухината на Обшивката е извън мазилката: излизането от поясите дава само Предупреждение К6. Краищата се влачат в Разгъвката.', () => {
      onNum('pT1', (v) => dragLiningEnd(S, l, 1, v / L), 1); onNum('pT2', (v) => dragLiningEnd(S, l, 2, v / L), 1);
      onNum('pDepth', (v) => { l.depth = Math.max(0.01, v); }); onCheck('pIns', (v) => { l.insulation = v; });
      document.getElementById('pFlipL')?.addEventListener('click', () => { if (!structureEditable() || (fixed('side') && !geometryEditable())) return; pushHistory(); l.side = l.side > 0 ? -1 : 1; commit(); });
    }, iz);
  } else {
    const z = S.zones.find((o) => o.id === id)!;
    const where = z.on === 'wall' ? `стена ${esc(wallById(S, z.wallId)?.name ?? '?')} · ${z.side > 0 ? 'лице 1' : 'лице 2'}` : z.on === 'ceiling' ? 'таван' : 'под';
    let fields = `<label>Място</label><div>${where}</div>`, bindPlace = () => {};
    if (z.on === 'wall') {
      const w = wallById(S, z.wallId), L = w ? wallLen(w) : 1;
      fields += `${numF('pT1', 'От', z.t1 * L, 'м от началото', 1, 0.05)}${numF('pT2', 'До', z.t2 * L, 'м от началото', 1, 0.05)}${numF('pZ1', 'Долу', z.z1, 'см от пода', 100, 5)}${numF('pZ2', 'Горе', z.z2, 'см от пода', 100, 5)}`;
      bindPlace = () => {
        onNum('pT1', (v) => dragZoneEdge(S, z, 't1', v / L), 1); onNum('pT2', (v) => dragZoneEdge(S, z, 't2', v / L), 1);
        onNum('pZ1', (v) => dragZoneEdge(S, z, 'z1', v)); onNum('pZ2', (v) => dragZoneEdge(S, z, 'z2', v));
      };
    } else {
      fields += `${numF('pX1', 'От x', z.x1, 'м', 1, 0.05)}${numF('pY1', 'От y', z.y1, 'м', 1, 0.05)}${numF('pX2', 'До x', z.x2, 'м', 1, 0.05)}${numF('pY2', 'До y', z.y2, 'м', 1, 0.05)}`;
      bindPlace = () => {
        onNum('pX1', (v) => { z.x1 = Math.min(v, z.x2 - MIN); }, 1); onNum('pY1', (v) => { z.y1 = Math.min(v, z.y2 - MIN); }, 1);
        onNum('pX2', (v) => { z.x2 = Math.max(v, z.x1 + MIN); }, 1); onNum('pY2', (v) => { z.y2 = Math.max(v, z.y1 + MIN); }, 1);
      };
    }
    fields += `<label for="pReason">Причина</label><textarea id="pReason" rows="2" placeholder="Например: тръби на съседа, подово отопление" ${dis}>${esc(z.reason)}</textarea>`;
    show('Забранена зона', z, fields,
      'В Забранената зона не се реже канал, не се пробива и не се монтира нищо. Кабел в кухина може да мине пред нея.' + (z.on === 'wall' ? ' Ръбовете се влачат в Разгъвката.' : ''), () => {
        bindPlace();
        const rs = $<HTMLTextAreaElement>('pReason'); rs.onchange = () => { if (!structureEditable()) { renderSide(); return; } pushHistory(); z.reason = rs.value.trim(); commit(); };
      });
  }
}

/** What a ЛЕД лента has of its own: its length, мощност and Драйвер with their Обяснения, its W/m, how its Профил is mounted or its Ниша is, and where the Драйвер is. */
function stripRows(s: Strip): string {
  const x = stripExplained(app.S, s);
  const held = isNiche(s)
    ? `<label>Ниша</label><div>${esc(nicheCeiling(app.S, s)?.name ?? '')}, край ${s.edge + 1}</div>
      <label for="pGap">Процеп</label><div><input type="number" id="pGap" step="1" min="${cm(NICHE_GAP_MIN)}" max="${cm(NICHE_GAP_MAX)}" value="${cm(s.gap)}" ${placeOff('device', 'gap')}> см до стената</div>`
    : `<label>Профил</label><div>${STRIP_MOUNTS[stripMount(app.S, s)].full}</div>`;
  return `${explainedRow('striplen:' + s.id, x.length)}<label for="pPerM">На метър</label><div><input type="number" id="pPerM" step="0.1" min="0" value="${s.wattsPerMetre}"> W/m</div>
      ${explainedRow('strippow:' + s.id, x.power)}${held}
      ${explainedRow('stripdrv:' + s.id, x.driver)}<label for="pDriver">Място на драйвера</label><input type="text" id="pDriver" value="${esc(s.driverPlace)}" placeholder="например в шкафа под тавана">`;
}
/** IP of a Рамка or a лампа: the choices of §7 т. 2, and the one it has if it is another. */
function ipSelect(ip: string): string {
  const ips = (IP_CHOICES as readonly string[]).includes(ip) ? IP_CHOICES : [...IP_CHOICES, ip];
  return `<label for="pIp">IP</label><select id="pIp">${ips.map((v) => `<option ${v === ip ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`;
}
const SOCKET_KINDS: Record<string, string> = { schuko: 'шуко с капачета', 'schuko-ip44': 'шуко IP44', usb: 'USB' };
const MODULE_NAMES: Record<Module['kind'], string> = { socket: 'Гнездо', switch: 'Ключ', lan: 'LAN розетка' };

/** The properties of a Рамка: IP, orientation and the editor of its Модули with the places 1–5 (§7 т. 1). */
/** A diameter in mm the Bulgarian way: „9,5“. */
const fmtMm = (v: number) => (Number.isFinite(v) ? num(v, 1).replace(/,0$/, '') : '');

function frameProps(d: Frame): string {
  const used = d.slots - freeSlots(d);
  const cells = slotCells(d).map((c, i) => {
    const n = i + 1;
    if (c.kind === 'none') return `<button class="slot none" data-slots="${n}" title="Направи Рамката с ${n} места" aria-label="Място ${n} е извън Рамката: направи я с ${n} места">${n}</button>`;
    if (c.kind === 'free') return `<span class="slot free" title="Място ${n}: свободно">${n}</span>`;
    const m = d.modules[c.index]!;
    return `<span class="slot ${m.kind}${c.first ? '' : ' cont'}" title="Място ${n}: ${esc(moduleLabel(m))}">${n}</span>`;
  }).join('');
  const rows = d.modules.map((m, i) => `<div class="modrow"><span>${i + 1}. ${MODULE_NAMES[m.kind]}</span>
    ${m.kind === 'socket'
      ? `<select data-sock="${i}" aria-label="Вид на гнездо ${i + 1}">${SocketKindSchema.options.map((v) => `<option value="${v}" ${v === m.socket ? 'selected' : ''}>${SOCKET_KINDS[v]}</option>`).join('')}</select>`
      : m.kind === 'lan' ? '' : `<select data-keys="${i}" aria-label="Клавиши на ключ ${i + 1}"><option value="1" ${m.keys.length === 1 ? 'selected' : ''}>1 Клавиш</option><option value="2" ${m.keys.length === 2 ? 'selected' : ''}>2 Клавиша</option></select>`}
    <button data-mv="${i}" data-to="${i - 1}" ${i ? '' : 'disabled'} title="По-напред в реда" aria-label="Премести Модул ${i + 1} по-напред">↑</button><button data-mv="${i}" data-to="${i + 1}" ${i < d.modules.length - 1 ? '' : 'disabled'} title="По-назад в реда" aria-label="Премести Модул ${i + 1} по-назад">↓</button>
    <button data-rm="${i}" class="danger" aria-label="Махни Модул ${i + 1}">✕</button></div>`).join('');
  const full = freeSlots(d) < 1;
  return `${ipSelect(d.ip)}
    <label for="pOrient">Ориентация</label><select id="pOrient"><option value="h" ${d.orient === 'h' ? 'selected' : ''}>хоризонтална</option><option value="v" ${d.orient === 'v' ? 'selected' : ''}>вертикална</option></select>
    <label for="pSlots">Места</label><select id="pSlots">${Array.from({ length: FRAME_SLOTS_MAX }, (_, i) => i + 1).map((n) => `<option ${n === d.slots ? 'selected' : ''} ${n < Math.max(1, used) ? 'disabled' : ''}>${n}</option>`).join('')}</select>
    <div class="full"><h4>Модули</h4><div class="slots" role="group" aria-label="Местата на Рамката">${cells}</div>
    ${rows || '<p class="small muted">Рамката е празна.</p>'}
    <div class="row"><button id="pAddSock" ${full ? 'disabled' : ''}>+ Гнездо</button><button id="pAddSw" ${full ? 'disabled' : ''}>+ Ключ</button><button id="pAddLan" ${full ? 'disabled' : ''}>+ LAN</button>${full ? '<span class="small muted">Няма свободно място</span>' : ''}</div></div>`;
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
  $('pIp').onchange = (e) => change(() => changeDevice(d, { ip: val(e) }));
  $('pOrient').onchange = (e) => change(() => changeDevice(d, { orient: val(e) === 'v' ? 'v' : 'h' }));
  $('pSlots').onchange = (e) => change(() => setSlots(d, Number(val(e))));
  $('pAddSock').onclick = () => change(() => addModule(d, 'socket'));
  $('pAddSw').onclick = () => change(() => addModule(d, 'switch'));
  $('pAddLan').onclick = () => change(() => addModule(d, 'lan'));
  el.querySelectorAll<HTMLElement>('[data-slots]').forEach((b) => b.onclick = () => change(() => setSlots(d, Number(b.dataset.slots))));
  el.querySelectorAll<HTMLElement>('[data-rm]').forEach((b) => b.onclick = () => change(() => removeModule(d, Number(b.dataset.rm))));
  el.querySelectorAll<HTMLElement>('[data-mv]').forEach((b) => b.onclick = () => change(() => moveModule(d, Number(b.dataset.mv), Number(b.dataset.to))));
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
    ${structureEditableIn(app.mode) && !app.readOnly ? `<div class="full row geom"><button id="pRoomCeiling" title="Окачен таван по контура на Стаята, 20 см под плочата">Окачен таван в цялата Стая</button></div>` : ''}
    <p class="small muted">Видът решава подразбиранията и Проверките за устройствата в Стаята: гнездо и лампа в баня например са IP44. Стая без вид се смята за жилищна и дава Предупреждение Л7. Баня без допълнително изравняване на потенциалите дава Грешка Б6.</p>`;
  document.getElementById('pRoomCeiling')?.addEventListener('click', () => addRoomCeiling(r));
  $('pName').onchange = (e) => { pushHistory(); r.name = val(e).trim(); commit(); };
  $('pKind').onchange = (e) => { pushHistory(); const v = val(e); r.kind = v ? RoomKindSchema.parse(v) : null; commit(); };
  $('pBond').onchange = (e) => { pushHistory(); r.bonding = (e.target as HTMLInputElement).checked; commit(); };
}

function renderList(): void {
  const S = app.S;
  const el = $('tab-list'); const shown = projectShown(S); const tot = shown.total;
  const selIs = (k: SelKind, id: string) => app.sel && app.sel.kind === k && app.sel.id === id ? 'sel' : '';
  el.innerHTML = `<h3>Кабели по тип</h3>
    <table class="list"><tr><th>Тип</th><th class="num">м</th><th class="num">+${num(S.settings.margin * 100, 0)} %</th></tr>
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
  ['props', 'boards', 'groups', 'checks', 'bom', 'list', 'help'].forEach((t) => $('tab-' + t).hidden = t !== name);
  // the objects a row of „Сметка“ lit fade back when the panel goes
  if (name !== 'bom' && app.lit) { app.lit = null; rebuild(); }
  if (name === 'bom') renderBom();
}
/** The tab the side panel shows now. */
export const currentTab = (): string => document.querySelector<HTMLElement>('.tabs button.on')?.dataset.tab ?? 'props';
/** Opens the side panel: from its edge when it is folded, the bottom sheet on a narrow screen, at least to half in Телефонна подредба (§16 т. 8). */
export function openSide(): void { unfoldSide(); $('side').classList.add('open'); if (app.phone && app.sheet === 'min') setSheet('half'); }
/** Folds the side panel away, to its grip in Телефонна подредба. */
export function closeSide(): void { $('side').classList.remove('open'); if (app.phone) setSheet('min'); }
export function initPanel(): void {
  document.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.onclick = () => showTab(b.dataset.tab!));
  $('btnSide').onclick = () => { $('side').classList.toggle('open'); };
  $('btnSideClose').onclick = closeSide;
}

/**
 * Sweet Home 3D in the properties of the Project (§14 т. 6–7): the file of a Свързан Проект with „Повторен внос“ and
 * „Откачи от Sweet Home 3D“; for a Project drawn by hand, the first import, which matches its walls by geometry.
 */
function sh3dHtml(S: Project): string {
  const s = S.sh3d;
  if (!s) return `<h3 class="sec">Sweet Home 3D</h3><p class="small muted">Стените на Проекта може да се заменят с тези от файл <code>.sh3d</code>. Елементите, Кабелите и Конструкцията се закачат към новите стени по геометрия.</p>
    <div class="row"><button id="pReimport">Внос от Sweet Home 3D</button></div>`;
  return `<h3 class="sec">Sweet Home 3D</h3><div class="props"><label>Файл</label><div>${esc(s.file)}</div>
    ${s.version !== null ? `<label>Версия на файла</label><div class="num">${s.version}</div>` : ''}</div>
    <p class="small muted">Разпределението (стени, врати, прозорци, Стаи, мебели) идва от файла и тук е само за четене. Сменя се с „Повторен внос“. „Откачи“ е еднопосочно: стените стават редактируеми, а връзката с файла се губи.</p>
    <div class="row"><button id="pReimport">Повторен внос</button><button id="pDetach">Откачи от Sweet Home 3D</button></div>`;
}
function bindSh3d(el: HTMLElement): void {
  el.querySelector<HTMLButtonElement>('#pReimport')?.addEventListener('click', askReimport);
  el.querySelector<HTMLButtonElement>('#pDetach')?.addEventListener('click', detachSh3d);
  el.querySelector<HTMLButtonElement>('#pUndoImport')?.addEventListener('click', () => { const v = app.S.report?.undo; if (v) void undoImport(v); });
  const rows = app.S.report?.rows ?? [];
  el.querySelectorAll<HTMLButtonElement>('[data-report-go]').forEach((b) => b.onclick = () => {
    const row = rows[+b.dataset.reportGo!];
    const to = row && rowTarget(row);
    if (!to) return;
    // a door no wall took, or a мебел not made into a Уред yet, has no object: its place in the Plan
    if (!('object' in to)) { setView('2d'); center2D(to.x, to.y); return; }
    app.sel = { kind: to.object.kind, id: to.object.id }; commit();
    // a selection of an object that is gone is dropped by the panel
    if (!app.sel) { toast('Обектът вече го няма.'); return; }
    focusSel();
  });
  // предложения (§14 т. 16–17): „Приеми“ makes what they say, „Откажи“ is remembered
  el.querySelectorAll<HTMLButtonElement>('[data-report-accept]').forEach((b) => b.onclick = () => {
    const i = +b.dataset.reportAccept!;
    if (!rows[i] || !editable()) return;
    const before = JSON.stringify(app.S), row = app.S.report!.rows[i]!;
    if (!acceptSuggestion(app.S, row)) { toast(row.kind === 'roomKind' ? 'Стаята вече я няма.' : 'Няма стена, на която да се сложи.'); return; }
    pushHistory(before);
    if (row.kind === 'appliance' && row.object) app.sel = { kind: 'device', id: row.object.id };
    commit();
  });
  el.querySelectorAll<HTMLButtonElement>('[data-report-decline]').forEach((b) => b.onclick = () => {
    const i = +b.dataset.reportDecline!;
    if (!rows[i] || !editable()) return;
    pushHistory(); declineSuggestion(app.S, app.S.report!.rows[i]!); commit();
  });
  el.querySelectorAll<HTMLInputElement>('[data-report-seen]').forEach((cb) => cb.onchange = () => {
    const row = rows[+cb.dataset.reportSeen!];
    if (!row || !editable()) { cb.checked = !cb.checked; return; }
    pushHistory(); row.reviewed = cb.checked; commit();
  });
}

/** The Доклад от вноса (§14 т. 18): where the layout came from, what changed, and the rows to review, each leading to its object. */
function reportHtml(S: Project, r: ImportReport): string {
  const left = r.rows.filter((x) => !x.reviewed).length;
  return `<h3 class="sec">Доклад от вноса</h3><p class="small muted">${esc(r.file)}, ${esc(fmtDate(r.at))}${r.rows.length ? ` · за преглед ${left} от ${r.rows.length}` : ''}</p>
    ${originWarningHtml(r.counts.changes)}${oldFileNoteHtml(r.counts.changes)}
    ${r.undo ? '<div class="row"><button id="pUndoImport" title="Връща Автоматичната Версия отпреди вноса">Отмени вноса</button></div>' : ''}
    ${r.counts.changes ? `<div class="props small">${changesHtml(r.counts.changes)}</div>` : ''}
    ${r.rows.length ? `<ul class="small report">${r.rows.map((row, i) => reportRowLive(S, row, i)).join('')}</ul>` : `<p class="small muted">${r.counts.changes ? 'Нищо не е откачено или преместено с повече от 5 см и няма предложения.' : 'Всички врати и прозорци са закачени към стени и няма предложения.'}</p>`}`;
}
