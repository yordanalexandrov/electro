// The План as a sheet on the stage: the floor seen from above, world point (x, y) in metres.
import { WALL_MATERIALS } from '@electro/shared/constants.ts';
import { isDeviceTool, isStructureTool, type StructureTool } from './constants.ts';
import { bounds, cableById, devById, distSeg, distToDevice, isStrip, stripLine, nearestWall, projWall, roomAt, roomName, sideOf, snapGrid, wallById } from '@electro/shared/geometry.ts';
import { hitCavityAll, type LiningAt, type ZoneAt } from '@electro/shared/cavity.ts';
import { planPath } from '@electro/shared/planPath.ts';
import { renderPlan } from '@electro/shared/planSvg.ts';
import type { Sheet } from './sheet.ts';
import { applyDrag2, nichePoint, snapCable, stripKind, snapDevicePlace, snapThr, snapWallPoint, stripDrag, stripPoint, thr, type Drag } from './snap.ts';
import { app, snapOn, type Selection, type Snap, focusScene, onStage } from './state.ts';
import { beamEnd, columnCorners, columnPlace, hitStructure, hitStructureAll, isStructureKind, selectableIn, structureEditableIn, type HoleAt } from '@electro/shared/structure.ts';
import { clamp, fmt } from '@electro/shared/util.ts';
import { checkMarks } from '@electro/shared/validate.ts';
import { unresolvedDots } from '@electro/shared/unresolved.ts';
import { isMember, keyUnder } from '@electro/shared/lighting.ts';

/**
 * Every object under (wx, wy), the one a click selects first: the devices, then the Cables, then the
 * Конструкция, then the walls, each nearest first, then the Стая on whose floor it is. In „Конструкция“
 * the devices and the Cables are not selected (§8 т. 2). „Кое?“ offers them all (§16 т. 3).
 */
function hitAll2(wx: number, wy: number): Selection[] {
  const S = app.S, t = thr(), out: Selection[] = [], seen = onStage();
  const nearest = (kind: Selection['kind'], hits: { id: string; d: number }[]) => hits.sort((a, b) => a.d - b.d).forEach((h) => out.push({ kind, id: h.id }));
  if (selectableIn(app.mode, 'device')) nearest('device', S.devices.filter((d) => seen(d.id)).map((d) => ({ id: d.id, d: distToDevice(S, d, wx, wy) })).filter((h) => h.d <= t));
  if (selectableIn(app.mode, 'cable')) {
    nearest('cable', S.cables.filter((c) => seen(c.id)).flatMap((c) => {
      const P = planPath(S, c.points); let d = Infinity;
      for (let i = 1; i < P.length; i++) d = Math.min(d, distSeg(wx, wy, P[i - 1]!.x, P[i - 1]!.y, P[i]!.x, P[i]!.y));
      return d <= t ? [{ id: c.id, d }] : [];
    }));
  }
  out.push(...hitStructureAll(S, wx, wy, t), ...hitCavityAll(S, wx, wy, t));
  nearest('wall', S.layout.walls.map((w) => ({ id: w.id, d: projWall(w, wx, wy).d })).filter((h) => h.d <= t));
  // in „Конструкция“ a click inside an Окачен таван selects it, before the Стая; elsewhere its outline does
  if (app.mode === 'construction') for (const c of hitCavityAll(S, wx, wy, 0, true)) if (c.kind === 'ceiling' && !out.some((o) => o.id === c.id)) out.push(c);
  // a click on the floor of a Стая selects it, to give it a name and a Вид
  const r = roomAt(S, wx, wy); if (r) out.push({ kind: 'room', id: r.id });
  return out;
}

/** The square of a Клавиш under (x, y), when its Рамка is on the drawing. */
const keyAtPoint = (x: number, y: number) => { const k = keyUnder(app.S, app.view.s, x, y); return k && onStage()(k.frame.id) ? k : undefined; };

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
    if (stripKind() === 'niche') { const p = nichePoint(x, y); return 'why' in p ? { x, y, label: p.why } : { x: p.x, y: p.y, label: p.label }; }
    if (stripKind()) return { ...stripPoint(x, y), label: app.draft ? '' : 'начало на ЛЕД лента' };
    if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, x, y); return { x: s.ok ? s.x : x, y: s.ok ? s.y : y, label: s.label }; }
    return null;
  },
  tap({ x, y }) {
    const tool = app.tool;
    if (tool === 'select' && app.mode === 'lighting') {
      // „Осветление“ (§7 т. 4): a click on a Клавиш, then on the lamps and Изводи it switches
      const k = keyAtPoint(x, y); if (k) return { kind: 'key', ref: k.ref };
    }
    if (tool === 'select') return planSheet.choose(hitAll2(x, y)[0] ?? null);
    if (tool === 'beam') { const s = structureSnap('beam', x, y); return { kind: 'beamPt', at: { x: s.x!, y: s.y! } }; }
    if (tool === 'column') return { kind: 'column', at: columnPlace(app.S, x, y, snapThr()) };
    if (tool === 'hole') { const h = holeHost(x, y); return h ? { kind: 'hole', at: h, x, y, z: null } : { kind: 'say', text: 'Кликнете върху Греда, Колона или стоманобетонна стена' }; }
    if (tool === 'material') { const nw = nearestWall(app.S, x, y, snapThr()); return nw ? { kind: 'material', wallId: nw.wall.id } : { kind: 'say', text: 'Кликнете върху стена' }; }
    if (tool === 'ceiling') {
      if (app.ceilingWhole) { const r = roomAt(app.S, x, y); return r ? { kind: 'ceilingRoom', roomId: r.id } : { kind: 'say', text: 'Кликнете в Стая' }; }
      const s = structureSnap('ceiling', x, y); return { kind: 'ceilingPt', at: { x: s.x!, y: s.y!, close: s.close } };
    }
    if (tool === 'lining') { const at = liningAt(x, y); return at ? { kind: 'liningPt', at } : { kind: 'say', text: 'Кликнете върху стена' }; }
    if (tool === 'zone') return { kind: 'zonePt', at: zoneAt(x, y) };
    if (tool === 'wall') return { kind: 'wallPt', at: snapWallPoint(x, y) };
    if (stripKind() === 'niche') { const p = nichePoint(x, y); return 'why' in p ? { kind: 'say', text: p.why } : { kind: 'nichePt', at: p.at }; }
    if (stripKind()) return { kind: 'stripPt', at: stripPoint(x, y) };
    if (isDeviceTool(tool)) { const s = snapDevicePlace(tool, x, y); return s.ok ? { kind: 'place', tool, at: s } : { kind: 'say', text: s.label }; }
    if (tool === 'cable') return { kind: 'cablePt', at: snapCable(x, y) };
    return null;
  },
  pickDrag({ x: wx, y: wy }) {
    const S = app.S, sel = app.sel; const t = thr();
    // the ends of a Греда, the corners of an Окачен таван and a Колона and the Колона itself, in „Конструкция“ (§8 т. 4)
    if (sel && structureEditableIn(app.mode)) {
      const ce = sel.kind === 'ceiling' ? S.ceilings.find((o) => o.id === sel.id) : undefined;
      if (ce) { const i = ce.pts.findIndex(([px, py]) => Math.hypot(px - wx, py - wy) <= t); if (i >= 0) return { kind: 'ceilingCorner', id: ce.id, i }; }
      const b = sel.kind === 'beam' ? S.beams.find((o) => o.id === sel.id) : undefined;
      if (b) { if (Math.hypot(b.x1 - wx, b.y1 - wy) <= t) return { kind: 'beamEnd', id: b.id, end: 1 }; if (Math.hypot(b.x2 - wx, b.y2 - wy) <= t) return { kind: 'beamEnd', id: b.id, end: 2 }; }
      const c = sel.kind === 'column' ? S.columns.find((o) => o.id === sel.id) : undefined;
      if (c) {
        const i = columnCorners(c).findIndex((p) => Math.hypot(p.x - wx, p.y - wy) <= t); if (i >= 0) return { kind: 'columnCorner', id: c.id, i };
        const h = hitStructure(S, wx, wy, 0); if (h?.kind === 'column' && h.id === c.id) return { kind: 'columnMove', id: c.id, x: c.x, y: c.y };
      }
    }
    // the walls of a Свързан Проект are only read (ADR 0002)
    if (sel && sel.kind === 'wall' && !S.sh3d) { const w = wallById(S, sel.id); if (w) { if (Math.hypot(w.x1 - wx, w.y1 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 1 }; if (Math.hypot(w.x2 - wx, w.y2 - wy) <= t) return { kind: 'wallEnd', id: w.id, end: 2 }; } }
    if (sel && sel.kind === 'cable') { const c = cableById(S, sel.id); if (c) { const P = planPath(S, c.points); for (let i = 0; i < P.length; i++) { if (c.points[i]!.kind === 'device') continue; const q = P[i]!; if (Math.hypot(q.x - wx, q.y - wy) <= t) return { kind: 'cablePt', id: c.id, idx: i }; } } }
    const strip = sel?.kind === 'device' && selectableIn(app.mode, 'device') ? devById(S, sel.id) : undefined;
    if (strip && isStrip(strip)) { const i = stripLine(S, strip).findIndex(([x, y]) => Math.hypot(x - wx, y - wy) <= t); if (i >= 0) return { kind: 'stripPt', id: strip.id, i }; }
    // the square of a Клавиш is clicked, not dragged
    if (app.mode === 'lighting' && keyAtPoint(wx, wy)) return null;
    const h = hitAll2(wx, wy)[0];
    if (h && h.kind === 'device') { const d = devById(S, h.id); return d && isStrip(d) ? stripDrag(d) : { kind: 'device', id: h.id }; }
    if (h && isStructureKind(h.kind)) return null;
    if (h && h.kind === 'wall' && sel && sel.kind === 'wall' && sel.id === h.id && !S.sh3d) { const w = wallById(S, h.id)!; return { kind: 'wallMove', id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 }; }
    return null;
  },
  pickAll: (w) => hitAll2(w.x, w.y),
  choose(sel) {
    // with a Клавиш active in „Осветление“ (§7 т. 4), a lamp or an Извод is linked with it, not selected
    const member = app.mode === 'lighting' && sel?.kind === 'device' ? app.S.devices.find((d) => d.id === sel.id && isMember(d)) : undefined;
    return app.litKey && member ? { kind: 'link', memberId: member.id } : { kind: 'select', sel };
  },
  // a click on the floor selects its Стая, under everything else
  background: (s) => s.kind === 'room',
  drag: (d, w, start, keep) => applyDrag2(d, w.x, w.y, start, keep),
  render: (sc) => renderPlan({ ...sc, S: app.S, view: app.view, marks: checkMarks(app.checks, app.sel, app.showAllWarnings), dots: unresolvedDots(app.S), colorBy: app.planColor, bathZones: app.showBathZones, litKey: app.litKey, lit: app.lit, ...focusScene() }),
};

/** What an Отвор clicked at (x, y) goes into: a Колона or a Греда under the pointer, else a стоманобетонна стена by it. */
function holeHost(x: number, y: number): HoleAt | null {
  const S = app.S, h = hitStructure(S, x, y, 0, false);
  if (h && (h.kind === 'beam' || h.kind === 'column')) return { host: h.kind, hostId: h.id };
  const nw = nearestWall(S, x, y, snapThr());
  return nw && nw.wall.material === 'concrete' ? { host: 'wall', hostId: nw.wall.id } : null;
}
/** Where an end of an Обшивка clicked at (x, y) goes: on the wall clicked, or on the wall of the first end; its face is the side clicked. */
function liningAt(x: number, y: number): LiningAt | null {
  const S = app.S, d = app.draft, first = d?.type === 'lining' ? d.pts[0] : undefined;
  const w = first ? wallById(S, first.wallId) : nearestWall(S, x, y, snapThr())?.wall;
  if (!w) return null;
  return { wallId: w.id, t: projWall(w, x, y).t, side: first?.side ?? sideOf(w, x, y) };
}
/** Where a corner of a Забранена зона clicked at (x, y) in the Plan goes: on the ceiling or the floor by the level (§8 т. 3). */
function zoneAt(x: number, y: number): ZoneAt {
  const on = app.zoneOn;
  return snapOn() ? { on, x: snapGrid(x), y: snapGrid(y) } : { on, x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}
/** Where a tool of the Конструкция would act at (x, y), and what it says there. */
function structureSnap(tool: StructureTool, x: number, y: number): Snap {
  const S = app.S;
  if (tool === 'ceiling') {
    if (app.ceilingWhole) { const r = roomAt(S, x, y); return { x, y, label: r ? 'Окачен таван в цялата Стая ' + roomName(S, r) : 'Посочете Стая' }; }
    const d = app.draft, first = d?.type === 'ceiling' && d.pts.length > 2 ? d.pts[0]! : null;
    if (first && Math.hypot(first.x - x, first.y - y) <= snapThr()) return { x: first.x, y: first.y, label: 'затваря тавана', close: true };
    if (snapOn()) {
      // the corners of the Стаи, else the grid
      let best: { x: number; y: number; d: number } | null = null;
      for (const r of S.layout.rooms) for (const [px, py] of r.pts) { const dd = Math.hypot(px - x, py - y); if (dd <= snapThr() && (!best || dd < best.d)) best = { x: px, y: py, d: dd }; }
      if (best) return { x: best.x, y: best.y, label: 'ъгъл на Стая' };
      return { x: snapGrid(x), y: snapGrid(y), label: d?.type === 'ceiling' ? 'следващ ъгъл' : 'първи ъгъл на Окачения таван' };
    }
    return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, label: 'ъгъл' };
  }
  if (tool === 'lining') {
    const at = liningAt(x, y); if (!at) return { x, y, label: 'Посочете стена' };
    const w = wallById(S, at.wallId)!, L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1) || 1, t = snapOn() ? Math.min(1, Math.max(0, snapGrid(at.t * L) / L)) : at.t;
    return { x: w.x1 + (w.x2 - w.x1) * t, y: w.y1 + (w.y2 - w.y1) * t, label: (app.draft?.type === 'lining' ? 'край на Обшивката' : 'начало на Обшивка') + ' по стена ' + w.name };
  }
  if (tool === 'zone') { const at = zoneAt(x, y) as { x: number; y: number }; return { x: at.x, y: at.y, label: 'Забранена зона ' + (app.zoneOn === 'ceiling' ? 'на тавана' : 'на пода') }; }
  if (tool === 'beam') {
    const d = app.draft;
    if (d?.type === 'beam') { const p = beamEnd(S, d.pts[0]!, x, y, snapOn()); return { ...p, label: 'край на Гредата' }; }
    return snapOn() ? { x: snapGrid(x), y: snapGrid(y), label: 'начало на Греда' } : { x, y, label: 'начало на Греда' };
  }
  if (tool === 'column') { const p = columnPlace(S, x, y, snapThr()); return { x: p.x, y: p.y, label: 'Колона' }; }
  if (tool === 'hole') {
    const h = holeHost(x, y);
    const label = !h ? 'Тук не може Отвор' : h.host === 'wall' ? 'Отвор в стена ' + (S.layout.walls.find((w) => w.id === h.hostId)?.name ?? '') : h.host === 'beam' ? 'Отвор в Греда' : 'Отвор в Колона';
    return { x, y, label };
  }
  const nw = nearestWall(S, x, y, snapThr());
  return { x: nw ? nw.x : x, y: nw ? nw.y : y, label: nw ? `стена ${nw.wall.name} → ${WALL_MATERIALS[app.material]}` : 'Посочете стена' };
}
