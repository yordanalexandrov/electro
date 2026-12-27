// Project state: history (undo/redo), mutations, and the hook that saves them.
import { CABLE_KIND, type ApplianceTemplate, type CablePoint, type CableSegment, type Device, type DeviceType, type Frame, type Project, type Room, type Wall, type WallMaterial } from '@electro/shared';
import { sectionColour, TYPES, WALL_MATERIALS, WALL_T } from '@electro/shared/constants.ts';
import { cableType, LS_PREF } from './constants.ts';
import { lampIp } from '@electro/shared/bathZones.ts';
import { frameFromTemplate, frameTemplate } from '@electro/shared/frames.ts';
import { devById, deviceRoom, type XY } from '@electro/shared/geometry.ts';
import { connectAppliance, makeAppliance, outletDefaults, type Endpoint } from '@electro/shared/appliances.ts';
import { elevWall } from './elevSheet.ts';
import { remove, removePanel } from '@electro/shared/boards.ts';
import { dropPoints, newSegments } from '@electro/shared/segments.ts';
import { releaseGoneHoles } from '@electro/shared/obstacles.ts';
import { app, geometryOff, sheetMode, showsSheet } from './state.ts';
import { onDrawing } from './phone.ts';
import { pruneGoneWalls } from '@electro/shared/detached.ts';
import { newCeiling, newLining, newZone, type LiningAt, type ZoneAt } from '@electro/shared/cavity.ts';
import { BEAM_DEPTH, BEAM_W, COLUMN_SIZE, dropOnWall, markBeam, markColumn, newHole, removeStructure, setWallMaterial, STRUCTURE_KINDS, MODES, structureEditableIn, type HoleAt } from '@electro/shared/structure.ts';
import { renderSide } from './panel.ts';
import { groupLabel, groupById, keyAt, linkMember, pruneGroups, removeGroup, sameKey, type KeyRef, type LinkResult } from '@electro/shared/lighting.ts';
import { scheduleChecks } from './checksPanel.ts';
import { clearPointer, rebuild, toast, updateUI } from './ui.ts';

let _uid = 0;
export function uid(p: string): string { _uid++; return p + Date.now().toString(36).slice(-4) + _uid.toString(36); }
export function nextName(P: Project, kind: string, short: string): string { P.seq[kind] = (P.seq[kind] || 0) + 1; return short + P.seq[kind]; }

/** What a change to an Изтрит Проект is told. */
export const READ_ONLY_TEXT = 'Проектът е изтрит и е само за четене. „Възстанови“ го връща за редакция.';
/** False, and says so, while the open Project is only read (`app.readOnly`): every change starts by asking. */
export function editable(): boolean {
  if (!app.readOnly) return true;
  toast(READ_ONLY_TEXT);
  return false;
}

/** What a change of the drawing is told in Телефонна подредба. */
const PHONE_TEXT = 'Телефонната подредба е за разглеждане и свойства. Чертежът се променя на таблет или компютър.';
/** False, and says so, in Телефонна подредба: nothing is drawn, moved or deleted on the drawing (§16 т. 9). */
export function geometryEditable(): boolean {
  if (!geometryOff()) return true;
  toast(PHONE_TEXT);
  return false;
}

/** What a change to the layout of a Свързан Проект is told (ADR 0002). */
export const LAYOUT_READ_ONLY = 'Стените идват от Sweet Home 3D: сменят се с „Повторен внос“ или след „Откачи от Sweet Home 3D“ в свойствата на Проекта.';
/** False, and says so, unless the Project is editable and not a Свързан Проект, whose layout changes only with a Повторен внос (§14 т. 6). */
export function layoutEditable(): boolean {
  if (!editable()) return false;
  if (!app.S.sh3d) return true;
  toast(LAYOUT_READ_ONLY); return false;
}

export const undoStack: string[] = [];
export const redoStack: string[] = [];
/** Keeps the Project as it is (or as `before`, taken before a change that may not happen) for undo. */
export function pushHistory(before = JSON.stringify(app.S)): void { if (app.readOnly) return; undoStack.push(before); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; }
export function undo(): void { if (!undoStack.length || !editable()) return; clearPointer(); redoStack.push(JSON.stringify(app.S)); app.S = JSON.parse(undoStack.pop()!); app.draft = null; app.sel = null; app.litKey = null; commit(); toast('Отменено'); }
/** Where the history was when a change began: what `revertChange` takes it back to. */
export interface HistoryMark { undo: number; redo: string[] }
/** `pushHistory` for a change that may yet be taken back (a drag), with the mark to take it back to. */
export function pushHistoryMark(): HistoryMark { const redo = [...redoStack]; pushHistory(); return { undo: undoStack.length, redo }; }
/**
 * Takes back a change begun with `pushHistoryMark` and not yet committed, Redo and all: a drag the
 * system cancelled (§16 т. 2). Nothing changes when the history has moved on since.
 */
export function revertChange(m: HistoryMark): void {
  if (undoStack.length !== m.undo || !m.undo) return;
  app.S = JSON.parse(undoStack.pop()!); redoStack.splice(0, redoStack.length, ...m.redo);
  rebuild(); renderSide(); updateUI();
}
export function redo(): void { if (!redoStack.length || !editable()) return; clearPointer(); undoStack.push(JSON.stringify(app.S)); app.S = JSON.parse(redoStack.pop()!); app.draft = null; app.sel = null; app.litKey = null; commit(); toast('Повторено'); }

let onCommit: () => void = () => {};
/** Called after every commit; the open Project is saved from there (`projects.ts`). */
export function setOnCommit(fn: () => void): void { onCommit = fn; }
export function commit(): void {
  // an Откачен обект dragged onto a wall or deleted lets its gone wall go (§14 т. 14)
  pruneGoneWalls(app.S);
  onCommit();
  rebuild(); renderSide(); updateUI(); scheduleChecks();
}
/** Saves a change the app made itself, with nothing else to redraw: an Прието отклонение whose Проверка now passes. */
export function saveChange(): void { onCommit(); }
export function savePref(): void { try { localStorage.setItem(LS_PREF, JSON.stringify({ mode: app.mode, viewMode: app.viewMode, split: app.split, sheetMode: app.sheetMode, xray: app.xray, showLabels: app.showLabels, showAllWarnings: app.showAllWarnings, showBelts: app.showBelts, showBathZones: app.showBathZones, planColor: app.planColor })); } catch { /* ignore */ } }
export function loadPref(): void {
  try { const p = JSON.parse(localStorage.getItem(LS_PREF) || 'null'); if (p) { app.viewMode = p.viewMode || app.viewMode; app.split = !!p.split; app.sheetMode = p.sheetMode || app.sheetMode; if (MODES.includes(p.mode)) app.mode = p.mode; app.xray = !!p.xray; app.showLabels = p.showLabels !== false; app.showAllWarnings = !!p.showAllWarnings; app.showBelts = !!p.showBelts; app.showBathZones = !!p.showBathZones; app.planColor = p.planColor === 'circuit' ? 'circuit' : 'section'; } } catch { /* ignore */ }
}

export function addWalls(pts: XY[]): void {
  if (!layoutEditable()) return;
  const S = app.S; pushHistory(); let last = null;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1]!, b = pts[i]!; if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) continue; const w = { id: uid('w'), name: nextName(S, 'wall', 'С'), x1: a.x, y1: a.y, x2: b.x, y2: b.y, th: WALL_T, material: 'brick' as const }; S.layout.walls.push(w); last = w; }
  if (last) app.sel = { kind: 'wall', id: last.id };
  commit();
}
/** Where a new device goes: on a wall (wallId, t, side, z) or on the ceiling (x, y, z = null). */
export interface Placement { wallId: string | null; t?: number; side?: number; x?: number; y?: number; z: number | null }
export function addDevice(kind: DeviceType, snap: Placement): Device | null {
  if (!editable()) return null;
  const S = app.S; pushHistory();
  const d = newDevice(S, kind, snap);
  S.devices.push(d); app.sel = { kind: 'device', id: d.id }; commit(); return d;
}
/**
 * A device of `kind` at `snap`, with the defaults of §7 т. 2: a Рамка from the template of the tool „Рамка“,
 * a lamp of the Мощност на лампа of the Project, IP44 in a баня. A Извод за кабел, and the гнездо of a
 * template for a Уред, come with their Уред from the template of the tool (§7 т. 5).
 */
function newDevice(S: Project, kind: DeviceType, snap: Placement): Device {
  const at = { id: uid('d'), wallId: snap.wallId, t: snap.t, side: snap.side || 1, x: snap.x, y: snap.y, z: snap.z };
  const withAppliance = (tpl: ApplianceTemplate): string => { const a = makeAppliance(tpl, uid('u')); S.appliances.push(a); return a.id; };
  if (kind === 'frame') {
    const tpl = frameTemplate(app.frameTpl);
    const room = deviceRoom(S, snap);
    const f: Frame = { ...at, type: kind, name: nextName(S, tpl.seq, tpl.short), ...frameFromTemplate(tpl.id, room?.kind ?? null) };
    const m = f.modules[0];
    if (tpl.appliance && m?.kind === 'socket') m.appliance = withAppliance(tpl.appliance);
    return f;
  }
  const name = nextName(S, kind, TYPES[kind].short);
  if (kind === 'light') return { ...at, type: kind, name, power: S.settings.lampPower, ip: lampIp(deviceRoom(S, snap)?.kind ?? null), group: null };
  if (kind === 'outlet') {
    const tpl = app.outletTpl === 'none' ? null : app.outletTpl;
    const ip = outletDefaults(S, snap, tpl).ip;
    return tpl ? { ...at, type: kind, name, ip, appliance: withAppliance(tpl), group: null } : { ...at, type: kind, name, ip, group: null };
  }
  return { ...at, type: kind, name };
}
/**
 * A new Уред from a template, connected with the Крайна точка `ep` (§7 т. 5); the one there before is left
 * unconnected. A Извод за кабел follows the template as `connectAppliance` says; a Рамка keeps its height
 * and IP, as its other Модули may need them.
 */
export function addAppliance(ep: Endpoint, tpl: ApplianceTemplate): void {
  if (!editable()) return;
  const S = app.S, d = devById(S, ep.deviceId); if (!d) return;
  pushHistory();
  const a = makeAppliance(tpl, uid('u'));
  S.appliances.push(a); connectAppliance(S, ep, a.id); commit();
}
/**
 * A new Cable along `pts`, on the Верига `circuitId` (§6 т. 3: the one of the device it starts from),
 * with the Участъци the choices at the obstacles made (`segs`), the rest by default.
 */
export function addCable(pts: CablePoint[], circuitId: string | null = null, segs: CableSegment[] = []) {
  if (!editable()) return null;
  const S = app.S; pushHistory(); const ct = cableType(app.cableType);
  const c = {
    id: uid('c'), name: nextName(S, 'cable', 'Каб'), kind: CABLE_KIND, cores: ct.cores, section: ct.section,
    segments: newSegments(pts).map((d, i) => segs[i] ?? d), color: sectionColour(ct.section), circuitId, points: pts,
  };
  S.cables.push(c); app.sel = { kind: 'cable', id: c.id }; commit(); return c;
}
// Конструкция (§8): changed only in the mode „Конструкция“; elsewhere it is only read
/** What a change to the Конструкция outside „Конструкция“ is told. */
export const STRUCTURE_READ_ONLY = 'Конструкцията се променя в режим „Конструкция“.';
/** False, and says so, unless the Project is editable and the mode is „Конструкция“. */
export function structureEditable(): boolean {
  if (!editable()) return false;
  if (structureEditableIn(app.mode)) return true;
  toast(STRUCTURE_READ_ONLY); return false;
}
/** A Греда from a to b, of the default width and height (§5). */
export function addBeam(a: XY, b: XY): void {
  if (!structureEditable()) return;
  if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) { toast('Гредата е твърде къса'); return; }
  const S = app.S; pushHistory();
  const beam = { id: uid('b'), name: nextName(S, 'beam', 'Г'), x1: a.x, y1: a.y, x2: b.x, y2: b.y, w: BEAM_W, off: 0, depth: BEAM_DEPTH };
  S.beams.push(beam); app.sel = { kind: 'beam', id: beam.id }; commit();
}
/** A Колона at (x, y), turned by `a`, of the default size. */
export function addColumn(at: { x: number; y: number; a: number }): void {
  if (!structureEditable()) return;
  const S = app.S; pushHistory();
  const c = { id: uid('k'), name: nextName(S, 'column', 'К'), x: at.x, y: at.y, w: COLUMN_SIZE, d: COLUMN_SIZE, a: at.a };
  S.columns.push(c); app.sel = { kind: 'column', id: c.id }; commit();
}
/** An Отвор in a Греда, a Колона or a стоманобетонна стена, clicked at (x, y) and height z (§8 т. 3). */
export function addHole(at: HoleAt, x: number, y: number, z: number | null): void {
  if (!structureEditable()) return;
  const S = app.S, o = newHole(S, at, x, y, z);
  if (!o) { toast('Отвор има само в Греда, Колона или стоманобетонна стена'); return; }
  pushHistory();
  const op = { id: uid('o'), name: nextName(S, 'hole', 'О'), ...o };
  S.holes.push(op); app.sel = { kind: 'hole', id: op.id }; commit();
}
/** An Окачен таван over the polygon `pts` (§8 т. 3), 20 cm under the slab. */
export function addCeiling(pts: [number, number][]): void {
  if (!structureEditable() || !geometryEditable()) return;
  const S = app.S, c = newCeiling(S, pts);
  if (!c) { toast('Окаченият таван има поне три ъгъла'); return; }
  pushHistory();
  const o = { id: uid('t'), name: nextName(S, 'ceiling', 'ОТ'), ...c };
  S.ceilings.push(o); app.sel = { kind: 'ceiling', id: o.id }; commit();
}
/** „Цялата Стая“: an Окачен таван over the whole of a Стая. */
export function addRoomCeiling(r: Room): void { addCeiling(r.pts.map(([x, y]) => [x, y])); }
/** An Обшивка between two clicks on one wall (§8 т. 3), on the face of the first. */
export function addLining(a: LiningAt, b: LiningAt, snap: boolean): void {
  if (!structureEditable()) return;
  const S = app.S, l = newLining(S, a, b, snap);
  if (!l) { toast(a.wallId === b.wallId ? 'Обшивката е твърде къса' : 'Обшивката е по една стена: кликнете края ѝ на същата стена'); return; }
  pushHistory();
  const o = { id: uid('p'), name: nextName(S, 'lining', 'ПО'), ...l };
  S.linings.push(o); app.sel = { kind: 'lining', id: o.id }; commit();
}
/** A Забранена зона between two clicks on one surface (§8 т. 3). */
export function addZone(a: ZoneAt, b: ZoneAt): void {
  if (!structureEditable()) return;
  const S = app.S, z = newZone(S, a, b);
  if (!z) { toast(a.on !== b.on || (a.on === 'wall' && b.on === 'wall' && (a.wallId !== b.wallId || a.side !== b.side)) ? 'Забранената зона е на една повърхност: кликнете втория ъгъл на същото място' : 'Забранената зона е твърде малка'); return; }
  pushHistory();
  const o = { id: uid('z'), name: nextName(S, 'zone', 'ЗЗ'), reason: '', ...z };
  S.zones.push(o); app.sel = { kind: 'zone', id: o.id }; commit();
}
/** „Материал“: the wall takes `m`, unless its Отвори keep it стоманобетон. */
export function setMaterial(w: Wall, m: WallMaterial): void {
  if (!structureEditable() || w.material === m) return;
  // the history keeps only a change that is made: try it on a copy first
  const err = setWallMaterial(structuredClone(app.S), structuredClone(w), m);
  if (err) { toast(err); updateUI(); return; }
  pushHistory(); setWallMaterial(app.S, w, m);
  commit(); toast(`Стена ${w.name}: ${WALL_MATERIALS[m]}`);
}
/** „Отбележи греда“ and „Отбележи колона“ on a wall (§8 т. 3): a Греда or a Колона of its shape, on its own. */
export function markOnWall(w: Wall, what: 'beam' | 'column'): void {
  if (!structureEditable() || !geometryEditable()) return;
  const S = app.S; pushHistory();
  if (what === 'beam') { const b = { id: uid('b'), name: nextName(S, 'beam', 'Г'), ...markBeam(w) }; S.beams.push(b); app.sel = { kind: 'beam', id: b.id }; }
  else { const c = { id: uid('k'), name: nextName(S, 'column', 'К'), ...markColumn(w) }; S.columns.push(c); app.sel = { kind: 'column', id: c.id }; }
  commit();
}

/** What a click on a lamp or a Извод in „Осветление“ did, as the user is told. */
const LINKED: Record<LinkResult, string> = { created: 'Нова група:', added: 'Влезе в', moved: 'Преместено в', removed: 'Излезе от' };
/**
 * A click on the square of a Клавиш in „Осветление“ (§7 т. 4): it becomes the active one and its група,
 * or else its Рамка, is selected; a second click on the active one lets it go.
 */
export function activateKey(ref: KeyRef): void {
  const k = sameKey(app.litKey, ref) ? undefined : keyAt(app.S, ref);
  app.litKey = k ? ref : null;
  const g = groupById(app.S, k?.key.group);
  app.sel = g ? { kind: 'group', id: g.id } : k ? { kind: 'device', id: k.frame.id } : null;
  commit();
  if (k) toast(`Клавиш ${k.number} на ${k.frame.name}: кликнете лампите, които пали`);
}
/** A click on a lamp or a Извод with the active Клавиш (§7 т. 4): one step of undo. */
export function linkActiveKey(memberId: string): void {
  const ref = app.litKey; if (!ref || !editable()) return;
  const S = app.S, before = JSON.stringify(S);
  const r = linkMember(S, ref, memberId); if (!r) return;
  pushHistory(before);
  const g = groupById(S, keyAt(S, ref)?.key.group);
  app.sel = g ? { kind: 'group', id: g.id } : null;
  commit(); toast(LINKED[r] + (g ? ' ' + groupLabel(g) : ''));
}

export function deleteSelected(): void {
  // a Стая comes with the layout and is not deleted here
  const sel = app.sel; if (!sel || sel.kind === 'room' || !editable()) return;
  // the tree of a Табло and the групи are not the drawing: they are changed on a phone too (§16 т. 9)
  if (onDrawing(sel.kind) && !geometryEditable()) return;
  const isStructure = STRUCTURE_KINDS.includes(sel.kind);
  if (isStructure && !structureEditable()) return;
  if (sel.kind === 'wall' && !layoutEditable()) return;
  pushHistory(); const S = app.S, holes = [...S.holes];
  if (isStructure) removeStructure(S, sel);
  else if (sel.kind === 'wall') {
    dropOnWall(S, sel.id);
    S.layout.walls = S.layout.walls.filter((w) => w.id !== sel.id); S.layout.doors = S.layout.doors.filter((o) => o.wallId !== sel.id);
    const gone = new Set(S.devices.filter((d) => d.wallId === sel.id).map((d) => d.id));
    for (const d of S.devices) if (gone.has(d.id) && d.type === 'panel') removePanel(S, d.id);
    S.devices = S.devices.filter((d) => !gone.has(d.id));
    S.cables.forEach((c) => dropPoints(c, (p) => !(p.kind === 'wall' && p.wallId === sel.id) && !(p.kind === 'device' && gone.has(p.deviceId))));
  } else if (sel.kind === 'device') {
    // the Апарати and Вериги of a Табло go with it; its Cables stay without a Верига
    removePanel(S, sel.id);
    S.devices = S.devices.filter((d) => d.id !== sel.id);
    S.cables.forEach((c) => dropPoints(c, (p) => !(p.kind === 'device' && p.deviceId === sel.id)));
  } else if (sel.kind === 'cable') { S.cables = S.cables.filter((c) => c.id !== sel.id); }
  else if (sel.kind === 'breaker' || sel.kind === 'circuit') remove(S, { kind: sel.kind, id: sel.id });
  else if (sel.kind === 'group') removeGroup(S, sel.id);
  // a Кабел through an Отвор that is gone goes straight through with a Пробив (§9 т. 5)
  releaseGoneHoles(S, holes);
  S.cables = S.cables.filter((c) => c.points.length >= 2);
  // a група that lost its last lamp and Клавиш goes with them
  pruneGroups(S); if (app.litKey && !keyAt(S, app.litKey)) app.litKey = null;
  app.sel = null;
  // the wall on the Разгъвка deleted from it: the Разгъвка moves on and says so with the „Изтрито“
  let said = 'Изтрито';
  if (showsSheet() && sheetMode() === 'elev' && sel.kind === 'wall' && sel.id === app.elev.wallId) {
    const w = elevWall(S, app.elev, null, true); app.elev.wallId = w.wallId; app.elev.side = w.side; said = w.notice ?? said;
  }
  commit(); toast(said);
}
