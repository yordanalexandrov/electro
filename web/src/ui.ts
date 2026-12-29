// Tools, HUD and hints, view switching, keyboard, header buttons, modal, JSON import/export.
import { readProject, type Lining, type Project, type ProjectError, type ForbiddenZone } from '@electro/shared';
import { LEVELS } from '@electro/shared/belts.ts';
import { GRID, LAMP_KINDS, WALL_MATERIALS } from '@electro/shared/constants.ts';
import { CABLE_TYPES, isDeviceTool, STRUCTURE_TOOLS, TOOLS, type Tool, type ToolId } from './constants.ts';
import { ApplianceTemplateSchema, LampKindSchema, WallMaterialSchema } from '@electro/shared';
import { templatesOf } from '@electro/shared/appliances.ts';
import { holePos, selectableIn, type Mode } from '@electro/shared/structure.ts';
import { liningCorners, zoneCorners } from '@electro/shared/cavity.ts';
import { faceLabel, faceOfPoint, goToOnFace, otherFace, turnedView, type Face } from '@electro/shared/elevation.ts';
import { FRAME_TEMPLATES, type FrameTemplateId } from '@electro/shared/frames.ts';
import { cableById, ceilH, ceilingHeightAt, devById, devPos, isEmptyProject, isStrip, polyCentroid, ptPos, roomById, wallById } from '@electro/shared/geometry.ts';
import { commit, editable, geometryEditable, pushHistory, redo, redoStack, savePref, undo, undoStack, deleteSelected } from './model.ts';
import { renderSide } from './panel.ts';
import { drawsStrip, lastDraftPt, placeZ, STRIP_IN_PLAN } from './snap.ts';
import { stripMiddle } from '@electro/shared/strips.ts';
import { app, geometryOff, penMode, putView, sheetMode, showNow, shows3, showsSheet, showsViz, snapOn, splitOn, resetViz, type ViewMode } from './state.ts';
import { cancelDraft, finishDraft, undoPoint } from './tools.ts';
import { cancelChoice } from './choice.ts';
import { clamp, cm } from '@electro/shared/util.ts';
import { $, dataUrlToBlob, downloadFile, esc, numIn } from './util.ts';
import { center2D, clearPreview2, draw2D, elevFrame, fit2D, planEl, planPng, sheetView, zoomAt } from './view2d.ts';
import { commandBarShown, commandsFor, type Command } from './input.ts';
import { circuitLabel } from '@electro/shared/circuits.ts';
import type { Show } from '@electro/shared/focus.ts';
import { groupKeys, groupLabel } from '@electro/shared/lighting.ts';
import { frontCentre } from '@electro/shared/front.ts';
import { role, setPenMode } from './pointer.ts';
import { toolOnPhone } from './phone.ts';
import { drawnRooms, LAMP_COUNTS, lampChoiceOf, lampLimit, LOOKS, lookOf } from '@electro/shared/visualization.ts';
import { closeFrame, drawViz, fitViz, insideViz, leaveViz, loadViz, openInViz, orbitViz, pressAllViz, saveVizPicture, setVizLamps, setVizLook, setVizTime, showRender, showViz, standInRoom, toggleRender, vizNote, vizReady, vizRooms, zoomViz } from './viz.ts';
import { closeWhich } from './which.ts';
import { clearHover3, clearPreview3, dolly3, fit3D, focus3, orbit3, overlay3D, rebuild3D, resize3D, setGrid3, setTool3, snapshot3, T3, markDirty3, pointUnder3 } from './view3d.ts';

// drawing dispatch: rebuild() after the model changes, render() for transient things (hover, draft)
export function rebuild(): void { if (shows3() && T3.ok) rebuild3D(); if (showsViz()) drawViz(); render(); }
export function render(): void { if (shows3() && T3.ok) overlay3D(); draw2D(); }
/** Draws after the pointer moved in a pane: the pane, and with the tool „Кабел“ the other too, where the point shows as well. */
export function renderPointer(from: '3d' | 'sheet'): void {
  if (splitOn() && app.tool === 'cable') render();
  else if (from === '3d') overlay3D(); else draw2D();
}

/** The tools on the rail in a mode: those of the Конструкция in „Конструкция“, the others elsewhere. */
export const toolsOf = (mode: Mode): Tool[] => (mode === 'construction' ? STRUCTURE_TOOLS : TOOLS);
export function buildRail(): void {
  const r = $('rail'); r.innerHTML = '';
  toolsOf(app.mode).filter((t) => toolShown(t.id)).forEach((t) => {
    if (t.id === 'pan') { const g = document.createElement('div'); g.className = 'gap'; r.appendChild(g); }
    const b = document.createElement('button'); b.dataset.tool = t.id; b.title = t.label + ' (' + t.key + ')'; b.setAttribute('aria-label', t.label);
    b.innerHTML = `<span class="k">${t.key}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${t.icon}"/></svg><span class="t">${t.label}</span>`; b.onclick = () => setTool(t.id); r.appendChild(b);
  });
}
/** A tool is on the rail and has its key: on a phone only those that look (§16 т. 9). */
const toolShown = (id: ToolId): boolean => !geometryOff() || toolOnPhone(id);
/** „Избор“ and „Ръка“ only look: they are the tools of a read-only Project. */
export const isViewTool = (tool: string | undefined) => tool === 'select' || tool === 'pan';
/**
 * „Конструкция | Трасе | Осветление“ (§8 т. 2). Only the user changes the mode: a tool or a selection
 * that does not belong to the new one is dropped, nothing else.
 */
export function setMode(mode: Mode): void {
  if (app.mode === mode) return;
  app.mode = mode; app.draft = null; app.hover = null; app.litKey = null; clearHover3(); clearPointer();
  if (!toolsOf(mode).some((t) => t.id === app.tool)) { app.tool = 'select'; setTool3(false); }
  if (app.sel && !selectableIn(mode, app.sel.kind)) app.sel = null;
  // the mode is the view's, not the Project's: nothing is saved
  savePref(); buildRail(); rebuild(); renderSide(); updateUI();
}
/** A finger's preview and „Кое?“ belong to the tool, the view and the draft they were made in. */
export function clearPointer(): void { clearPreview2(); clearPreview3(); closeWhich(); cancelChoice(); }
export function setTool(id: ToolId): void {
  // a drawing tool is not taken up in an Изтрит Проект, whether from the rail or a key
  if (!isViewTool(id) && !editable()) return;
  // on a phone nothing is drawn (§16 т. 9): the tools for it are not there
  if (!toolOnPhone(id) && !geometryEditable()) return;
  if (app.draft) app.draft = null; app.tool = id; app.hover = null; clearHover3(); clearPointer();
  setTool3(id === 'pan');
  updateUI(); render();
}
export function updateUI(): void {
  document.querySelectorAll<HTMLElement>('#rail button').forEach((b) => b.classList.toggle('on', b.dataset.tool === app.tool));
  document.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => { b.classList.toggle('on', b.dataset.mode === app.mode); b.setAttribute('aria-pressed', String(b.dataset.mode === app.mode)); });
  const onSheet = showsSheet() ? sheetMode() : null, split = $<HTMLButtonElement>('vmS');
  $('vm3').classList.toggle('on', shows3()); $('vm2').classList.toggle('on', onSheet === '2d'); $('vmE').classList.toggle('on', onSheet === 'elev'); $('vmF').classList.toggle('on', onSheet === 'front'); $<HTMLButtonElement>('vm3').disabled = !T3.ok;
  split.classList.toggle('on', splitOn()); split.setAttribute('aria-pressed', String(splitOn())); split.disabled = !T3.ok; split.hidden = app.phone;
  const viz = showsViz(); $('vmV').classList.toggle('on', viz); $('vmV').setAttribute('aria-pressed', String(viz));
  $('btnOrtho').classList.toggle('on', app.ortho); $('btnXray').classList.toggle('on', app.xray); $('btnLbl').classList.toggle('on', app.showLabels); $('btnBelts').classList.toggle('on', app.showBelts); $('btnZones').classList.toggle('on', app.showBathZones);
  renderShow(viz);
  $('btnTop').hidden = !shows3() && !(viz && insideViz()); $('btnTop').title = viz ? 'Поглед отвън (Shift+F)' : 'Поглед отгоре (Shift+F)'; $('btnXray').hidden = !shows3();
  // what is of the drawing is not in „Визуализация“
  for (const id of ['btnLbl', 'btnBelts', 'btnZones']) $(id).hidden = viz;
  showRender(); $('btnPng').hidden = viz && isEmptyProject(app.S);
  $<HTMLButtonElement>('btnUndo').disabled = !undoStack.length; $<HTMLButtonElement>('btnRedo').disabled = !redoStack.length;
  // an Изтрит Проект is only read (§4.4 т. 3–4): what would change it is off, what only looks stays
  const ro = app.readOnly;
  document.querySelectorAll<HTMLButtonElement>('#rail button').forEach((b) => { b.disabled = ro && !isViewTool(b.dataset.tool); });
  for (const id of ['projName', 'ceilH', 'btnImport']) $<HTMLInputElement>(id).disabled = ro;
  const bar = commandBarShown(app.tool, app.pointer) && !ro && !geometryOff() && !viz;
  // the Лента с команди has the buttons of the draft bar, for a pen and a finger (§16 т. 7)
  $('draftbar').hidden = !app.draft || bar || viz;
  renderCommands(bar);
  const pen = $('btnPen'); pen.hidden = app.penPref === null || viz; pen.classList.toggle('on', penMode()); pen.setAttribute('aria-pressed', String(penMode()));
  $('firstSteps').hidden = !isEmptyProject(app.S) || !!app.draft || ro || viz;
  if (document.activeElement !== $('ceilH')) $<HTMLInputElement>('ceilH').value = String(cm(ceilH(app.S)));
  if (document.activeElement !== $('projName')) $<HTMLInputElement>('projName').value = app.S.name;
  planEl.style.cursor = app.tool === 'pan' ? 'grab' : app.tool === 'select' ? 'default' : 'crosshair';
  renderHud(); setHint();
}
/** „Покажи“ and „Скрий другите“, up by the режими: the Видове, the Вериги and the Осветителни групи of the Project. */
function renderShow(viz: boolean): void {
  const S = app.S, sel = $<HTMLSelectElement>('selShow'), hide = $<HTMLButtonElement>('btnHide'), now = showNow();
  const opt = (v: string, text: string) => `<option value="${esc(v)}">${esc(text)}</option>`;
  const some = (label: string, items: string[]) => (items.length ? `<optgroup label="${label}">${items.join('')}</optgroup>` : '');
  const html = opt('all', app.mode === 'lighting' ? 'Осветление' : 'Покажи всичко')
    + some('Вид', [...(app.mode === 'lighting' ? [] : [opt('lighting', 'Осветление')]), opt('socket', 'Контакти'), opt('special', 'Уреди на отделна Верига')])
    + some('Осветителни групи', S.groups.map((g) => opt('g:' + g.id, `${groupLabel(g)}${switchesOf(S, g.id)}`)))
    + some('Вериги', S.circuits.map((c) => opt('c:' + c.id, circuitLabel(S, c))));
  // written only when it changes: the list may be open
  if (sel.dataset.html !== html) { sel.innerHTML = html; sel.dataset.html = html; }
  sel.value = now === 'lighting' && app.mode === 'lighting' ? 'all' : now;
  sel.classList.toggle('on', now !== 'all');
  hide.disabled = now === 'all'; hide.classList.toggle('on', app.hideOthers && now !== 'all'); hide.setAttribute('aria-pressed', String(app.hideOthers));
  sel.parentElement!.hidden = viz;
}
/** „ (Кл1, Кл3)“: the Рамки whose Клавиши switch a група. */
function switchesOf(S: Project, id: string): string {
  const names = [...new Set(groupKeys(S, id).map((k) => k.frame.name))];
  return names.length ? ` (${names.join(', ')})` : '';
}
/** The buttons of the Лента с команди (§16 т. 7), with the key each stands for. */
const COMMANDS: Record<Command, { label: string; title: string }> = {
  snap: { label: 'Прилепване', title: 'Прилепване вкл./изкл. (Shift)' },
  level: { label: 'Ниво', title: 'Следващото ниво (Tab)' },
  undoPt: { label: '← Точка', title: 'Махни последната точка (Backspace)' },
  cancel: { label: 'Отказ', title: 'Откажи чертането (Esc)' },
  finish: { label: 'Готово', title: 'Завърши (Enter)' },
  undo: { label: '↶', title: 'Отмени (Ctrl+Z)' },
  redo: { label: '↷', title: 'Повтори (Ctrl+Y)' },
  toElev: { label: 'Към Разгъвката', title: 'Разгъвката на стената на последната точка или под показалеца' },
};
/**
 * Shows the Лента с команди and the buttons of the tool. The buttons are made once and only shown,
 * hidden and turned on or off here: one made anew under a finger would lose its tap.
 */
function renderCommands(shown: boolean): void {
  const bar = $('cmdbar'); bar.hidden = !shown; if (!shown) return;
  if (!bar.childElementCount) {
    bar.innerHTML = (Object.keys(COMMANDS) as Command[]).map((c) => `<button data-cmd="${c}" title="${esc(COMMANDS[c].title)}" aria-label="${esc(COMMANDS[c].title)}">${esc(COMMANDS[c].label)}</button>`).join('');
    bar.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) => b.onclick = () => runCommand(b.dataset.cmd as Command));
  }
  const draft = !!app.draft, level = LEVELS.find((l) => l.id === app.cableLevel)!, these = commandsFor(app.tool, app.viewMode, !drawsStrip() ? null : app.lampKind === 'niche' ? 'niche' : 'profile');
  const state: Partial<Record<Command, { on?: boolean; off?: boolean; label?: string }>> = {
    snap: { on: snapOn() }, level: { label: app.tool === 'zone' ? (app.zoneOn === 'ceiling' ? 'На тавана' : 'На пода') : 'Ниво: ' + level.label.toLowerCase() },
    undoPt: { off: !draft }, cancel: { off: !draft }, finish: { off: !draft, on: draft },
    undo: { off: !undoStack.length }, redo: { off: !redoStack.length },
  };
  bar.querySelectorAll<HTMLButtonElement>('[data-cmd]').forEach((b) => {
    const c = b.dataset.cmd as Command, st = state[c] ?? {}, label = st.label ?? COMMANDS[c].label;
    b.hidden = !these.includes(c); b.disabled = !!st.off; b.classList.toggle('on', !!st.on);
    if (c === 'snap') b.setAttribute('aria-pressed', String(!!st.on));
    if (b.textContent !== label) b.textContent = label;
  });
}
function runCommand(c: Command): void {
  if (c === 'snap') { app.snapOff = !app.snapOff; updateUI(); render(); }
  else if (c === 'level') nextLevel();
  else if (c === 'undoPt') undoPoint();
  else if (c === 'cancel') cancelDraft();
  else if (c === 'finish') finishDraft();
  else if (c === 'undo') undo();
  else if (c === 'redo') redo();
  else toElevation();
}
/** Tab with „Кабел“: the next level of a Cable point; with „Забранена зона“ the ceiling or the floor. */
function nextLevel(): void {
  if (app.tool === 'zone') { app.zoneOn = app.zoneOn === 'ceiling' ? 'floor' : 'ceiling'; updateUI(); render(); toast('Забранена зона ' + (app.zoneOn === 'ceiling' ? 'на тавана' : 'на пода')); return; }
  const i = LEVELS.findIndex((l) => l.id === app.cableLevel), next = LEVELS[(i + 1) % LEVELS.length]!;
  app.cableLevel = next.id; updateUI(); render(); toast('Ниво: ' + next.label.toLowerCase());
}
/** How many лампи light at once: left to the device, a number, or with no limit. */
function lampChoiceHtml(): string {
  const option = (value: string | number, label: string) => `<option value="${value}"${app.vizLamps === value ? ' selected' : ''}>${label}</option>`;
  return `<label class="opt" title="Колко от светналите лампи осветяват около себе си; останалите се виждат само като крушка или линия. ЛЕД лентата заема до 4 места, защото свети от няколко точки, и осветява само ако има място за всички. Повече лампи забавят изгледа, а светлината на най-далечните може да минава през стените.">Осветяват най-много <select id="vizLamps">${option('auto', `Автоматично (${lampLimit('auto', app.phone)})`)}${LAMP_COUNTS.map((n) => option(n, `${n} лампи`)).join('')}${option('all', 'Без ограничение')}</select></label>`;
}
/** „Визуализация“ has no tools: only its начин на показване to choose, „Ден | Вечер“, the групи all at once and, in „Отвътре“, the Стаи to go to. */
function renderLooks(): void {
  const h = $('hud'), rooms = vizRooms(), scrolled = h.querySelector('.rooms')?.scrollLeft ?? 0;
  const seg = (data: string, id: string, label: string, on: boolean) => `<button data-${data}="${id}" class="${on ? 'on' : ''}" aria-pressed="${on}">${label}</button>`;
  h.innerHTML = `<div class="seg" role="group" aria-label="Начин на показване">${LOOKS.map((l) => seg('look', l.id, l.label, app.viz.look === l.id)).join('')}</div>`
    + (isEmptyProject(app.S) ? '<div class="opt">Проектът е празен. Стените се чертаят в Плана или в 3D.</div>'
      // „Нощна схема“ has no day, and „Включи всички“ and „Изгаси всички“ are over its list
      : (app.viz.look === 'scheme' ? '' : `<div class="seg" role="group" aria-label="Ден или вечер">${seg('time', 'day', 'Ден', app.viz.time === 'day')}${seg('time', 'evening', 'Вечер', app.viz.time === 'evening')}</div>
        <button id="vizAllOn">Включи всички</button><button id="vizAllOff">Изгаси всички</button>`) + `<div class="opt" id="vizNote" role="status">${vizNote()}</div>${lampChoiceHtml()}`)
    + (rooms.length ? `<div class="rooms" role="group" aria-label="Стаи">${rooms.map((r) => seg('stand', esc(r.id), esc(r.name), r.here)).join('')}</div>` : '')
    + (app.viz.look === 'inside' && !rooms.length && !isEmptyProject(app.S) ? '<div class="opt">Няма начертани Стаи, затова жилището се вижда отвън.</div>' : '');
  const row = h.querySelector('.rooms'); if (row) row.scrollLeft = scrolled;
  h.querySelectorAll<HTMLButtonElement>('[data-time]').forEach((b) => b.onclick = () => setVizTime(b.dataset.time === 'day' ? 'day' : 'evening'));
  if (!isEmptyProject(app.S) && app.viz.look !== 'scheme') { $('vizAllOn').onclick = () => pressAllViz(true); $('vizAllOff').onclick = () => pressAllViz(false); }
  const lamps = h.querySelector<HTMLSelectElement>('#vizLamps');
  // the menu is made anew without the focus: the arrows turn the scene again
  if (lamps) lamps.onchange = () => setVizLamps(lampChoiceOf(lamps.value));
  h.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((b) => b.onclick = () => setVizLook(lookOf(b.dataset.look)));
  h.querySelectorAll<HTMLButtonElement>('[data-stand]').forEach((b) => b.onclick = () => standInRoom(b.dataset.stand!));
}
function renderHud(): void {
  const own = $('hudSheet'); own.hidden = true; own.innerHTML = '';
  if (showsViz()) { renderLooks(); return; }
  const S = app.S, tool = app.tool;
  // on a wall's face (3D, Разгъвка) a click has a height of its own; on the Plan it has not
  const h = $('hud'); const is3 = app.viewMode !== '2d' || splitOn(); let html = '';
  // with „3D + 2D“ the options are those of both panes: they do not change under the pointer on its way to them
  const elevOnly = app.viewMode === 'elev' && !splitOn();
  const hIn = (id: string, val: number, dis?: boolean) => `<input type="number" id="${id}" step="5" min="0" max="${cm(ceilH(S))}" value="${cm(val)}" ${dis ? 'disabled' : ''} aria-label="Височина в см"> см`;
  if (tool === 'cable') {
    // the level is for the Plan and for a click off the walls in 3D; on the Разгъвка the pointer has a height of its own (§9 т. 3)
    const level = !elevOnly ? `<div class="seg" title="Ниво (Tab)">${LEVELS.map((l) => `<button data-level="${l.id}" class="${app.cableLevel === l.id ? 'on' : ''}">${l.label}</button>`).join('')}</div>` : '';
    html = `<div class="opt">${level}<button id="snapTgl" class="${app.snapOff ? '' : 'on'}" title="Прилепване към поясите. Shift го изключва временно.">Прилепване</button>
      <select id="cabType" aria-label="Тип кабел">${CABLE_TYPES.map((t) => `<option value="${t.id}" ${t.id === app.cableType ? 'selected' : ''}>${t.label}</option>`).join('')}</select>
      ${shows3() ? '<button id="toElev" title="Разгъвката на стената на последната точка или под показалеца">Към Разгъвката</button>' : ''}</div>`;
  } else if (tool === 'panel' || tool === 'frame') {
    const tpl = tool === 'frame' ? `<select id="frameTpl" aria-label="Шаблон на Рамката">${FRAME_TEMPLATES.map((t) => `<option value="${t.id}" ${t.id === app.frameTpl ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select>` : '';
    html = `<div class="opt">${tpl}<span>Височина ${hIn('plH', placeZ(tool), is3 && !app.fixDevH)} от пода</span>${is3 ? `<label><input type="checkbox" id="byClick" ${app.fixDevH ? '' : 'checked'}> по клика</label>` : ''}</div>`;
  } else if (tool === 'box') {
    html = `<div class="opt"><div class="seg"><button id="bpCeil" class="${app.boxPlace === 'ceiling' ? 'on' : ''}">На тавана</button><button id="bpWall" class="${app.boxPlace === 'wall' ? 'on' : ''}">На стена</button></div>
      ${app.boxPlace === 'wall' ? `<span>h ${hIn('plH', placeZ('box'), is3 && !app.fixDevH)}</span>${is3 ? `<label><input type="checkbox" id="byClick" ${app.fixDevH ? '' : 'checked'}> по клика</label>` : ''}` : ''}</div>`;
  } else if (tool === 'outlet') {
    // the Уред of the template comes with the Извод, which takes its height and IP (§7 т. 5)
    const tpl = `<select id="outletTpl" aria-label="Уред на Извода">${templatesOf('direct').map((t) => `<option value="${t.id}" ${t.id === app.outletTpl ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}<option value="none" ${app.outletTpl === 'none' ? 'selected' : ''}>Без Уред</option></select>`;
    const onWall = app.outletPlace === 'wall' || elevOnly;
    html = `<div class="opt">${tpl}${elevOnly ? '' : `<div class="seg"><button id="opWall" class="${app.outletPlace === 'wall' ? 'on' : ''}">На стена</button><button id="opCeil" class="${app.outletPlace === 'ceiling' ? 'on' : ''}">На тавана</button></div>`}
      ${onWall ? `<span>Височина ${hIn('plH', placeZ('outlet'), is3 && !app.fixDevH)} от пода</span>${is3 ? `<label><input type="checkbox" id="byClick" ${app.fixDevH ? '' : 'checked'}> по клика</label>` : ''}` : ''}</div>`;
  } else if (tool === 'light' && !elevOnly) {
    html = `<div class="opt"><div class="seg" role="group" aria-label="Вид на лампата">${LampKindSchema.options.map((k) => `<button data-lamp="${k}" class="${app.lampKind === k ? 'on' : ''}" aria-pressed="${app.lampKind === k}">${LAMP_KINDS[k].button}</button>`).join('')}</div></div>`;
  } else if (tool === 'material') {
    html = `<div class="opt"><div class="seg" role="group" aria-label="Материал">${WallMaterialSchema.options.map((m) => `<button data-mat="${m}" class="${app.material === m ? 'on' : ''}">${WALL_MATERIALS[m]}</button>`).join('')}</div></div>`;
  } else if (tool === 'beam') {
    html = `<div class="opt">Два клика: начало и край на Гредата, на 0 или 90° към стените. Shift изключва прилепването.</div>`;
  } else if (tool === 'ceiling') {
    html = `<div class="opt"><div class="seg" role="group" aria-label="Окачен таван"><button id="ceilPoly" class="${app.ceilingWhole ? '' : 'on'}">По ъгли</button><button id="ceilRoom" class="${app.ceilingWhole ? 'on' : ''}">Цялата Стая</button></div>${app.ceilingWhole ? '' : '<span>Enter или клик на първия ъгъл затваря</span>'}</div>`;
  } else if (tool === 'zone' && !elevOnly) {
    // in the Plan, and off the walls in 3D, the zone is on the ceiling or on the floor (§8 т. 3)
    html = `<div class="opt"><div class="seg" title="Таван или под (Tab)"><button data-zone-on="ceiling" class="${app.zoneOn === 'ceiling' ? 'on' : ''}">На тавана</button><button data-zone-on="floor" class="${app.zoneOn === 'floor' ? 'on' : ''}">На пода</button></div></div>`;
  } else if (tool === 'wall') {
    html = `<div class="opt">Стъпка ${cm(GRID)} см · ${app.ortho ? 'орто' : 'свободно'} · кликнете ъглите по пода, Enter завършва</div>`;
  }
  if (app.viewMode === 'front' && !splitOn()) html = '';
  if (showsSheet() && sheetMode() === 'elev') {
    const f = elevFrame();
    const elev = `<div class="opt">${f ? `<label>Стена <select id="elevWall" aria-label="Стена на Разгъвката">${S.layout.walls.map((w) => `<option value="${esc(w.id)}" ${w.id === f.wall.id ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}</select></label>
      <button id="elevFlip" title="Завърти стената и я виж от другото ѝ Лице (Shift+E)">⟲ Завърти</button><span id="elevFace">${esc(faceLabel(S, f))}</span>
      <button id="elevBack" class="${app.showBack ? 'on' : ''}" aria-pressed="${app.showBack}" title="Показва бледо устройствата и Кабелите от другото Лице на стената">Отзад</button>` : 'Няма стени. Начертайте ги в Плана или в 3D.'}</div>`;
    // beside 3D the choice of the wall is over its own pane; the options of the tool are of both
    if (splitOn()) { own.innerHTML = elev; own.hidden = false; } else html = elev + html;
  }
  h.innerHTML = html;
  const on = (id: string, ev: 'onclick' | 'onchange', fn: (e: Event) => void) => { const e = document.getElementById(id); if (e) e[ev] = fn; };
  const checked = (e: Event) => (e.target as HTMLInputElement).checked;
  const value = (e: Event) => (e.target as HTMLInputElement).value;
  h.querySelectorAll<HTMLButtonElement>('[data-lamp]').forEach((b) => b.onclick = () => { app.lampKind = LampKindSchema.parse(b.dataset.lamp); app.draft = null; updateUI(); renderHud(); setHint(); render(); });
  h.querySelectorAll<HTMLButtonElement>('[data-mat]').forEach((b) => b.onclick = () => { app.material = WallMaterialSchema.parse(b.dataset.mat); renderHud(); render(); });
  h.querySelectorAll<HTMLButtonElement>('[data-zone-on]').forEach((b) => b.onclick = () => { app.zoneOn = b.dataset.zoneOn === 'ceiling' ? 'ceiling' : 'floor'; renderHud(); setHint(); render(); });
  h.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.onclick = () => { app.cableLevel = b.dataset.level as typeof app.cableLevel; renderHud(); setHint(); render(); });
  on('snapTgl', 'onclick', () => { app.snapOff = !app.snapOff; updateUI(); render(); });
  on('cabType', 'onchange', (e) => { app.cableType = value(e); render(); });
  on('toElev', 'onclick', toElevation);
  on('plH', 'onchange', (e) => { const k = app.tool; if (isDeviceTool(k)) app.placeH[k] = clamp((numIn(value(e)) || 0) / 100, 0, ceilH(app.S)); });
  // a new template brings its own height (§7 т. 2)
  on('frameTpl', 'onchange', (e) => { app.frameTpl = value(e) as FrameTemplateId; delete app.placeH.frame; renderHud(); render(); });
  on('outletTpl', 'onchange', (e) => { const v = value(e); app.outletTpl = v === 'none' ? 'none' : ApplianceTemplateSchema.parse(v); delete app.placeH.outlet; renderHud(); render(); });
  on('opWall', 'onclick', () => { app.outletPlace = 'wall'; renderHud(); setHint(); render(); }); on('opCeil', 'onclick', () => { app.outletPlace = 'ceiling'; renderHud(); setHint(); render(); });
  on('byClick', 'onchange', (e) => { app.fixDevH = !checked(e); renderHud(); });
  on('elevWall', 'onchange', (e) => openElevation(value(e)));
  on('elevFlip', 'onclick', turnWall); on('elevBack', 'onclick', () => { app.showBack = !app.showBack; savePref(); clearPointer(); render(); renderSide(); updateUI(); });
  on('ceilPoly', 'onclick', () => { app.ceilingWhole = false; app.draft = null; renderHud(); setHint(); render(); });
  on('ceilRoom', 'onclick', () => { app.ceilingWhole = true; app.draft = null; renderHud(); setHint(); render(); });
  on('bpCeil', 'onclick', () => { app.boxPlace = 'ceiling'; renderHud(); render(); }); on('bpWall', 'onclick', () => { app.boxPlace = 'wall'; renderHud(); render(); });
}
function setHint(): void {
  if (showsViz()) {
    $('coords').textContent = '';
    $('hint').textContent = 'Клик на Клавиш или лампа включва и изключва групата, а клик на Рамка с ключ я показва отблизо. ' + (insideViz() ? 'Влачене оглежда, двоен клик на пода мести, колелце приближава. „Отгоре“ връща погледа отвън.'
      : (app.viz.look === 'scheme' || !drawnRooms(app.S).length ? '' : 'Двоен клик на пода влиза вътре. ') + 'Влачене върти, десен бутон мести, колелце приближава.');
    return;
  }
  const is3 = app.viewMode === '3d', isE = app.viewMode === 'elev', draft = app.draft;
  const H: Partial<Record<ToolId, string>> = {
    select: isE ? 'Клик маркира. Влачене мести елемент или точка по стената. Влачене по празно мести изгледа.' : is3 ? 'Клик маркира. Влачене върти камерата, десен бутон мести, колелце приближава. Маркиран елемент или точка се влачи.' : 'Клик маркира. Влачене мести елемент или точка. Влачене по празно мести плана.',
    wall: isE ? 'Стените се чертаят в Плана или в 3D.' : draft ? 'Следващ ъгъл. Enter или повторен клик завършва. Клик върху началото затваря контура.' : 'Кликнете първия ъгъл на стената по пода.',
    panel: isE ? 'Кликнете на стената, където е таблото.' : 'Кликнете върху лицето на стена, където е таблото.', frame: 'Изберете шаблон и кликнете върху стена за Рамката.',
    box: app.boxPlace === 'wall' || isE ? 'Кликнете върху стена за кутията.' : 'Кликнете на тавана за кутията.',
    outlet: app.outletPlace === 'wall' || isE ? 'Изберете Уред и кликнете върху стена за Извода за кабел.' : 'Изберете Уред и кликнете на тавана за Извода за кабел.', light: app.lampKind === 'niche' ? (isE || is3 ? STRIP_IN_PLAN : draft ? 'Кликнете другия край на лентата по същия край на тавана. Прилепва към ъглите му; Shift изключва прилепването, Esc отказва.' : 'Кликнете край на Окачен таван до стена там, където е захраненият край на лентата.') : app.lampKind === 'profile' ? (isE || is3 ? STRIP_IN_PLAN : draft ? 'Следваща точка на лентата. Enter или повторен клик завършва, Backspace връща точка, Shift изключва прилепването.' : 'Кликнете захранения край на лентата, до който стига Кабелът, после следващите ѝ точки.')
      : isE ? 'Лампата е на тавана: поставете я в Плана или в 3D.' : app.lampKind === 'downlight' ? 'Кликнете на Окачен таван за Луната: тя се вгражда в него.' : 'Кликнете на тавана за Пендела.',
    cable: draft ? (isE ? 'Следваща точка по стената: прилепва към поясите, Shift изключва прилепването. Клик върху елемент завършва.'
      : `Следваща точка: ${LEVELS.find((l) => l.id === app.cableLevel)!.label.toLowerCase()}, Tab сменя нивото. Shift изключва прилепването. Клик върху елемент завършва.`)
      : 'Започнете кабела от табло, кутия или елемент.',
    pan: 'Влачете, за да местите изгледа.',
    beam: isE ? (draft ? 'Кликнете края на Гредата по стената. Esc отказва.' : 'Кликнете началото на Гредата: тя върви по стената под тавана.') : draft ? 'Кликнете края на Гредата. Esc отказва.' : 'Кликнете началото на Гредата по тавана.',
    column: isE ? 'Кликнете по стената: Колоната застава плътно до нея.' : 'Кликнете за Колоната. До стена застава плътно до нея.',
    hole: isE ? 'Кликнете върху Греда, Колона или стоманобетонната стена за Отвора.' : 'Кликнете върху Греда, Колона или стоманобетонна стена за Отвора.',
    material: 'Кликнете върху стена, за да ѝ дадете избрания материал.',
    ceiling: isE ? 'Окаченият таван се чертае в Плана или в 3D.' : app.ceilingWhole ? 'Кликнете в Стая: Окаченият таван я покрива цялата.' : draft ? 'Следващ ъгъл. Enter или клик на първия ъгъл затваря тавана.' : 'Кликнете първия ъгъл на Окачения таван.',
    lining: draft ? 'Кликнете края на Обшивката по същата стена. Esc отказва.' : isE ? 'Кликнете началото на Обшивката по стената: тя е пред това лице.' : 'Кликнете началото на Обшивката по стена, от страната ѝ.',
    zone: draft ? 'Кликнете срещуположния ъгъл на Забранената зона. Esc отказва.' : isE || is3 ? 'Кликнете ъгъл на Забранената зона по стената, тавана или пода.' : `Кликнете ъгъл на Забранената зона ${app.zoneOn === 'ceiling' ? 'на тавана' : 'на пода'}. Tab сменя.`,
  };
  if (app.tool === 'select' && app.mode === 'construction') H.select = isE ? 'Клик маркира Конструкцията или стената. Ръбовете на маркирана Обшивка или Забранена зона се влачат.' : 'Клик маркира Конструкцията или стена. Кабелите и елементите тук не се избират. Маркирана Греда, Колона или Окачен таван се променя с дръжките в Плана.';
  if (app.tool === 'select' && app.mode === 'lighting') {
    H.select = app.viewMode !== '2d' ? 'Групите се свързват в Плана: там Клавишите излизат като квадратчета. Тук групата се сменя в свойствата на лампата и на Рамката.'
      : app.litKey ? 'Кликнете лампите, които Клавишът пали. Втори клик маха лампата от групата. Esc или клик на празно приключва.' : 'Кликнете квадратче на Клавиш, после лампите, които той пали.';
  }
  if (app.viewMode === 'front') {
    $('hint').textContent = app.tool === 'pan' ? H.pan! : 'Клик маркира Апарат или Таблото. Влачене мести Апарат пред друг или в празен ред, а той остава там и когато дървото се промени. Корпусът е в свойствата на Таблото.';
    return;
  }
  $('hint').textContent = H[app.tool] || '';
}
let toastT: ReturnType<typeof setTimeout> | undefined;
/** A short message over the drawing, for `ms`; with `undo`, it has a button „Отмени“ and stays longer. */
export function toast(msg: string, undo?: () => void, ms = undo ? 5000 : 1800): void {
  const t = $('toast'); t.textContent = msg; t.classList.toggle('act', !!undo);
  if (undo) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Отмени';
    b.onclick = () => { t.classList.remove('show', 'act'); undo(); };
    t.append(' ', b);
  }
  t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show', 'act'), ms);
}
/** Hides the message at once: what it tells was taken back. */
export function hideToast(): void { clearTimeout(toastT); $('toast').classList.remove('show', 'act'); }

// view switching
let fitted2 = false;
let fittedE: string | null = null;
let fittedF = false;
/** Puts the panes on the stage: 3D, the sheet, or both side by side, with the one last worked in outlined. */
function layoutPanes(): void {
  const stage = $('stage');
  stage.classList.toggle('split', splitOn()); stage.dataset.pane = app.viewMode === '3d' ? '3d' : 'sheet';
  // „Визуализация“ has the whole stage and no tools beside it
  $('app').classList.toggle('viz', showsViz()); showViz(showsViz());
  // what is only of 3D is over its pane, and among the rest when there is one pane
  const own = $('corner3'); own.hidden = !splitOn();
  if (splitOn()) { own.append($('btnTop'), $('btnXray')); $('sheetTop').append($('draftbar')); } else { $('cmdbar').before($('draftbar')); $('btnFit').before($('btnTop')); $('btnLbl').before($('btnXray')); }
  planEl.hidden = !showsSheet(); if (T3.el) T3.el.hidden = !shows3(); $('labels').hidden = !shows3();
}
export function setView(mode: ViewMode): void {
  if (mode === '3d' && !T3.ok) { toast('3D не е наличен в този браузър'); mode = '2d'; }
  if (mode === 'viz' && !vizReady()) { void openViz(); return; }
  vizAsked = false;
  const sel = app.sel; putView(mode);
  layoutPanes();
  app.hover = null; clearHover3(); clearPointer(); savePref();
  if (showsSheet()) fitSheetOnce();
  if (shows3()) resize3D();
  rebuild(); if (app.sel !== sel) renderSide(); updateUI();
}
/** Fits the sheet on the stage the first time it shows, and the Разгъвка for every other face it is opened on; else, and when the wall is turned, its view stays. */
function fitSheetOnce(): void {
  const m = sheetMode();
  if (m === '2d') { if (!fitted2) { fit2D(); fitted2 = true; } }
  else if (m === 'elev') { const f = elevFrame(); if (f && fittedE !== f.wall.id + f.side) { fit2D(); fittedE = f.wall.id + f.side; } }
  else if (!fittedF) { fit2D(); fittedF = true; }
}
/** „Визуализация“ was asked for and is loading; another view opened meanwhile takes the ask back. */
let vizAsked = false;
/** Opens „Визуализация“ for the first time: the view before it stays until the scene is loaded, and for good when it cannot be shown. */
async function openViz(): Promise<void> {
  vizAsked = true; $('vmV').setAttribute('aria-busy', 'true');
  const wrong = await loadViz();
  $('vmV').removeAttribute('aria-busy');
  if (!vizAsked) return;
  vizAsked = false;
  if (wrong) toast(wrong); else setView('viz');
}
/** „Запази като картинка“, and „PNG“ in „Визуализация“; both wait until the picture is made. */
async function savePicture(): Promise<void> {
  const buttons = [$<HTMLButtonElement>('btnPicture'), $<HTMLButtonElement>('btnPng')];
  for (const b of buttons) b.disabled = true;
  const saved = await saveVizPicture();
  for (const b of buttons) b.disabled = false;
  if (!saved) toast('Картинката не се получи');
}
/** „Визуализация“ from its button and key: again, it goes back to the view it was opened from. */
function toggleViz(): void { setView(showsViz() ? app.viewBack : 'viz'); }
/** 3D alone, from its button and key: they close „3D + 2D“, but from „Визуализация“ it comes back as it was. */
function only3D(): void { if (T3.ok && !showsViz()) app.split = false; setView('3d'); }
/**
 * „3D + 2D“ on or off. Off leaves the view last worked in. The sheet that was on the stage keeps its
 * zoom and what is in its middle; the others, and one that comes beside 3D, are fitted to their new size.
 */
export function toggleSplit(): void {
  if (!T3.ok) { toast('3D не е наличен в този браузър'); return; }
  if (app.phone) return;
  // from „Визуализация“ it comes back when it was on, and is turned on in the view before when it was not
  if (showsViz()) { setView(app.viewBack); if (app.split) return; }
  const m = sheetMode(), was = showsSheet() ? { W: planEl.clientWidth, H: planEl.clientHeight } : null;
  app.split = !app.split;
  if (!was || m !== '2d') fitted2 = false;
  if (!was || m !== 'elev') fittedE = null;
  if (!was || m !== 'front') fittedF = false;
  setView(app.viewMode);
  if (was && showsSheet()) { const v = sheetView(); v.ox += (planEl.clientWidth - was.W) / 2; v.oy += (planEl.clientHeight - was.H) / 2; draw2D(); }
}
/** A press in one of the two panes makes it the one worked in. What is drawn and selected stays. */
function enterPane(e: PointerEvent): void {
  if (!splitOn() || role(e) === 'ignore') return;
  const to: ViewMode | null = e.target === T3.el ? '3d' : planEl.contains(e.target as Node) ? sheetMode() : null;
  if (!to || to === app.viewMode) return;
  // a finger's preview and „Кое?“ in the other pane go; „Избор при препятствие“ stays, so that 3D can be turned to look at the ways
  clearPreview2(); clearPreview3(); closeWhich();
  app.viewMode = to; layoutPanes(); savePref(); render(); updateUI();
}

/** The big Разгъвка of a wall, on the whole stage (§9 т. 2) or beside 3D, on `side` or else the face shown. A Cable being drawn goes on in it. */
export function openElevation(wallId: string, side?: Face): void {
  if (app.elev.wallId !== wallId) { app.elev.wallId = wallId; app.elev.side = app.smallElev?.wallId === wallId ? app.smallElev.side : 1; }
  if (side) app.elev.side = side;
  fittedE = null; setView('elev');
  if (app.sel?.kind === 'wall') renderSide();
}
/** „Завърти“: the wall of the Разгъвка from its other Лице, as near as before and at the same place. */
export function turnWall(): void {
  const f = elevFrame(); if (!f) return;
  const shown = showsSheet() && sheetMode() === 'elev', side = otherFace(f.side);
  app.elev.side = side;
  if (shown) { app.elev.view = turnedView(app.elev.view, f.L, planEl.clientWidth); fittedE = f.wall.id + side; app.hover = null; clearPointer(); render(); updateUI(); } else fittedE = null;
  if (app.sel?.kind === 'wall') renderSide();
}
/**
 * „Към Разгъвката“ of the tool „Кабел“ in 3D (§16 т. 7): the face of the Cable's last point,
 * else the one under the pointer. The Cable being drawn goes on there.
 */
function toElevation(): void {
  const on = faceOfPoint(app.S, lastDraftPt()) ?? faceOfPoint(app.S, pointUnder3());
  if (!on) { toast('Посочете стена или поставете точка на стена'); return; }
  openElevation(on.wallId, on.side);
}

/** Brings the selected object to the middle of the view: the camera in 3D, the Plan in 2D, the Разгъвка or the face it is on. */
export function focusSel(): void {
  const S = app.S, sel = app.sel; if (!sel) return;
  let sheetDone = false;
  if (showsSheet() && sheetMode() === 'front') {
    // an Апарат, a Верига or a Табло is centred in the Изглед отпред; anything else opens the Plan
    const at = frontCentre(S, sel);
    if (at) { center2D(at.x, at.y); sheetDone = true; } else setView('2d');
  }
  let p: { x: number; y: number; z: number } | null = null;
  if (sel.kind === 'device') { const d = devById(S, sel.id); if (d) p = isStrip(d) ? stripMiddle(S, d) : devPos(S, d); }
  else if (sel.kind === 'cable') { const c = cableById(S, sel.id); if (c) p = ptPos(S, c.points[Math.floor((c.points.length - 1) / 2)]!); }
  else if (sel.kind === 'room') { const r = roomById(S, sel.id); if (r?.pts.length) p = { ...polyCentroid(r.pts), z: 0 }; }
  else if (sel.kind === 'beam') { const b = S.beams.find((o) => o.id === sel.id); if (b) p = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2, z: ceilH(S) - b.depth }; }
  else if (sel.kind === 'column') { const c = S.columns.find((o) => o.id === sel.id); if (c) p = { x: c.x, y: c.y, z: ceilH(S) / 2 }; }
  else if (sel.kind === 'hole') { const o = S.holes.find((x) => x.id === sel.id); if (o) p = holePos(S, o); }
  else if (sel.kind === 'ceiling') { const c = S.ceilings.find((x) => x.id === sel.id); if (c) p = { ...polyCentroid(c.pts), z: c.h }; }
  else if (sel.kind === 'lining' || sel.kind === 'zone') {
    const o = sel.kind === 'lining' ? S.linings.find((x) => x.id === sel.id) : S.zones.find((x) => x.id === sel.id);
    const pts = o ? (sel.kind === 'lining' ? liningCorners(S, o as Lining) : zoneCorners(S, o as ForbiddenZone)) : [];
    if (pts.length) p = { x: pts.reduce((a, q) => a + q.x, 0) / pts.length, y: pts.reduce((a, q) => a + q.y, 0) / pts.length, z: o && 'z1' in o ? (o.z1 + o.z2) / 2 : o && 'on' in o && o.on === 'floor' ? 0 : o && 'on' in o && o.on === 'ceiling' ? ceilingHeightAt(S, (o.x1 + o.x2) / 2, (o.y1 + o.y2) / 2) : ceilH(S) / 2 };
  }
  else { const w = wallById(S, sel.id); if (w) p = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2, z: ceilH(S) / 2 }; }
  if (!p) return;
  if (shows3() && T3.ok) focus3(p.x, p.y, p.z);
  if (!showsSheet() || sheetDone) return;
  if (sheetMode() === 'elev') {
    // on the face shown it is centred, else its own face opens, else the Plan, for what is on no wall
    const f = elevFrame(), g = goToOnFace(S, f, sel);
    if (g.go === 'center') { center2D(g.u, f!.H - g.z); return; }
    if (g.go === 'face') { openElevation(g.wallId, g.side); return; }
    setView('2d');
  }
  center2D(p.x, p.y);
}

export function zoomBtn(f: number): void { if (showsViz()) zoomViz(f); else if (app.viewMode === '3d' && T3.ok) dolly3(f); else zoomAt(f, planEl.clientWidth / 2, planEl.clientHeight / 2); }
export function fitBtn(top: boolean): void {
  if (showsViz()) { if (top && insideViz()) leaveViz(); else fitViz(); return; }
  if (T3.ok && (app.viewMode === '3d' || (top && shows3()))) { fit3D(top); return; }
  fitSheet();
}
/** Fits every pane on the stage: another Project is shown. */
export function fitAll(): void {
  openInViz(showsViz()); if (showsViz()) updateUI();
  // the views under „Визуализация“ are fitted too, for when it is closed
  if (showsViz()) { fitted2 = false; fittedE = null; fittedF = false; }
  if ((shows3() || showsViz()) && T3.ok) fit3D(false); if (showsSheet()) fitSheet();
}
function fitSheet(): void {
  fit2D(); const m = sheetMode();
  if (m === '2d') fitted2 = true; else if (m === 'front') fittedF = true;
  // a Project that came after a reload in the Разгъвка is fitted here: the view remembers it
  else { const f = elevFrame(); fittedE = f ? f.wall.id + f.side : null; }
}
function toggleXray(): void { app.xray = !app.xray; savePref(); rebuild(); updateUI(); }
function toggleLabels(): void { app.showLabels = !app.showLabels; savePref(); markDirty3(); draw2D(); updateUI(); }
/** The layer of the belts (§10 т. 7); they show anyway while the tool „Кабел“ is active. */
function toggleBelts(): void { app.showBelts = !app.showBelts; savePref(); render(); updateUI(); }
/** The layer of the zones 0/1/2 in the баня (§10 т. 7). */
function toggleZones(): void { app.showBathZones = !app.showBathZones; savePref(); render(); updateUI(); }

/** The keys that change the view; true when `e` is one. */
function viewKey(e: KeyboardEvent): boolean {
  if (e.key === '3') only3D();
  else if (e.key === '5') toggleSplit();
  else if (e.key === '2') setView('2d');
  else if (e.key.toUpperCase() === 'E' && !e.shiftKey) setView('elev');
  else if (e.key === '4') setView('front');
  else if (e.key === '6') toggleViz();
  else return false;
  return true;
}
/** The keys of „Визуализация“: the view, nearer and farther, the turn and „Побери“. */
function vizKey(e: KeyboardEvent): void {
  if (viewKey(e)) return;
  const turn: Record<string, [number, number]> = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] }, by = turn[e.key];
  if (by) { e.preventDefault(); orbitViz(...by); }
  else if (e.key === '+' || e.key === '=') zoomBtn(1.2);
  else if (e.key === '-' || e.key === '_') zoomBtn(1 / 1.2);
  else if (e.key.toUpperCase() === 'F') fitBtn(e.shiftKey);
}
function bindKeyboard(): void {
  window.addEventListener('keydown', (e) => {
    const ae = document.activeElement as HTMLElement | null; const inField = !!ae && ['INPUT', 'SELECT', 'TEXTAREA'].includes(ae.tagName);
    if (e.key === 'Shift' && !app.shiftDown) { app.shiftDown = true; render(); }
    if (e.key === 'Escape') { if ($('modal').classList.contains('show')) { closeModal(); return; } if (inField) { ae!.blur(); return; } if (showsViz()) { closeFrame(); return; } if (app.draft) cancelDraft(); else { app.sel = null; app.litKey = null; commit(); } return; }
    if (inField || $('modal').classList.contains('show')) return;
    if ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      // in „Визуализация“ who presses them wants a лампа back, not the last change of the drawing
      if (showsViz()) toast('Тук „Отмени“ и „Повтори“ са само с бутоните горе: те връщат промени в Проекта', undefined, 3500);
      else if (e.key.toLowerCase() === 'y' || e.shiftKey) redo(); else undo();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // in „Визуализация“ the keys only look and change the view: none of the tools, nor Delete
    if (showsViz()) { vizKey(e); return; }
    if (e.key === 'Enter') { if (app.draft) { e.preventDefault(); finishDraft(); } return; }
    if (e.key === 'Tab' && (app.tool === 'cable' || app.tool === 'zone')) {
      e.preventDefault(); nextLevel(); return;
    }
    if (e.key === 'Backspace' && app.draft) { e.preventDefault(); undoPoint(); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { if (app.sel) { e.preventDefault(); deleteSelected(); } return; }
    if (e.key === ' ') { app.spaceDown = true; e.preventDefault(); return; }
    if (e.key === '+' || e.key === '=') { zoomBtn(1.2); return; }
    if (e.key === '-' || e.key === '_') { zoomBtn(1 / 1.2); return; }
    if (viewKey(e)) return;
    if (e.key.startsWith('Arrow')) {
      e.preventDefault(); const k = e.key.slice(5); const view = sheetView();
      if (app.viewMode === '3d' && T3.ok) { if (k === 'Left') orbit3(-0.2, 0); if (k === 'Right') orbit3(0.2, 0); if (k === 'Up') orbit3(0, -0.12); if (k === 'Down') orbit3(0, 0.12); }
      else { if (k === 'Left') view.ox += 40; if (k === 'Right') view.ox -= 40; if (k === 'Up') view.oy += 40; if (k === 'Down') view.oy -= 40; draw2D(); }
      return;
    }
    const k = e.key.toUpperCase();
    if (k === 'F') { fitBtn(e.shiftKey); return; }
    if (k === 'E' && e.shiftKey && showsSheet() && sheetMode() === 'elev') { turnWall(); return; }
    if (e.shiftKey) return;
    const t = toolsOf(app.mode).find((t) => t.key === k); if (t) { if (toolShown(t.id)) setTool(t.id); return; }
    if (k === 'G') { app.showGrid = !app.showGrid; setGrid3(app.showGrid); draw2D(); }
    if (k === 'O') { app.ortho = !app.ortho; updateUI(); }
    if (k === 'X') { toggleXray(); }
    if (k === 'N') { toggleLabels(); }
    if (k === 'P') { toggleBelts(); }
    if (k === 'Z') { toggleZones(); }
  });
  window.addEventListener('keyup', (e) => { if (e.key === ' ') app.spaceDown = false; if (e.key === 'Shift' && app.shiftDown) { app.shiftDown = false; render(); } });
  window.addEventListener('blur', () => { app.shiftDown = false; });
}

export function openModal(html: string): void { $('modalBox').innerHTML = html; $('modal').classList.add('show'); }
export function closeModal(): void { $('modal').classList.remove('show'); }
/**
 * Asks for a Project as JSON (pasted or from a file) and hands over the one
 * that passes the schema. The modal lists what is wrong otherwise; `use` may
 * throw ProjectError[] to have them listed too.
 */
export function askJson(title: string, ok: string, use: (p: Project) => void | Promise<void>): void {
  openModal(`<h2>${esc(title)}</h2><p class="muted small">Поставете JSON от „Запази“ или изберете файл.</p><input type="file" id="mFile" accept="application/json,.json"><textarea id="mTxt" placeholder="{ ... }"></textarea><div id="mErr" class="errs small" role="alert" hidden></div><div class="row"><button id="mOk" class="primary">${esc(ok)}</button><button id="mNo">Отказ</button></div>`);
  const apply = async (txt: string) => {
    let raw: unknown; try { raw = JSON.parse(txt); } catch { showImportErrors([{ path: '', message: 'Текстът не е валиден JSON.' }]); return; }
    const r = readProject(raw); if (!r.ok) { showImportErrors(r.errors); return; }
    try { await use(r.project); closeModal(); } catch (errs) { showImportErrors(errs as ProjectError[]); }
  };
  $('mFile').onchange = (e) => { const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => void apply(rd.result as string); rd.readAsText(f); };
  $('mOk').onclick = () => void apply($<HTMLTextAreaElement>('mTxt').value); $('mNo').onclick = closeModal;
}
/** The import modal lists what is wrong with the document; the current Project stays as it is. */
function showImportErrors(errors: ProjectError[]): void {
  $('mErr').innerHTML = schemaErrorsHtml('Проектът не е зареден', errors);
  $('mErr').hidden = false;
}
/** What is wrong with a document against the schema, for the `.errs` box of a modal: `title`, the count and the first 50. */
export function schemaErrorsHtml(title: string, errors: ProjectError[]): string {
  const MAX = 50, more = errors.length - MAX;
  return `<p><b>${esc(title)}</b> · ${errors.length} ${errors.length === 1 ? 'несъответствие' : 'несъответствия'} със схемата</p><ul>${errors.slice(0, MAX).map((e) => `<li>${e.path ? `<code>${esc(e.path)}</code> ` : ''}${esc(e.message)}</li>`).join('')}${more > 0 ? `<li>… и още ${more}</li>` : ''}</ul>`;
}

function bindButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.onclick = () => setMode(b.dataset.mode as Mode));
  $('vm3').onclick = only3D; $('vmS').onclick = toggleSplit; $('vm2').onclick = () => setView('2d'); $('vmE').onclick = () => setView('elev'); $('vmF').onclick = () => setView('front'); $('vmV').onclick = toggleViz;
  // before the pane's own handler, which then draws as the view worked in
  $('stage').addEventListener('pointerdown', enterPane, true);
  $('btnFinish').onclick = finishDraft; $('btnCancel').onclick = cancelDraft; $('btnUndoPt').onclick = undoPoint;
  $('btnUndo').onclick = undo; $('btnRedo').onclick = redo;
  $<HTMLSelectElement>('selShow').onchange = (e) => { const s = e.target as HTMLSelectElement; app.show = s.value as Show; clearPointer(); savePref(); rebuild(); updateUI(); s.blur(); };
  $('btnHide').onclick = () => { app.hideOthers = !app.hideOthers; clearPointer(); savePref(); rebuild(); updateUI(); };
  $('btnPen').onclick = () => { setPenMode(!penMode()); toast(penMode() ? 'Режим писалка: чертае само писалката' : 'Режим писалка е изключен: чертаят и пръстите'); updateUI(); };
  $('btnFit').onclick = () => fitBtn(false); $('btnTop').onclick = () => fitBtn(true);
  $('btnXray').onclick = toggleXray; $('btnLbl').onclick = toggleLabels; $('btnBelts').onclick = toggleBelts; $('btnZones').onclick = toggleZones;
  $('btnOrtho').onclick = () => { app.ortho = !app.ortho; updateUI(); };
  $('zoomIn').onclick = () => zoomBtn(1.25); $('zoomOut').onclick = () => zoomBtn(1 / 1.25);
  $('ceilH').onchange = (e) => { if (!editable()) { updateUI(); return; } pushHistory(); const S = app.S; S.layout.H = clamp((numIn((e.target as HTMLInputElement).value) || 260) / 100, 2, 5); S.devices.forEach((d) => { if (d.z != null) d.z = Math.min(d.z, ceilH(S)); }); commit(); };
  $('projName').onchange = (e) => { if (!editable()) { updateUI(); return; } app.S.name = (e.target as HTMLInputElement).value; commit(); };
  $('modal').addEventListener('click', (e) => { if ((e.target as HTMLElement).id === 'modal') closeModal(); });
  $('btnExport').onclick = () => {
    const S = app.S; const j = JSON.stringify(S, null, 1);
    openModal(`<h2>Запази проекта</h2><p class="muted small">Копирайте текста или свалете файла. Същият текст се отваря с „Отвори“.</p><textarea id="mTxt" readonly>${esc(j)}</textarea><div class="row"><button id="mCopy" class="primary">Копирай</button><button id="mDl">Свали .json</button><button id="mNo">Затвори</button></div>`);
    $('mDl').onclick = () => downloadFile(new Blob([j], { type: 'application/json' }), `${S.name || 'proekt'}.json`);
    $('mCopy').onclick = () => {
      const ta = $<HTMLTextAreaElement>('mTxt'); const fb = () => { ta.focus(); ta.select(); toast('Текстът е маркиран. Натиснете Ctrl+C'); };
      try { navigator.clipboard.writeText(j).then(() => toast('Копирано'), fb); } catch { fb(); }
    };
    $('mNo').onclick = closeModal;
  };
  $('btnImport').onclick = () => editable() && askJson('Отвори проект', 'Зареди', (p) => {
    if (!editable()) return;
    pushHistory(); app.S = p; app.sel = null; app.draft = null; resetViz(); commit(); fitAll(); toast('Проектът е зареден');
  });
  $('btnPicture').onclick = () => void savePicture();
  $('btnRender').onclick = () => void toggleRender();
  $('btnPng').onclick = async () => {
    if (showsViz()) { await savePicture(); return; }
    let url: string; try { url = app.viewMode === '3d' && T3.ok ? snapshot3() : await planPng(); } catch { toast('Снимката не се получи'); return; }
    openModal(`<h2>Снимка на изгледа</h2><p class="muted small">Задръжте или десен клик върху картинката, за да я запазите.</p><img src="${url}" alt="Изглед на инсталацията"><div class="row"><button id="mDl" class="primary">Свали .png</button><button id="mNo">Затвори</button></div>`); $('mNo').onclick = closeModal;
    $('mDl').onclick = () => downloadFile(dataUrlToBlob(url), `${app.S.name || 'plan'}.png`);
  };
}

export function initUI(): void { buildRail(); bindKeyboard(); bindButtons(); }
