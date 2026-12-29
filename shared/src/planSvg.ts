// План: the 2D top view as SVG markup. A pure function of the Project and the view,
// so the same drawing serves the screen, print and the pictures of the server.
import type { CablePoint, Device, Project, Strip } from './index.ts';
import { CEIL_EPS, GRID, sectionColour, WALL_T } from './constants.ts';
import { cleanPt, type Draft, type PlanView, type Snap } from './drawing.ts';
import { markColour, type Ink } from './ink.ts';
import { devRP, fedPoint, isCeil, isNiche, isStrip, polyCentroid, ptPos, ptRP, roomArea, roomName, stripLine, wallById, wallLen, wallPt, type XY } from './geometry.ts';
import { ZONE_COLOURS, ZONE_OPACITY, zoneShapes } from './bathZones.ts';
import { beamAxis, beamCorners, columnCorners, holePos, type Mode } from './structure.ts';
import { liningCorners, zoneCorners } from './cavity.ts';
import { alongEdge, edgePart, nicheLength, nicheSlot } from './niche.ts';
import { planPath } from './planPath.ts';
import { attrs, badge as badgeSvg, el, lanMark, num, text, unresolvedDot, type TextStyle } from './svg.ts';
import { lineLength, lineText, stripMiddle, stripMount } from './strips.ts';
import { boxAt, patched, Tags, textBox } from './tags.ts';
import { partitionCrossings } from './obstacles.ts';
import { clamp, cm, fmt } from './util.ts';
import { MARK_SIGN, type CheckMark, type Selection } from './validate.ts';
import { cableCircuitColour } from './circuits.ts';
import { focusIds } from './focus.ts';
import { groupById, groupColour, groupMembers, hasKeys, KEY_PX, keyId, keySquares, sameKey, shownGroups, type KeyRef } from './lighting.ts';

export interface PlanScene {
  S: Project;
  /** px per metre and the screen position of the origin */
  view: PlanView;
  /** size of the drawing in px */
  W: number;
  H: number;
  colors: Ink;
  sel: Selection | null;
  draft: Draft | null;
  /** the pointer, snapped */
  snap: Snap | null;
  showGrid: boolean;
  showLabels: boolean;
  /** the last pointer was a finger, with no preview of a tap: the snap mark shows only while drafting */
  byFinger: boolean;
  /** colour of the Cable being drafted */
  draftColor: string;
  /** the draft is a way at an obstacle, pointed at on its card (§9 т. 4): drawn dashed */
  draftDashed?: boolean;
  /** the size of a handle as it is seen, px: by the last pointer (§16 т. 3); 8 unless said, 0 for none (a phone, §16 т. 9) */
  handle?: number;
  /** the marks of the Проверки by object id (§10 т. 6) */
  marks?: Map<string, CheckMark>;
  /** the text in the badge of a mark by object id, instead of its sign: the number of the mark in the Пакет („Е1“, „Н1“, §13 т. 2) */
  markLabels?: Map<string, string>;
  /** the objects with a yellow dot: a Нерешена стойност (§11 т. 4) */
  dots?: Set<string>;
  /** „Цвят на Кабелите“ (§6 т. 6): by the сечение of the Cable or by its Верига; absent, each Cable in its own colour */
  colorBy?: 'section' | 'circuit';
  /** the layer of the zones 0/1/2 in the баня (§10 т. 7) */
  bathZones?: boolean;
  /** „Конструкция | Трасе | Осветление“: in „Конструкция“ the Кабели and the устройства fade (§8 т. 2) */
  mode?: Mode;
  /** the Клавиш being linked with lamps in „Осветление“ (§7 т. 4) */
  litKey?: KeyRef | null;
  /** what „Покажи“ leaves as it is (`focusIds`), null for all; absent, the lighting in „Осветление“ */
  focus?: Set<string> | null;
  /** „Скрий другите“: what is not in `focus` is not drawn, instead of faded */
  hideOthers?: boolean;
  /** the one Осветителна група „Покажи“ is on: only its dashes are drawn */
  onlyGroup?: string | null;
  /** the objects a row of „Сметка“ lights: the other Кабели and устройства fade (§12 т. 9); absent or null for none */
  lit?: Set<string> | null;
  /** the drawing is only looked at, as a picture for Claude: the Кабели and all else are named, clear of each other (`tags.ts`) */
  tags?: boolean;
}

/** How a wall of each Материал is drawn: стоманобетон darker, гипсокартон dashed. */
const wallLook = (m: string, C: Ink): { stroke: string; dash?: string } =>
  m === 'concrete' ? { stroke: C.fg } : m === 'drywall' ? { stroke: C.muted, dash: '6 3' } : { stroke: C.wall };

const deg = (rad: number): number => rad * 180 / Math.PI;
const xy = (p: XY): [number, number] => [p.x, p.y];
const wallWidth = (th: number, s: number): number => Math.max(3, (th || WALL_T) * s);
/** A plus sign of half-size `h` on (x, y). */
const cross = (x: number, y: number, h: number): string => `M${num(x - h)} ${num(y)}H${num(x + h)}M${num(x)} ${num(y - h)}V${num(y + h)}`;

/** How a mark of the Проверки is drawn: the id of its object, its colour and the sign in its badge. */
interface Mark { id: string; colour: string; text: string }

export function renderPlan(sc: PlanScene): string {
  const { S, view, colors: C, sel } = sc, hs = sc.handle ?? 8;
  const toScreen = (x: number, y: number) => ({ x: view.ox + x * view.s, y: view.oy + y * view.s });
  const points = (pts: XY[]) => pts.map((p) => { const q = toScreen(p.x, p.y); return num(q.x) + ',' + num(q.y); }).join(' ');
  const out: string[] = [el('rect', { width: sc.W, height: sc.H, fill: C.paper })];
  const tags = sc.tags ? new Tags() : null;
  const label = (x: number, y: number, str: string, t: TextStyle) => {
    tags?.taken.push(textBox(x, y, str, t));
    out.push(tags ? patched(x, y, str, t, C) : text(x, y, str, t));
  };
  /** The name of what has the outline `pts`: at (x, y), or with `tags` where there is room in it. */
  const areaLabel = (pts: XY[], x: number, y: number, str: string, t: TextStyle, mark?: Mark) => {
    if (tags) tags.areas.push({ name: str, colour: t.fill, pts: pts.map((p) => toScreen(p.x, p.y)), badge: mark && ((bx, by) => badgeSvg(bx, by, mark.id, mark.colour, mark.text, C)) });
    else label(x, y, str, t);
  };
  if (sc.showGrid) grid();
  const markOf = (id: string): Mark | undefined => { const m = sc.marks?.get(id); return m && { id, colour: markColour(m, C), text: sc.markLabels?.get(id) ?? MARK_SIGN[m] }; };
  for (const r of S.layout.rooms) {
    const isSel = !!sel && sel.kind === 'room' && sel.id === r.id, mark = markOf(r.id);
    const outline = isSel ? { stroke: C.acc, 'stroke-width': 3 } : mark ? { stroke: mark.colour, 'stroke-width': 2.5 } : {};
    out.push(el('polygon', { points: points(r.pts.map(([x, y]) => ({ x, y }))), fill: C.floor, 'fill-opacity': 0.75, ...outline }));
    if (!r.pts.length) continue;
    const c = polyCentroid(r.pts), p = toScreen(c.x, c.y);
    if (tags) {
      const pts = r.pts.map(([x, y]) => ({ x, y }));
      areaLabel(pts, p.x, p.y, roomName(S, r) + ' · ' + fmt(r.area ?? roomArea(r)) + ' м²', { fill: C.fg, size: 12, family: C.font, align: 'center', base: 'middle' }, mark);
      continue;
    }
    if (view.s >= 30 && r.area) label(p.x, p.y, fmt(r.area) + ' м²', { fill: C.muted, size: 11, family: C.mono, align: 'center', base: 'middle' });
    if (view.s >= 30 && sc.showLabels && r.name.trim()) label(p.x, p.y - 14, r.name.trim(), { fill: C.fg, size: 12, family: C.font, align: 'center', base: 'middle' });
    if (mark) badge(p.x, p.y + 16, mark);
  }
  // zone 0 is under zone 1 in the plan, so the plan shows zones 2 and 1
  if (sc.bathZones) for (const z of zoneShapes(S)) {
    if (z.zone === 0) continue;
    out.push(el('polygon', { points: points(z.pts), fill: ZONE_COLOURS[z.zone], 'fill-opacity': ZONE_OPACITY[z.zone], stroke: ZONE_COLOURS[z.zone], 'stroke-width': 1, 'data-zone': z.zone }));
  }
  for (const f of S.layout.furniture) {
    const p = toScreen(f.x, f.y);
    out.push(el('rect', { x: -f.w / 2 * view.s, y: -f.d / 2 * view.s, width: f.w * view.s, height: f.d * view.s, transform: `translate(${num(p.x)} ${num(p.y)}) rotate(${num(deg(f.a || 0))})`, fill: 'none', stroke: C.muted, 'stroke-width': 1, 'stroke-dasharray': '3 3', 'stroke-linecap': 'butt' }));
    if (view.s >= 55 && sc.showLabels) out.push(text(p.x, p.y, f.name, { fill: C.muted, size: 10, family: C.font, align: 'center', base: 'middle' }));
  }
  // where a wall a Повторен внос took away was, while Откачени обекти are on it (§14 т. 14): a thin red dash
  for (const w of S.goneWalls) {
    const a = toScreen(w.x1, w.y1), b = toScreen(w.x2, w.y2);
    out.push(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: C.bad, 'stroke-width': 1.5, 'stroke-dasharray': '6 4', 'data-gone-wall': w.id }));
  }
  for (const w of S.layout.walls) {
    const a = toScreen(w.x1, w.y1), b = toScreen(w.x2, w.y2); const isSel = !!sel && sel.kind === 'wall' && sel.id === w.id;
    const lw = wallWidth(w.th, view.s), look = wallLook(w.material, C);
    out.push(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: isSel ? C.acc : look.stroke, 'stroke-width': lw, 'stroke-linecap': look.dash ? 'butt' : 'square', 'stroke-dasharray': look.dash }));
    if (tags) tags.lines.push({ name: w.name + ' · ' + fmt(wallLen(w)) + ' м', colour: C.wall, lines: [[a, b]] });
    else if (view.s >= 30 && wallLen(w) > Math.max(0.45, 70 / view.s)) { // name and length beside the wall, upright
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; const ang = Math.atan2(b.y - a.y, b.x - a.x); const off = lw / 2 + 10;
      const px = m.x - Math.sin(ang) * off, py = m.y + Math.cos(ang) * off;
      let ra = ang; if (ra > Math.PI / 2 || ra < -Math.PI / 2) ra += Math.PI;
      out.push(text(px, py, w.name + ' · ' + fmt(wallLen(w)) + ' м', { fill: C.muted, size: 11, family: C.mono, align: 'center', base: 'middle', transform: `rotate(${num(deg(ra))} ${num(px)} ${num(py)})` }));
    }
    if (isSel && hs > 0) for (const p of [a, b]) out.push(el('circle', { cx: p.x, cy: p.y, r: hs / 2 + 1, fill: C.dev, stroke: C.acc, 'stroke-width': 2 }));
  }
  for (const o of S.layout.doors) { // a gap in the wall, crossed by an accent line
    const w = wallById(S, o.wallId); if (!w) continue; const L = wallLen(w);
    const pa = wallPt(w, clamp(o.t - o.w / 2 / L, 0, 1)), pb = wallPt(w, clamp(o.t + o.w / 2 / L, 0, 1)); const a = toScreen(pa.x, pa.y), b = toScreen(pb.x, pb.y);
    const seg = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    out.push(el('line', { ...seg, stroke: C.paper, 'stroke-width': wallWidth(w.th, view.s) + 2, 'stroke-linecap': 'butt' }));
    out.push(el('line', { ...seg, stroke: C.acc, 'stroke-width': 2, 'stroke-linecap': 'butt' }));
  }
  structure();
  // in „Конструкция“ the installation fades: it is seen, not selected (§8 т. 2)
  const fade = sc.mode === 'construction';
  if (fade) out.push('<g opacity="0.3">');
  // the selected Верига is in its colour and the rest fades (§6 т. 6)
  const shown = sel?.kind === 'circuit' ? sel.id : null;
  const byCircuit = sc.colorBy === 'circuit' || shown !== null;
  const onShown = new Set(shown === null ? [] : S.cables.filter((c) => c.circuitId === shown).flatMap((c) => c.points.flatMap((p) => (p.kind === 'device' ? [p.deviceId] : []))));
  const unlit = (id: string) => !!sc.lit && !sc.lit.has(id);
  const faded = (fade: boolean, draw: () => void) => { if (fade) out.push('<g opacity="0.2">'); draw(); if (fade) out.push('</g>'); };
  // in „Осветление“ what is not lighting fades (§7 т. 4), and what „Покажи“ is not on
  const lighting = sc.mode === 'lighting';
  const focus = sc.focus !== undefined ? sc.focus : lighting ? focusIds(S, 'lighting') : null;
  const outside = (id: string) => !!focus && !focus.has(id), hidden = (id: string) => !!sc.hideOthers && outside(id);
  for (const c of S.cables) {
    if (hidden(c.id)) continue;
    const color = byCircuit ? cableCircuitColour(S, c, C.muted) : sc.colorBy === 'section' ? sectionColour(c.section) : c.color;
    faded(outside(c.id) || (shown !== null && c.circuitId !== shown) || unlit(c.id), () => cable(color, c.points, !!sel && sel.kind === 'cable' && sel.id === c.id, markOf(c.id), sc.dots?.has(c.id)));
    tags?.lines.push({ name: c.name || c.id, colour: color, lines: [planPath(S, c.points).map((q) => toScreen(q.x, q.y))] });
  }
  // the ЛЕД ленти first: the процеп of a Ниша would cover the devices on its wall
  for (const d of [...S.devices.filter(isStrip), ...S.devices.filter((o) => !isStrip(o))]) if (!hidden(d.id)) faded(outside(d.id) || (shown !== null && !onShown.has(d.id)) || unlit(d.id), () => device(d, !!sel && sel.kind === 'device' && sel.id === d.id, markOf(d.id)));
  groups();
  if (fade) out.push('</g>');
  if (tags) out.push(tags.render(sc.W, sc.H, C));
  const snap = sc.snap;
  if (sc.draft) draft(sc.draft, snap);
  if (snap && (!sc.byFinger || sc.draft)) snapMark(snap);
  const o = toScreen(0, 0);
  out.push(el('path', { d: cross(o.x, o.y, 8), stroke: C.gM, 'stroke-width': 1 }));
  // lines end and join round unless they say otherwise, as the canvas Plan drew them
  return `<g stroke-linecap="round" stroke-linejoin="round">${out.join('')}</g>`;

  /**
   * The Осветителни групи (§7 т. 4): dashes from each Клавиш to the lamps it switches, for the групи
   * shown; in „Осветление“ also the Клавиши as numbered squares out of their Рамка.
   */
  function groups(): void {
    const show = sc.onlyGroup ? new Set([sc.onlyGroup]) : shownGroups(S, sel, lighting), squares = keySquares(S, view.s).filter((k) => !hidden(k.frame.id));
    for (const k of squares) {
      const g = k.key.group !== null && show.has(k.key.group) ? groupById(S, k.key.group) : undefined; if (!g) continue;
      // from the square of the Клавиш in „Осветление“, else from its Рамка, as the squares are not drawn there
      const from = lighting ? k : devRP(S, k.frame), a = toScreen(from.x, from.y);
      for (const lamp of groupMembers(S, g.id)) {
        if (hidden(lamp.id)) continue;
        const p = isStrip(lamp) ? stripMiddle(S, lamp) : devRP(S, lamp), b = toScreen(p.x, p.y);
        out.push(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: groupColour(g), 'stroke-width': 1.5, 'stroke-dasharray': '5 4', 'data-link': `${keyId(k.ref)}-${lamp.id}` }));
      }
    }
    if (!lighting) return;
    for (const k of squares) {
      const g = groupById(S, k.key.group), a = toScreen(k.x, k.y), on = sameKey(sc.litKey, k.ref);
      out.push(el('rect', {
        x: a.x - KEY_PX / 2, y: a.y - KEY_PX / 2, width: KEY_PX, height: KEY_PX, rx: 2, fill: g ? groupColour(g) : C.dev,
        stroke: on ? C.acc : g ? C.fg : C.bad, 'stroke-width': on ? 3 : 1.5, 'stroke-dasharray': g ? undefined : '3 2', 'data-key': keyId(k.ref),
      }));
      out.push(text(a.x, a.y + 0.5, String(k.number), { fill: g ? C.paper : C.fg, size: 10, family: C.mono, align: 'center', base: 'middle', bold: true }));
    }
  }
  /** A square handle on a screen point, as the corners and ends of the Конструкция have. */
  function handle(p: XY): void { if (hs > 0) out.push(el('rect', { x: p.x - hs / 2, y: p.y - hs / 2, width: hs, height: hs, fill: C.dev, stroke: C.acc, 'stroke-width': 2, class: 'handle' })); }
  /**
   * Окачени тавани (an outline in long dashes, with their height), Обшивки (a strip in front of the
   * wall), Забранени зони (red), Греди (dashed: they hang under the ceiling), Колони (filled) and
   * Отвори (rings), with their handles.
   */
  function structure(): void {
    for (const c of S.ceilings) {
      const isSel = !!sel && sel.kind === 'ceiling' && sel.id === c.id, mark = markOf(c.id), pts = c.pts.map(([x, y]) => ({ x, y }));
      out.push(el('polygon', { points: points(pts), fill: C.acc, 'fill-opacity': isSel ? 0.12 : 0.05, stroke: isSel ? C.acc : mark ? mark.colour : C.muted, 'stroke-width': isSel ? 2.5 : 1.5, 'stroke-dasharray': '12 4 2 4', 'data-ceiling': c.id }));
      if (sc.showLabels && view.s >= 30) { const m = polyCentroid(c.pts), q = toScreen(m.x, m.y); areaLabel(pts, q.x, q.y + 28, c.name + ' · ' + cm(c.h) + ' см', { fill: C.muted, size: 11, family: C.mono, align: 'center', base: 'middle' }, mark); }
      if (mark && !tags) { const m = polyCentroid(c.pts), q = toScreen(m.x, m.y); badge(q.x, q.y + 44, mark); }
      if (isSel) pts.forEach((p) => handle(toScreen(p.x, p.y)));
    }
    for (const l of S.linings) {
      const isSel = !!sel && sel.kind === 'lining' && sel.id === l.id, pts = liningCorners(S, l); if (!pts.length) continue;
      out.push(el('polygon', { points: points(pts), fill: C.muted, 'fill-opacity': l.insulation ? 0.45 : 0.25, stroke: isSel ? C.acc : C.fg, 'stroke-width': isSel ? 2.5 : 1, 'data-lining': l.id }));
    }
    for (const z of S.zones) {
      const isSel = !!sel && sel.kind === 'zone' && sel.id === z.id, pts = zoneCorners(S, z); if (!pts.length) continue;
      out.push(el('polygon', { points: points(pts), fill: C.bad, 'fill-opacity': z.on === 'ceiling' ? 0.08 : 0.15, stroke: isSel ? C.acc : C.bad, 'stroke-width': isSel ? 2.5 : 1.5, 'stroke-dasharray': z.on === 'ceiling' ? '7 5' : z.on === 'floor' ? '2 4' : undefined, 'data-zone-id': z.id }));
      if (sc.showLabels && view.s >= 30 && z.on !== 'wall') { const q = toScreen((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2); areaLabel(pts, q.x, q.y, z.name, { fill: C.bad, size: 11, family: C.mono, align: 'center', base: 'middle' }); }
    }
    for (const b of S.beams) {
      const isSel = !!sel && sel.kind === 'beam' && sel.id === b.id, mark = markOf(b.id);
      out.push(el('polygon', { points: points(beamCorners(b)), fill: C.wall, 'fill-opacity': 0.12, stroke: isSel ? C.acc : mark ? mark.colour : C.fg, 'stroke-width': isSel ? 2.5 : 1.5, 'stroke-dasharray': '8 4' }));
      const ax = beamAxis(b), m = toScreen((ax.x1 + ax.x2) / 2, (ax.y1 + ax.y2) / 2);
      if (sc.showLabels && view.s >= 30) areaLabel(beamCorners(b), m.x, m.y, b.name, { fill: C.fg, size: 11, family: C.mono, align: 'center', base: 'middle' });
      if (isSel) { handle(toScreen(b.x1, b.y1)); handle(toScreen(b.x2, b.y2)); }
    }
    for (const c of S.columns) {
      const isSel = !!sel && sel.kind === 'column' && sel.id === c.id, mark = markOf(c.id), corners = columnCorners(c);
      out.push(el('polygon', { points: points(corners), fill: C.wall, stroke: isSel ? C.acc : mark ? mark.colour : C.fg, 'stroke-width': isSel ? 2.5 : 1.5 }));
      if (sc.showLabels && view.s >= 30) { const m = toScreen(c.x, c.y); areaLabel(corners, m.x, m.y, c.name, { fill: tags ? C.fg : C.dev, size: 10, family: C.mono, align: 'center', base: 'middle' }); }
      if (isSel) corners.forEach((p) => handle(toScreen(p.x, p.y)));
    }
    for (const o of S.holes) {
      const isSel = !!sel && sel.kind === 'hole' && sel.id === o.id, p = holePos(S, o), q = toScreen(p.x, p.y);
      const r = Math.max(4, o.dia / 2 * view.s);
      if (isSel) out.push(el('circle', { cx: q.x, cy: q.y, r: r + 5, fill: C.acc, 'fill-opacity': 0.3 }));
      out.push(el('circle', { cx: q.x, cy: q.y, r, fill: C.paper, stroke: o.status === 'permitted' ? C.warn : C.fg, 'stroke-width': 2 }));
      tags?.taken.push(boxAt(q.x, q.y, r + 2));
      const mark = markOf(o.id);
      if (mark) badge(q.x + r + 6, q.y - r - 6, mark);
    }
  }

  /** What is being drawn, up to the snapped pointer. */
  function draft(dr: Draft, snap: Snap | null): void {
    const at = snap && snap.x != null ? { x: snap.x, y: snap.y! } : null;
    if (dr.type === 'ceiling') {
      const pts = at ? [...dr.pts, at] : dr.pts;
      out.push(el('polygon', { points: points(pts), fill: C.acc, 'fill-opacity': 0.1, stroke: C.acc, 'stroke-width': 2, 'stroke-dasharray': '12 4 2 4' }));
      for (const p of dr.pts) { const q = toScreen(p.x, p.y); out.push(el('circle', { cx: q.x, cy: q.y, r: 4, fill: C.acc })); }
      return;
    }
    if (dr.type === 'strip') {
      const pts = at ? [...dr.pts, at] : dr.pts, a = pts[pts.length - 2], b = pts[pts.length - 1]!;
      out.push(el('polyline', { points: points(pts), fill: 'none', stroke: C.acc, 'stroke-width': 4, 'stroke-linejoin': 'round' }));
      for (const p of dr.pts) { const q = toScreen(p.x, p.y); out.push(el('circle', { cx: q.x, cy: q.y, r: 4, fill: C.acc })); }
      if (a) { const m = toScreen((a.x + b.x) / 2, (a.y + b.y) / 2); out.push(text(m.x, m.y - 12, lineText(lineLength(pts.map((p) => [p.x, p.y])), S.settings.stripPower), { fill: C.fg, size: 12, family: C.mono, align: 'center', base: 'bottom' })); }
      return;
    }
    if (dr.type === 'niche') {
      const a = dr.pts[0]!, c = S.ceilings.find((o) => o.id === a.ceilingId), part = c && edgePart(c, a.edge, a.along, a.along); if (!part) return;
      const b = at ?? part[0], p = toScreen(part[0].x, part[0].y), q = toScreen(b.x, b.y);
      out.push(el('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, stroke: C.acc, 'stroke-width': 5 }), el('circle', { cx: p.x, cy: p.y, r: 4, fill: C.acc }));
      const to = alongEdge(c, a.edge, b.x, b.y, null), long = nicheLength(S, c, a.edge, Math.min(a.along, to), Math.max(a.along, to));
      if (at) out.push(text((p.x + q.x) / 2, (p.y + q.y) / 2 - 12, lineText(long, S.settings.stripPower), { fill: C.fg, size: 12, family: C.mono, align: 'center', base: 'bottom' }));
      return;
    }
    if (dr.type === 'zone') {
      const a = dr.pts[0]!;
      if (a.on !== 'wall' && at) out.push(el('polygon', { points: points([{ x: a.x, y: a.y }, { x: at.x, y: a.y }, at, { x: a.x, y: at.y }]), fill: C.bad, 'fill-opacity': 0.15, stroke: C.bad, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' }));
      if (a.on !== 'wall') { const q = toScreen(a.x, a.y); out.push(el('circle', { cx: q.x, cy: q.y, r: 4, fill: C.bad })); }
      return;
    }
    if (dr.type === 'lining') {
      const a = dr.pts[0]!, w = wallById(S, a.wallId); if (!w) return;
      const pa = toScreen(...xy(wallPt(w, a.t))), pb = at ? toScreen(at.x, at.y) : pa;
      out.push(el('line', { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, stroke: C.acc, 'stroke-opacity': 0.7, 'stroke-width': Math.max(4, 0.08 * view.s), 'stroke-linecap': 'butt' }));
      out.push(el('circle', { cx: pa.x, cy: pa.y, r: 4, fill: C.acc }));
      return;
    }
    if (dr.type === 'beam') {
      const a = dr.pts[0]!, b = snap && snap.x != null ? { x: snap.x, y: snap.y! } : null;
      if (b) {
        const sa = toScreen(a.x, a.y), sb = toScreen(b.x, b.y);
        out.push(el('line', { x1: sa.x, y1: sa.y, x2: sb.x, y2: sb.y, stroke: C.acc, 'stroke-opacity': 0.7, 'stroke-width': Math.max(3, 0.25 * view.s), 'stroke-linecap': 'butt', 'stroke-dasharray': '8 4' }));
        out.push(text((sa.x + sb.x) / 2, (sa.y + sb.y) / 2 - 12, fmt(Math.hypot(a.x - b.x, a.y - b.y)) + ' м', { fill: C.fg, size: 12, family: C.mono, align: 'center', base: 'bottom' }));
      }
      const q = toScreen(a.x, a.y); out.push(el('circle', { cx: q.x, cy: q.y, r: 4, fill: C.acc }));
      return;
    }
    if (dr.type === 'wall') {
      const pts = dr.pts.slice(); if (snap) pts.push(snap as XY);
      out.push(el('polyline', { points: points(pts), fill: 'none', stroke: C.acc, 'stroke-opacity': 0.7, 'stroke-width': wallWidth(WALL_T, view.s), 'stroke-linecap': 'square' }));
      if (pts.length >= 2) { const a = pts[pts.length - 2]!, b = pts[pts.length - 1]!; const m = toScreen((a.x + b.x) / 2, (a.y + b.y) / 2); out.push(text(m.x, m.y - 12, fmt(Math.hypot(a.x - b.x, a.y - b.y)) + ' м', { fill: C.fg, size: 12, family: C.mono, align: 'center', base: 'bottom' })); }
      for (const p of dr.pts) { const q = toScreen(p.x, p.y); out.push(el('circle', { cx: q.x, cy: q.y, r: 4, fill: C.acc })); }
    } else if (dr.type === 'cable') {
      const pts = dr.pts.slice(); if (snap) pts.push(snap.kind ? cleanPt(snap) : snap as CablePoint);
      cable(sc.draftColor, pts, true, undefined, sc.draftDashed);
    }
  }
  /** A crosshair on the snapped point, with what it snapped to. */
  function snapMark(sn: Snap): void {
    const p = sn.kind ? ptRP(S, cleanPt(sn)) : sn as XY; const s = toScreen(p.x, p.y);
    out.push(el('circle', { cx: s.x, cy: s.y, r: 8, fill: 'none', stroke: C.acc, 'stroke-width': 1.5 }));
    out.push(el('path', { d: cross(s.x, s.y, 12), stroke: C.acc, 'stroke-width': 1.5 }));
    if (sn.label) out.push(text(s.x + 12, s.y - 8, sn.label, { fill: C.fg, size: 11, family: C.font, align: 'left', base: 'bottom' }));
  }
  /** Lines every 10 cm (every 50 cm when zoomed out), whole metres stronger, on whole pixels. */
  function grid(): void {
    const step = view.s >= 40 ? GRID : 0.5;
    const axis = (from: number, to: number, line: (v: number, major: boolean) => void) => {
      // stepped by adding, as the canvas Plan did, so every line lands on the same pixel
      for (let v = Math.floor(from / step) * step; v <= to; v += step) line(v, Math.abs(v - Math.round(v)) < 1e-6);
    };
    axis(-view.ox / view.s, (sc.W - view.ox) / view.s, (x, major) => { const sx = Math.round(toScreen(x, 0).x) + 0.5; out.push(el('line', { x1: sx, y1: 0, x2: sx, y2: sc.H, stroke: major ? C.gM : C.gm, 'stroke-width': 1 })); });
    axis(-view.oy / view.s, (sc.H - view.oy) / view.s, (y, major) => { const sy = Math.round(toScreen(0, y).y) + 0.5; out.push(el('line', { x1: 0, y1: sy, x2: sc.W, y2: sy, stroke: major ? C.gM : C.gm, 'stroke-width': 1 })); });
  }

  /** The badge of a Проверка: a dot in its colour with „!“, or „✓“ when accepted. */
  function badge(x: number, y: number, m: Mark): void { tags?.taken.push(boxAt(x, y, 8)); out.push(badgeSvg(x, y, m.id, m.colour, m.text, C)); }

  /** A device as its symbol; wall devices are turned to face out of their wall. */
  function device(d: Device, isSel: boolean, mark?: Mark): void {
    if (isStrip(d)) { strip(d, isSel, mark); return; }
    const p = devRP(S, d), s = toScreen(p.x, p.y); const r = Math.max(6, Math.min(16, 0.12 * view.s));
    tags?.taken.push(boxAt(s.x, s.y, r * 1.3));
    let ang = 0; if (d.wallId) { const w = wallById(S, d.wallId); if (w) ang = Math.atan2(w.y2 - w.y1, w.x2 - w.x1) + ((d.side || 1) < 0 ? Math.PI : 0); }
    const turned = d.type === 'panel' || d.type === 'frame' || d.type === 'outlet';
    out.push(`<g${attrs({ transform: `translate(${num(s.x)} ${num(s.y)}) rotate(${turned ? num(deg(ang)) : 0})` })}>`);
    const sym = { fill: C.dev, stroke: C.fg, 'stroke-width': 1.8 }, line = { fill: 'none', stroke: C.fg, 'stroke-width': 1.8 };
    if (isSel) out.push(el('circle', { r: r * 1.9, fill: C.acc, 'fill-opacity': 0.3 }));
    if (d.type === 'panel') {
      out.push(el('rect', { x: -r * 1.3, y: -r * 0.8, width: r * 2.6, height: r * 1.6, fill: C.fg }));
      out.push(text(0, 1, 'Т', { fill: C.dev, size: Math.round(r * 1.1), family: C.font, align: 'center', base: 'middle', bold: true }));
    } else if (d.type === 'box') {
      out.push(el('rect', { x: -r * 0.75, y: -r * 0.75, width: r * 1.5, height: r * 1.5, transform: 'rotate(45)', ...sym }));
      out.push(el('circle', { r: r * 0.25, fill: C.fg }));
    } else if (d.type === 'frame') {
      // the Модули side by side along the wall: a гнездо, a ключ with a tick per Клавиш, or a LAN розетка as a triangle
      if (!d.modules.length) out.push(el('rect', { x: -r, y: -r * 0.6, width: r * 2, height: r * 1.2, ...sym, 'stroke-dasharray': '3 2' }));
      d.modules.forEach((m, i) => {
        const x = (i - (d.modules.length - 1) / 2) * r * 2.4;
        if (m.kind === 'socket') {
          out.push(el('circle', { cx: x, r, ...sym }));
          out.push(el('path', { d: `M${num(x - r * 0.5)} 0H${num(x + r * 0.5)}M${num(x)} ${num(-r)}V${num(-r * 1.7)}`, ...line }));
        } else if (m.kind === 'lan') {
          out.push(el('path', { d: lanMark(x, 0, r), ...sym, 'data-module': 'lan' }));
        } else {
          out.push(el('circle', { cx: x, r: r * 0.8, ...sym }));
          const ticks = m.keys.map((_, k) => `L${num(x + r * 1.1 + k * r * 0.4)} ${num(-r * 1.4 + k * r * 0.3)}`);
          out.push(el('path', { d: `M${num(x)} 0L${num(x + r * 1.1)} ${num(-r * 1.4)}${ticks.join('')}`, ...line }));
        }
      });
    } else if (d.type === 'outlet') {
      // Извод за кабел: a box with the cable coming out of it
      out.push(el('rect', { x: -r * 0.8, y: -r * 0.8, width: r * 1.6, height: r * 1.6, ...sym }));
      out.push(el('path', { d: `M0 ${num(r * 0.4)}V${num(-r * 1.6)}M${num(-r * 0.4)} ${num(-r * 1.2)}L0 ${num(-r * 1.6)}L${num(r * 0.4)} ${num(-r * 1.2)}`, ...line }));
    } else if (d.type === 'light') {
      // a Пендел is a circle with a cross, a Луна one circle in another
      const k = r * 0.6;
      out.push(el('circle', { r: r * 0.85, ...sym }));
      if (d.kind === 'downlight') out.push(el('circle', { r: r * 0.4, fill: C.fg }));
      else out.push(el('path', { d: `M${num(-k)} ${num(-k)}L${num(k)} ${num(k)}M${num(k)} ${num(-k)}L${num(-k)} ${num(k)}`, ...line }));
    }
    out.push('</g>');
    if (mark) {
      out.push(el('circle', { cx: s.x, cy: s.y, r: r * 1.6, fill: 'none', stroke: mark.colour, 'stroke-width': 2.5 }));
      badge(s.x + r * 1.2, s.y - r * 1.2, mark);
    }
    if (sc.dots?.has(d.id)) out.push(unresolvedDot(s.x - r * 1.2, s.y - r * 1.2, C.fg));
    if (view.s >= 35 && sc.showLabels) {
      label(s.x, s.y + r + 4, d.name, { fill: C.fg, size: 11, family: C.mono, align: 'center', base: 'top' });
      if (view.s >= 70 && d.wallId) label(s.x, s.y + r + 17, cm(p.z) + ' см', { fill: C.muted, size: 10, family: C.mono, align: 'center', base: 'top' });
    }
  }

  /**
   * A ЛЕД лента: the two edges of its Профил, with a dashed line between them when it is вграден in an Окачен таван; in a Ниша
   * its процеп by the wall and a dashed line along the edge of the board, over which it is hidden. Either has a
   * square at its захранен край, where its Кабел ends. The selected one has a handle at every point.
   */
  function strip(d: Strip, isSel: boolean, mark?: Mark): void {
    const line = stripLine(S, d).map(([x, y]) => ({ x, y })), pts = points(line), niche = isNiche(d), mount = niche ? 'niche' : stripMount(S, d), w = Math.max(5, Math.min(9, 0.05 * view.s));
    const run = (stroke: string, width: number, more: Record<string, string | number> = {}) => out.push(el('polyline', { points: pts, fill: 'none', stroke, 'stroke-width': width, 'stroke-linejoin': 'miter', ...more }));
    if (tags) line.slice(1).forEach((b, i) => {
      const p = toScreen(line[i]!.x, line[i]!.y), q = toScreen(b.x, b.y), n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 16));
      for (let k = 0; k <= n; k++) tags.taken.push(boxAt(p.x + (q.x - p.x) * k / n, p.y + (q.y - p.y) * k / n, w));
    });
    if (isSel) run(C.acc, w + 10, { 'stroke-opacity': 0.3 });
    if (mark) run(mark.colour, w + 6, { 'stroke-opacity': 0.6 });
    if (niche) {
      out.push(el('polygon', { points: points(nicheSlot(S, d)), fill: C.dev, stroke: C.fg, 'stroke-width': 1, 'data-strip': mount }));
      run(C.fg, 3, { 'stroke-dasharray': '7 3', 'stroke-linecap': 'butt' });
    } else { run(C.fg, w, { 'data-strip': mount }); run(C.dev, w - 3); }
    if (mount === 'recessed') run(C.fg, 1, { 'stroke-dasharray': '5 4' });
    const f = fedPoint(S, d), s = toScreen(f.x, f.y), r = Math.max(5, Math.min(8, 0.06 * view.s));
    out.push(el('rect', { x: s.x - r, y: s.y - r, width: 2 * r, height: 2 * r, fill: C.fg, stroke: C.dev, 'stroke-width': 1.5, 'data-fed': `${num(s.x)},${num(s.y)}` }));
    const m = stripMiddle(S, d), c = toScreen(m.x, m.y);
    if (mark) badge(c.x + w + 8, c.y - w - 8, mark);
    if (view.s >= 35 && sc.showLabels) label(c.x, c.y + w / 2 + 5, d.name, { fill: C.fg, size: 11, family: C.mono, align: 'center', base: 'top' });
    if (isSel && sc.mode !== 'construction') line.forEach((p) => handle(toScreen(p.x, p.y)));
  }

  /** A Cable, dashed where it runs on the ceiling and dotted in the floor, with its points; risers are ringed. */
  function cable(color: string, pts: CablePoint[], isSel: boolean, mark?: Mark, dot = false, dashed = false): void {
    const P = planPath(S, pts); const Z = pts.map((p) => ptPos(S, p).z);
    let badgeAt: XY | null = null, dotAt: XY | null = null;
    for (let i = 1; i < P.length; i++) {
      const sa = toScreen(P[i - 1]!.x, P[i - 1]!.y), sb = toScreen(P[i]!.x, P[i]!.y);
      if (Math.hypot(sa.x - sb.x, sa.y - sb.y) < 0.5) continue;
      const ceil = isCeil(S, Z[i - 1]!) && isCeil(S, Z[i]!), floor = pts[i - 1]!.kind === 'floor' || pts[i]!.kind === 'floor'; const seg = { x1: sa.x, y1: sa.y, x2: sb.x, y2: sb.y };
      if (mark) { out.push(el('line', { ...seg, stroke: mark.colour, 'stroke-width': 10, 'stroke-opacity': 0.4 })); badgeAt ??= { x: (sa.x + sb.x) / 2, y: (sa.y + sb.y) / 2 }; }
      if (isSel) out.push(el('line', { ...seg, stroke: C.acc, 'stroke-width': 7, 'stroke-opacity': 0.35 }));
      out.push(el('line', { ...seg, stroke: color, 'stroke-width': isSel ? 3 : 2.2, 'stroke-dasharray': dashed ? '5 4' : ceil ? '7 5' : floor ? '2 4' : undefined }));
      dotAt ??= { x: (sa.x * 2 + sb.x) / 3, y: (sa.y * 2 + sb.y) / 3 };
      // where it passes through a wall of тухла or гипсокартон, there is nothing to choose: the point is marked (§9 т. 4)
      for (const x of partitionCrossings(S, pts[i - 1]!, pts[i]!)) { const q = toScreen(x.x, x.y); out.push(el('rect', { x: q.x - 3.5, y: q.y - 3.5, width: 7, height: 7, fill: C.dev, stroke: color, 'stroke-width': 1.5, 'data-cross': 'wall' })); }
    }
    // at a corner of two walls several points are in one place: a riser is seen before the others, and a height is written once
    const at = P.map((p) => toScreen(p.x, p.y)), place = at.map((s) => num(s.x) + ',' + num(s.y)), written = new Set<string>();
    const riser = pts.map((p, i) => p.kind !== 'device' && ((i > 0 && Math.abs(Z[i - 1]! - Z[i]!) > CEIL_EPS) || (i < P.length - 1 && Math.abs(Z[i + 1]! - Z[i]!) > CEIL_EPS)));
    const risers = new Set(place.filter((_, i) => riser[i]));
    for (let i = 0; i < P.length; i++) {
      if (pts[i]!.kind === 'device') continue; const s = at[i]!, up = riser[i]!;
      if (up || !risers.has(place[i]!)) {
        // the points of the selected Cable are its handles
        out.push(el('circle', { cx: s.x, cy: s.y, r: isSel ? Math.max(hs / 2, up ? 5 : 3) : up ? 5 : 3, fill: C.dev, stroke: color, 'stroke-width': up ? 2 : 1.5 }));
        if (up) out.push(el('circle', { cx: s.x, cy: s.y, r: 1.5, fill: color }));
      }
      const height = String(cm(Z[i]!)), key = place[i] + ' ' + height;
      if (isSel && view.s >= 45 && !isCeil(S, Z[i]!) && !written.has(key)) { written.add(key); out.push(text(s.x + 6, s.y - 4, height, { fill: C.muted, size: 10, family: C.mono, align: 'left', base: 'bottom' })); }
    }
    if (mark && badgeAt) badge(badgeAt.x, badgeAt.y, mark);
    if (dot && dotAt) out.push(unresolvedDot(dotAt.x, dotAt.y, C.fg));
  }
}
