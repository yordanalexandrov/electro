// The stage of the 2D sheets, the План (planSheet.ts) and the Разгъвка (elevSheet.ts):
// pan, zoom and pinch, press, drag and hover, in screen px. What a world point means,
// and what snaps, taps, drags and draws there, is the sheet's.
import { showObjectChecks } from './checksPanel.ts';
import { badgeAt } from './marks.ts';
import { sectionColour } from '@electro/shared/constants.ts';
import { cableType } from './constants.ts';
import { frameOf, type Frame } from '@electro/shared/elevation.ts';
import { elevSheet, elevWall } from './elevSheet.ts';
import type { XY } from '@electro/shared/geometry.ts';
import { activateKey, addColumn, addDevice, addHole, addRoomCeiling, commit, linkActiveKey, pushHistoryMark, revertChange, setMaterial, type HistoryMark } from './model.ts';
import { roomById, wallById } from '@electro/shared/geometry.ts';
import { planSheet } from './planSheet.ts';
import { keepsCables, onKeepKey } from './snap.ts';
import { frontSheet } from './frontSheet.ts';
import type { Sheet, TapAction } from './sheet.ts';
import { FingerTaps, LONG_PRESS_MS, pointerKind, pressMode, PressTrack, yieldsToPen, type Role } from './input.ts';
import { role } from './pointer.ts';
import { app, penMode, geometryOff, sheetMode, showsSheet, splitOn, zone } from './state.ts';
import { C, readColors } from './theme.ts';
import { choiceOpen } from './choice.ts';
import { beamTap, cableTap, ceilingTap, liningTap, nicheTap, stripTap, wallTap, zoneTap } from './tools.ts';
import { rebuild, renderPointer, toast } from './ui.ts';
import { cableSnap3 } from './view3d.ts';
import { closeWhich, offerWhich } from './which.ts';
import { clamp } from '@electro/shared/util.ts';
import { $ } from './util.ts';

/** The Plan's box on the stage: it takes the pointer, and its size is the drawing's. */
export let planEl: HTMLElement;
let svg: SVGSVGElement;

/**
 * The face of the wall on the Разгъвка, null when there are no walls. When the chosen wall
 * is gone, another is taken and the user is told once (`elevWall`).
 */
export function elevFrame(): Frame | null {
  const e = app.elev, w = elevWall(app.S, e, app.sel);
  // opened for the first time on a wall turned in the small Разгъвка: on the face shown there
  if (e.wallId === null && app.smallElev?.wallId === w.wallId) w.side = app.smallElev!.side;
  e.wallId = w.wallId; e.side = w.side;
  if (w.notice) toast(w.notice);
  return frameOf(app.S, e.wallId, e.side);
}
/** The sheet on the stage. */
const sheet = (): Sheet => { const m = sheetMode(); return m === 'elev' ? elevSheet(elevFrame()) : m === 'front' ? frontSheet : planSheet; };
/** The view of the sheet on the stage. */
export const sheetView = () => sheet().view;
function toWorld(sx: number, sy: number): XY { const v = sheetView(); return { x: (sx - v.ox) / v.s, y: (sy - v.oy) / v.s }; }
function evPos(e: { clientX: number; clientY: number }) { const r = planEl.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; }
export function zoomAt(f: number, sx: number, sy: number): void { const view = sheetView(); const w = toWorld(sx, sy); view.s = clamp(view.s * f, 15, 600); view.ox = sx - w.x * view.s; view.oy = sy - w.y * view.s; draw2D(); }
export function fit2D(): void {
  const sh = sheet(), W = planEl.clientWidth, H = planEl.clientHeight;
  const v = W && H ? sh.fit(W, H) : null; if (v) Object.assign(sh.view, v);
  draw2D();
}
/** Where a plan point (x, y) is in the window, while the Plan is on the stage; null in the Разгъвка. */
export function planScreen(x: number, y: number): { x: number; y: number } | null {
  if (app.viewMode !== '2d') return null;
  const v = sheetView(), r = planEl.getBoundingClientRect();
  return { x: r.left + x * v.s + v.ox, y: r.top + y * v.s + v.oy };
}
/** Moves the sheet so that its world point (x, y) is in the middle of it: (u, H − z) on the Разгъвка. */
export function center2D(x: number, y: number): void {
  const view = sheetView(); view.ox = planEl.clientWidth / 2 - x * view.s; view.oy = planEl.clientHeight / 2 - y * view.s; draw2D();
}
export function draw2D(): void {
  if (!showsSheet()) return;
  readColors();
  const ct = cableType(app.cableType);
  svg.innerHTML = sheet().render({
    W: planEl.clientWidth, H: planEl.clientHeight, colors: C,
    sel: app.sel, draft: app.draft, snap: app.hover?.snap ?? (splitOn() ? cableSnap3() : null), showGrid: app.showGrid, showLabels: app.showLabels, byFinger: app.pointer === 'touch' && !taps.previewing, handle: geometryOff() ? 0 : zone().handle, draftColor: sectionColour(ct.section), draftDashed: choiceOpen(), mode: app.mode,
  });
}
/** PNG of the Plan as it is on screen, at the screen's pixel density. */
export async function planPng(): Promise<string> {
  const { width: W, height: H } = planEl.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  const copy = svg.cloneNode(true) as SVGSVGElement; copy.setAttribute('width', String(W)); copy.setAttribute('height', String(H));
  const style = document.createElementNS(svg.namespaceURI, 'style'); style.textContent = await planFonts(); copy.prepend(style);
  const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await img.decode();
  const out = document.createElement('canvas'); out.width = Math.round(W * dpr); out.height = Math.round(H * dpr);
  out.getContext('2d')!.drawImage(img, 0, 0, W * dpr, H * dpr); // at exactly dpr, as the canvas was drawn
  return out.toDataURL('image/png');
}

let fontCss: Promise<string> | undefined;
/**
 * The page's @font-face rules for the weights the Plan uses, with the font files inlined:
 * an SVG drawn as an image loads nothing, so without them the PNG falls back to other fonts.
 */
function planFonts(): Promise<string> {
  const inline = async (url: string) => { const b = await (await fetch(url)).blob(); return new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = no; r.readAsDataURL(b); }); };
  return fontCss ??= (async () => {
    const rules: string[] = [];
    for (const sheet of document.styleSheets) {
      let list: CSSRuleList; try { list = sheet.cssRules; } catch { continue; } // another origin's sheet
      for (const rule of list) {
        if (!(rule instanceof CSSFontFaceRule) || !['400', '600', 'normal'].includes(rule.style.getPropertyValue('font-weight'))) continue;
        let css = rule.cssText;
        for (const m of css.matchAll(/url\("?([^")]+)"?\)/g)) css = css.replace(m[0], `url("${await inline(new URL(m[1]!, sheet.href ?? location.href).href)}")`);
        rules.push(css);
      }
    }
    return rules.join('\n');
  })().catch(() => { fontCss = undefined; return ''; });
}

/** Carries out what a tap on the sheet does. */
function act(a: TapAction | null): void {
  if (!a) return;
  if (a.kind === 'select') { app.sel = a.sel; app.litKey = null; commit(); }
  else if (a.kind === 'key') activateKey(a.ref);
  else if (a.kind === 'link') linkActiveKey(a.memberId);
  else if (a.kind === 'wallPt') wallTap(a.at);
  else if (a.kind === 'cablePt') cableTap(a.at);
  else if (a.kind === 'place') addDevice(a.tool, a.at);
  else if (a.kind === 'beamPt') beamTap(a.at);
  else if (a.kind === 'column') addColumn(a.at);
  else if (a.kind === 'hole') addHole(a.at, a.x, a.y, a.z);
  else if (a.kind === 'material') { const w = wallById(app.S, a.wallId); if (w) setMaterial(w, app.material); }
  else if (a.kind === 'ceilingPt') ceilingTap(a.at);
  else if (a.kind === 'ceilingRoom') { const r = roomById(app.S, a.roomId); if (r) addRoomCeiling(r); }
  else if (a.kind === 'stripPt') stripTap(a.at);
  else if (a.kind === 'nichePt') nicheTap(a.at);
  else if (a.kind === 'liningPt') liningTap(a.at);
  else if (a.kind === 'zonePt') zoneTap(a.at);
  else toast(a.text);
}

// 2D pointer input (§16 т. 1–6). A press is the tool's (it taps, drags, or pans over the empty
// sheet) or only the view's (it pans). Two fingers zoom; a pen and a finger together are not a pinch.
interface Press {
  id: number; mode: 'pan' | 'tool'; role: Role; track: PressTrack; sx: number; sy: number; ox0: number; oy0: number; wx: number; wy: number;
  /** where the history was once the drag began to change the Project, else null */
  mark: HistoryMark | null;
  drag: ((w: XY, start: XY, keep: boolean) => void) | null;
  /** where the drag is now, once it has begun */
  at?: XY;
  /** a right click: „Кое?“ when it does not move */
  right: boolean;
  long: ReturnType<typeof setTimeout> | undefined;
}
/** the fingers on the sheet that move and zoom it */
const touches = new Map<number, { x: number; y: number }>();
/** the presses left out: the palm in Режим писалка */
const ignored = new Set<number>();
let gesture: { d0: number; mid0: { x: number; y: number }; s0: number; ox0: number; oy0: number } | null = null;
let press: Press | null = null;
/** the taps of a finger: double tap, a second tap at the same place, and the preview of a point */
const taps = new FingerTaps<XY>();

/** Drops a finger's preview and „Кое?“ as it was: the tool, the view or the draft changed. */
export function clearPreview2(): void { if (taps.previewing) app.hover = null; taps.clear(); }

/** „Кое?“ for the objects at `w` beside the client point (cx, cy), when there are several; nothing is selected until one is picked. */
function offer(w: XY, cx: number, cy: number, current = 0, list = sheet().pickAll(w)): void {
  const sh = sheet();
  offerWhich(app.S, list, (s) => sh.background(s), current, cx, cy, (sel) => { taps.clear(); act(sh.choose(sel)); });
}

/** A finger tapped at `w` (screen point sx, sy; client point cx, cy): it selects, zooms in, or shows and then puts a point. */
function fingerTap(r: Role, w: XY, sx: number, sy: number, cx: number, cy: number): void {
  const t = taps.tap({ x: cx, y: cy, t: performance.now() }, { tool: app.tool, role: r === 'view' ? 'view' : 'tool', here: w, list: () => sheet().pickAll(w) });
  if (t.do === 'zoom') { closeWhich(); zoomAt(2, sx, sy); }
  else if (t.do === 'select') {
    // a Клавиш in „Осветление“ is not an object to choose from: a tap on it makes it active (§7 т. 4)
    const a = sheet().tap(w);
    if (a?.kind === 'key') { closeWhich(); act(a); return; }
    act(sheet().choose(t.sel)); offer(w, cx, cy, t.i, t.list);
  }
  else if (t.do === 'confirm') { app.hover = null; act(sheet().tap(t.at)); }
  else if (t.do === 'preview') { app.hover = { wx: t.at.x, wy: t.at.y, snap: sheet().snap(t.at) }; }
}

export function init2D(): void {
  planEl = $('plan'); svg = planEl.querySelector('svg')!;
  planEl.addEventListener('contextmenu', (e) => e.preventDefault());
  /** The press goes: what it dragged is taken back; with `view` the view goes back as well (§16 т. 2). */
  const dropPress = (view: boolean) => {
    const p = press; if (!p) return; press = null; clearTimeout(p.long);
    if (p.mark) revertChange(p.mark);
    if (view) Object.assign(sheetView(), { ox: p.ox0, oy: p.oy0 });
    draw2D();
  };
  planEl.addEventListener('pointerdown', (e) => {
    const sh = sheet(), view = sh.view, kind = pointerKind(e.pointerType), r = role(e);
    // the palm is held too, so that it is let go of here wherever it lifts
    planEl.setPointerCapture(e.pointerId);
    if (r === 'ignore') { ignored.add(e.pointerId); return; }
    if (press && yieldsToPen(press.role, kind, penMode())) {
      // a palm that came down before the pen was near: what it moved goes back, and it is left out from now on
      const palm = press.id; dropPress(true); touches.delete(palm); ignored.add(palm); gesture = null;
    }
    if (kind === 'touch') {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) {
        // a second finger: the press of the first gives way to the pinch, and where it moved the view stays
        if (press && press.track.kind === 'touch') dropPress(false);
        const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }];
        gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: view.s, ox0: view.ox, oy0: view.oy }; return;
      }
      if (touches.size > 2) return;
    }
    if (press) return; // one press at a time: a finger while the pen draws only zooms with another
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    const pan = pressMode(kind, { role: r, tool: app.tool, button: e.button, space: app.spaceDown }) === 'view';
    const p: Press = { id: e.pointerId, mode: pan ? 'pan' : 'tool', role: r, track: new PressTrack(kind), sx: e.clientX, sy: e.clientY, ox0: view.ox, oy0: view.oy, wx: w.x, wy: w.y, mark: null, drag: null, right: e.button === 2, long: undefined };
    press = p;
    if (pan) return;
    // an Изтрит Проект is only read, and on a phone nothing is moved (§16 т. 9): a drag moves the view, not the element
    if (app.tool === 'select' && !app.readOnly && !geometryOff()) { const d = sh.pickDrag(w); if (d != null) p.drag = (at, start, keep) => sh.drag(d, at, start, keep); }
    // „Кое?“ with a long press of a mouse or a pen; the press still drags after it
    if (app.tool === 'select' && kind !== 'touch') p.long = setTimeout(() => { if (press === p && app.tool === 'select' && p.track.longPress()) offer(w, e.clientX, e.clientY); }, LONG_PRESS_MS);
    if (kind !== 'touch') app.hover = { wx: w.x, wy: w.y, snap: sh.snap(w) };
  });
  planEl.addEventListener('pointermove', (e) => {
    if (ignored.has(e.pointerId)) return;
    const sh = sheet(), view = sh.view;
    if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture && touches.has(e.pointerId)) {
      const [a, b] = [...touches.values()] as [{ x: number; y: number }, { x: number; y: number }]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = clamp(gesture.s0 * d / Math.max(1, gesture.d0), 15, 600); const r = planEl.getBoundingClientRect();
      const wx = (gesture.mid0.x - r.left - gesture.ox0) / gesture.s0, wy = (gesture.mid0.y - r.top - gesture.oy0) / gesture.s0;
      view.s = ns; view.ox = (mid.x - r.left) - wx * ns; view.oy = (mid.y - r.top) - wy * ns; draw2D(); return;
    }
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    const p = press && press.id === e.pointerId ? press : null;
    if (p || !press) $('coords').textContent = sh.coords(w);
    if (p) {
      if (!p.track.move(e.clientX - p.sx, e.clientY - p.sy) && p.mode === 'tool') return;
      clearTimeout(p.long); closeWhich();
      if (p.drag) { p.mark ??= pushHistoryMark(); p.at = w; p.drag(w, { x: p.wx, y: p.wy }, keepsCables(e)); rebuild(); return; }
      view.ox = p.ox0 + (e.clientX - p.sx); view.oy = p.oy0 + (e.clientY - p.sy); draw2D(); return;
    }
    // the hover preview is for a mouse and a pen; a finger has none (§16 т. 5)
    if (pointerKind(e.pointerType) === 'touch' || press) return;
    app.hover = { wx: w.x, wy: w.y, snap: sh.snap(w) }; renderPointer('sheet');
  });
  const end = (e: PointerEvent) => {
    if (ignored.delete(e.pointerId)) return;
    const cancel = e.type === 'pointercancel', wasTouch = touches.delete(e.pointerId);
    if (gesture && wasTouch) {
      if (cancel) { Object.assign(sheetView(), { s: gesture.s0, ox: gesture.ox0, oy: gesture.oy0 }); draw2D(); }
      if (touches.size < 2) gesture = null; return;
    }
    const p = press; if (!p || p.id !== e.pointerId) return;
    // a press the system took away (§16 т. 2): what it began goes back
    if (cancel) { dropPress(true); return; }
    press = null; clearTimeout(p.long);
    const { sx, sy } = evPos(e), how = p.track.release();
    if (how === 'moved') { if (p.mark) commit(); return; }
    if (how === 'offered') return;
    const w = { x: p.wx, y: p.wy };
    // the badge of a Проверка is over the drawing: a tap on it shows its rows, not what is under it
    const badge = app.tool === 'select' && !p.right && (p.mode === 'tool' || p.track.kind === 'touch') ? badgeAt(svg, p.sx, p.sy, p.track.kind) : null;
    if (badge) { closeWhich(); taps.clear(); showObjectChecks(badge); }
    else if (p.track.kind === 'touch') fingerTap(p.role, w, sx, sy, e.clientX, e.clientY);
    else if (p.mode === 'pan') { if (p.right && app.tool === 'select') offer(toWorld(sx, sy), e.clientX, e.clientY); }
    else { closeWhich(); act(sheet().tap(w)); }
    renderPointer('sheet');
  };
  // Ctrl or ⌘ pressed or let go of while the pointer stands still
  onKeepKey((keep) => { const p = press; if (p?.drag && p.at) { p.drag(p.at, { x: p.wx, y: p.wy }, keep); rebuild(); } });
  planEl.addEventListener('pointerup', end); planEl.addEventListener('pointercancel', end);
  planEl.addEventListener('wheel', (e) => { e.preventDefault(); const { sx, sy } = evPos(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), sx, sy); }, { passive: false });
  planEl.addEventListener('pointerleave', () => { if (!press && !taps.previewing) { app.hover = null; renderPointer('sheet'); } });
}
