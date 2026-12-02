// The План as a sheet on the stage: the floor seen from above, world point (x, y) in metres.
import { isDeviceTool, isStructureTool, WALL_MATERIALS, type StructureTool } from './constants.ts';
import { bounds, cableById, distSeg, nearestWall, ptRP, roomAt, snapGrid, wallById } from './geometry.ts';
import { renderPlan } from './planSvg.ts';
import type { Sheet } from './sheet.ts';
import { applyDrag2, nearestDevice2, snapCable, snapDevicePlace, snapWallPoint, thr, type Drag } from './snap.ts';
import { app, snapOn, type Selection, type Snap } from './state.ts';
import { beamEnd, columnCorners, columnPlace, hitStructure, isStructureKind, selectableIn, structureEditableIn, type HoleAt } from './structure.ts';
import { clamp, fmt } from './util.ts';
import { checkMarks } from './validate.ts';
import { isMember, keyUnder } from './lighting.ts';

/**
 * What a click at (wx, wy) selects: a device, else a Cable, else the Конструкция, else a wall, else the
 * Стая on whose floor it is. In „Конструкция“ the devices and the Cables are not selected (§8 т. 2).
 */
function hitTest2(wx: number, wy: number): Selection | null {
  const S = app.S; const t = thr();
  if (selectableIn(app.mode, 'device')) { const nd = nearestDevice2(wx, wy, t * 1.6); if (nd) return { kind: 'device', id: nd.dev.id }; }
  let best: { id: string; d: number } | null = null;
  if (selectableIn(app.mode, 'cable')) for (const c of S.cables) { const P = c.points.map((p) => ptRP(S, p)); for (let i = 1; i < P.length; i++) { const d = distSeg(wx, wy, P[i - 1]!.x, P[i - 1]!.y, P[i]!.x, P[i]!.y); if (d <= t && (!best || d < best.d)) best = { id: c.id, d }; } }
  if (best) return { kind: 'cable', id: best.id };
  const st = hitStructure(S, wx, wy, t); if (st) return st;
  const nw = nearestWall(S, wx, wy, t * 1.2); if (nw) return { kind: 'wall', id: nw.wall.id };
  // a click on the floor of a Стая selects it, to give it a name and a Вид
  const r = roomAt(S, wx, wy); if (r) return { kind: 'room', id: r.id };
  return null;
}

export const planSheet: Sheet<Drag> = {
  get view() { return app.view; },
  fit(W, H) {
    const b = bounds(app.S);
    const bw = Math.max(1, b.maxx - b.minx), bh = Math.max(1, b.maxy - b.miny);
    const s = clamp(Math.min((W - 80) / bw, (H - 80) / bh), 15, 600);
    return { s, ox: (W - bw * s) / 2 - b.minx * s, oy: (H - bh * s) / 2 - b.miny * s };
  },
  coords: (w) => `x ${fmt(w.x)}  y ${fmt(w.y)} м`,
  snap({ x, y }) {
    const tool = app.tool;
    if (isStructureTool(tool)) return structureSnap(tool, x, y);
    if (tool === 'wall') return snapWallPoint(x, y);
    if (tool === 'cable') return snapCable(x, y);
    if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, x, y); return { x: s.ok ? s.x : x, y: s.ok ? s.y : y, label: s.label }; }
    return null;
  },
  tap({ x, y }) {
    const tool = app.tool;
    if (tool === 'select' && app.mode === 'lighting') {
      // „Осветление“ (§7 т. 4): a click on a Клавиш, then on the lamps and Изводи it switches
      const k = keyUnder(app.S, app.view.s, x, y); if (k) return { kind: 'key', ref: k.ref };
      const sel = hitTest2(x, y);
      const member = sel?.kind === 'device' ? app.S.devices.find((d) => d.id === sel.id && isMember(d)) : undefined;
      return app.litKey && member ? { kind: 'link', memberId: member.id } : { kind: 'select', sel };
    }
    if (tool === 'select') return { kind: 'select', sel: hitTest2(x, y) };
    if (tool === 'beam') { const s = structureSnap('beam', x, y); return { kind: 'beamPt', at: { x: s.x!, y: s.y! } }; }
    if (tool === 'column') return { kind: 'column', at: columnPlace(app.S, x, y, thr() * 1.5) };
    if (tool === 'hole') { const h = holeHost(x, y); return h ? { kind: 'hole', at: h, x, y, z: null } : { kind: 'say', text: 'Кликнете върху Греда, Колона или стоманобетонна стена' }; }
    if (tool === 'material') { const nw = nearestWall(app.S, x, y, thr() * 1.3); return nw ? { kind: 'material', wallId: nw.wall.id } : { kind: 'say', text: 'Кликнете върху стена' }; }
    if (tool === 'wall') return { kind: 'wallPt', at: snapWallPoint(x, y) };
    if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, x, y); return s.ok ? { kind: 'place', tool, at: s } : { kind: 'say', text: s.label }; }
    if (tool === 'cable') return { kind: 'cablePt', at: snapCable(x, y) };
    return null;
  },
  pickDrag({ x: wx, y: wy }) {
    const S = app.S, sel = app.sel; const t = thr() * 1.4;
    // the ends of a Греда, the corners of a Колона and the Колона itself, in „Конструкция“ (§8 т. 4)
    if (sel && structureEditableIn(app.mode)) {
      const b = sel.kind === 'beam' ? S.beams.find((o) => o.id === sel.id) : undefined;
      if (b) { if (Math.hypot(b.x1 - wx, b.y1 - wy) <= t) return { kind: 'beamEnd', id: b.id, end: 1 }; if (Math.hypot(b.x2 - wx, b.y2 - wy) <= t) return { kind: 'beamEnd', id: b.id, end: 2 }; }
      const c = sel.kind === 'column' ? S.columns.find((o) => o.id === sel.id) : undefined;
      if (c) {
        const i = columnCorners(c).findIndex((p) => Math.hypot(p.x - wx, p.y - wy) <= t); if (i >= 0) return { kind: 'columnCorner', id: c.id, i };
        const h = hitStructure(S, wx, wy, 0); if (h?.kind === 'column' && h.id === c.id) return { kind: 'columnMove', id: c.id, x: c.x, y: c.y };
      }
    }
    if (sel && sel.kind === 'wall') { const w = wallById(S, sel.id); if (w) { if (Math.hypot(w.x1 - wx, w.y1 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 1 }; if (Math.hypot(w.x2 - wx, w.y2 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 2 }; } }
    if (sel && sel.kind === 'cable') { const c = cableById(S, sel.id); if (c) { for (let i = 0; i < c.points.length; i++) { const p = c.points[i]!; if (p.kind === 'device') continue; const q = ptRP(S, p); if (Math.hypot(q.x - wx, q.y - wy) <= t) return { kind: 'cablePt', id: c.id, idx: i }; } } }
    // the square of a Клавиш is clicked, not dragged
    if (app.mode === 'lighting' && keyUnder(S, app.view.s, wx, wy)) return null;
    const h = hitTest2(wx, wy);
    if (h && h.kind === 'device') return { kind: 'device', id: h.id };
    if (h && isStructureKind(h.kind)) return null;
    if (h && h.kind === 'wall' && sel && sel.kind === 'wall' && sel.id === h.id) { const w = wallById(S, h.id)!; return { kind: 'wallMove', id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }; }
    return null;
  },
  drag: (d, w, start) => applyDrag2(d, w.x, w.y, start),
  render: (sc) => renderPlan({ ...sc, S: app.S, view: app.view, marks: checkMarks(app.checks, app.sel, app.showAllWarnings), colorBy: app.planColor, bathZones: app.showBathZones, litKey: app.litKey }),
};

/** What an Отвор clicked at (x, y) goes into: a Колона or a Греда under the pointer, else a стоманобетонна стена by it. */
function holeHost(x: number, y: number): HoleAt | null {
  const S = app.S, h = hitStructure(S, x, y, 0, false);
  if (h && (h.kind === 'beam' || h.kind === 'column')) return { host: h.kind, hostId: h.id };
  const nw = nearestWall(S, x, y, thr() * 1.3);
  return nw && nw.wall.material === 'concrete' ? { host: 'wall', hostId: nw.wall.id } : null;
}
/** Where a tool of the Конструкция would act at (x, y), and what it says there. */
function structureSnap(tool: StructureTool, x: number, y: number): Snap {
  const S = app.S;
  if (tool === 'beam') {
    const d = app.draft;
    if (d?.type === 'beam') { const p = beamEnd(S, d.pts[0]!, x, y, snapOn()); return { ...p, label: 'край на Гредата' }; }
    return snapOn() ? { x: snapGrid(x), y: snapGrid(y), label: 'начало на Греда' } : { x, y, label: 'начало на Греда' };
  }
  if (tool === 'column') { const p = columnPlace(S, x, y, thr() * 1.5); return { x: p.x, y: p.y, label: 'Колона' }; }
  if (tool === 'hole') {
    const h = holeHost(x, y);
    const label = !h ? 'Тук не може Отвор' : h.host === 'wall' ? 'Отвор в стена ' + (S.layout.walls.find((w) => w.id === h.hostId)?.name ?? '') : h.host === 'beam' ? 'Отвор в Греда' : 'Отвор в Колона';
    return { x, y, label };
  }
  const nw = nearestWall(S, x, y, thr() * 1.3);
  return { x: nw ? nw.x : x, y: nw ? nw.y : y, label: nw ? `стена ${nw.wall.name} → ${WALL_MATERIALS[app.material]}` : 'Посочете стена' };
}
