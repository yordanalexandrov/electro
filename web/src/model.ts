// Project state: history (undo/redo), persistence and mutations.
import { readProject, type CablePoint, type DeviceType, type Project } from '@electro/shared';
import { CABLE_TYPES, LS_KEY, LS_PREF, TYPES, WALL_T } from './constants.ts';
import type { XY } from './geometry.ts';
import { app } from './state.ts';
import { renderSide } from './panel.ts';
import { rebuild, toast, updateUI } from './ui.ts';

let _uid = 0;
export function uid(p: string): string { _uid++; return p + Date.now().toString(36).slice(-4) + _uid.toString(36); }
export function nextName(P: Project, kind: string, short: string): string { P.seq[kind] = (P.seq[kind] || 0) + 1; return short + P.seq[kind]; }

export const undoStack: string[] = [];
export const redoStack: string[] = [];
export function pushHistory(): void { undoStack.push(JSON.stringify(app.S)); if (undoStack.length > 100) undoStack.shift(); redoStack.length = 0; }
export function undo(): void { if (!undoStack.length) return; redoStack.push(JSON.stringify(app.S)); app.S = JSON.parse(undoStack.pop()!); app.draft = null; app.sel = null; commit(); toast('Отменено'); }
export function redo(): void { if (!redoStack.length) return; undoStack.push(JSON.stringify(app.S)); app.S = JSON.parse(redoStack.pop()!); app.draft = null; app.sel = null; commit(); toast('Повторено'); }

let saveT: ReturnType<typeof setTimeout> | undefined;
export function commit(): void {
  clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(LS_KEY, JSON.stringify(app.S)); } catch { /* storage full or blocked */ } }, 300);
  rebuild(); renderSide(); updateUI();
}
export function load(): boolean {
  try {
    const j = localStorage.getItem(LS_KEY); if (!j) return false;
    const r = readProject(JSON.parse(j)); if (r.ok) { app.S = r.project; return true; }
    // keep the rejected buffer next to the key instead of losing it on the next save
    localStorage.setItem(LS_KEY + '.invalid', j); console.warn('Запазеният проект не минава схемата', r.errors);
  } catch { /* corrupt entry */ }
  return false;
}
export function savePref(): void { try { localStorage.setItem(LS_PREF, JSON.stringify({ viewMode: app.viewMode, xray: app.xray, showLabels: app.showLabels })); } catch { /* ignore */ } }
export function loadPref(): void {
  try { const p = JSON.parse(localStorage.getItem(LS_PREF) || 'null'); if (p) { app.viewMode = p.viewMode || app.viewMode; app.xray = !!p.xray; app.showLabels = p.showLabels !== false; } } catch { /* ignore */ }
}

export function addWalls(pts: XY[]): void {
  const S = app.S; pushHistory(); let last = null;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1]!, b = pts[i]!; if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) continue; const w = { id: uid('w'), name: nextName(S, 'wall', 'С'), x1: a.x, y1: a.y, x2: b.x, y2: b.y, th: WALL_T }; S.layout.walls.push(w); last = w; }
  if (last) app.sel = { kind: 'wall', id: last.id };
  commit();
}
/** Where a new device goes: on a wall (wallId, t, side, z) or on the ceiling (x, y, z = null). */
export interface Placement { wallId: string | null; t?: number; side?: number; x?: number; y?: number; z: number | null }
export function addDevice(kind: DeviceType, snap: Placement) {
  const S = app.S; pushHistory(); const T = TYPES[kind];
  const d = { id: uid('d'), type: kind, name: nextName(S, kind, T.short), wallId: snap.wallId, t: snap.t, side: snap.side || 1, x: snap.x, y: snap.y, z: snap.z };
  S.devices.push(d); app.sel = { kind: 'device', id: d.id }; commit(); return d;
}
export function addCable(pts: CablePoint[]) {
  const S = app.S; pushHistory(); const ct = CABLE_TYPES.find((c) => c.id === app.cableType) || CABLE_TYPES[0]!;
  const c = { id: uid('c'), name: nextName(S, 'cable', 'Каб'), type: ct.id, color: ct.color, points: pts };
  S.cables.push(c); app.sel = { kind: 'cable', id: c.id }; commit(); return c;
}
export function deleteSelected(): void {
  const sel = app.sel; if (!sel) return; pushHistory(); const S = app.S;
  if (sel.kind === 'wall') {
    S.layout.walls = S.layout.walls.filter((w) => w.id !== sel.id); S.layout.doors = S.layout.doors.filter((o) => o.wallId !== sel.id);
    const gone = new Set(S.devices.filter((d) => d.wallId === sel.id).map((d) => d.id));
    S.devices = S.devices.filter((d) => !gone.has(d.id));
    S.cables.forEach((c) => { c.points = c.points.filter((p) => !(p.kind === 'wall' && p.wallId === sel.id) && !(p.kind === 'device' && gone.has(p.deviceId))); });
  } else if (sel.kind === 'device') {
    S.devices = S.devices.filter((d) => d.id !== sel.id);
    S.cables.forEach((c) => { c.points = c.points.filter((p) => !(p.kind === 'device' && p.deviceId === sel.id)); });
  } else if (sel.kind === 'cable') { S.cables = S.cables.filter((c) => c.id !== sel.id); }
  S.cables = S.cables.filter((c) => c.points.length >= 2);
  app.sel = null; commit(); toast('Изтрито');
}
