// The stage of the 2D sheets, the План (planSheet.ts) and the Разгъвка (elevSheet.ts):
// pan, zoom and pinch, press, drag and hover, in screen px. What a world point means,
// and what snaps, taps, drags and draws there, is the sheet's.
import { cableType, sectionColour } from './constants.ts';
import { frameOf, type Frame } from './elevation.ts';
import { elevSheet, elevWall } from './elevSheet.ts';
import type { XY } from './geometry.ts';
import { activateKey, addColumn, addDevice, addHole, commit, linkActiveKey, pushHistory, setMaterial } from './model.ts';
import { wallById } from './geometry.ts';
import { planSheet } from './planSheet.ts';
import type { Sheet, TapAction } from './sheet.ts';
import { app } from './state.ts';
import { C, readColors } from './theme.ts';
import { beamTap, cableTap, wallTap } from './tools.ts';
import { toast } from './ui.ts';
import { $, clamp } from './util.ts';

/** The Plan's box on the stage: it takes the pointer, and its size is the drawing's. */
export let planEl: HTMLElement;
let svg: SVGSVGElement;

/**
 * The face of the wall on the Разгъвка, null when there are no walls. When the chosen wall
 * is gone, another is taken and the user is told once (`elevWall`).
 */
export function elevFrame(): Frame | null {
  const e = app.elev, w = elevWall(app.S, e, app.sel);
  e.wallId = w.wallId; e.side = w.side;
  if (w.notice) toast(w.notice);
  return frameOf(app.S, e.wallId, e.side);
}
/** The sheet on the stage. */
const sheet = (): Sheet => (app.viewMode === 'elev' ? elevSheet(elevFrame()) : planSheet);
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
/** Moves the sheet so that its world point (x, y) is in the middle of it: (u, H − z) on the Разгъвка. */
export function center2D(x: number, y: number): void {
  const view = sheetView(); view.ox = planEl.clientWidth / 2 - x * view.s; view.oy = planEl.clientHeight / 2 - y * view.s; draw2D();
}
export function draw2D(): void {
  if (app.viewMode === '3d') return;
  readColors();
  const ct = cableType(app.cableType);
  svg.innerHTML = sheet().render({
    W: planEl.clientWidth, H: planEl.clientHeight, colors: C,
    sel: app.sel, draft: app.draft, snap: app.hover?.snap ?? null, showGrid: app.showGrid, showLabels: app.showLabels, isTouchOnly: app.isTouchOnly, draftColor: sectionColour(ct.section), mode: app.mode,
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
  else toast(a.text);
}

// 2D pointer input
interface Press { mode: 'pan' | 'tool'; sx: number; sy: number; ox0?: number; oy0?: number; wx?: number; wy?: number; moved?: boolean; pushed?: boolean; drag?: ((w: XY, start: XY) => void) | null; panning?: boolean }
const pointers = new Map<number, { x: number; y: number }>();
let gesture: { d0: number; mid0: { x: number; y: number }; s0: number; ox0: number; oy0: number } | null = null;
let press: Press | null = null;

export function init2D(): void {
  planEl = $('plan'); svg = planEl.querySelector('svg')!;
  planEl.addEventListener('contextmenu', (e) => e.preventDefault());
  planEl.addEventListener('pointerdown', (e) => {
    const sh = sheet(), view = sh.view;
    app.isTouchOnly = e.pointerType === 'touch';
    planEl.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) { press = null; const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s0: view.s, ox0: view.ox, oy0: view.oy }; return; }
    if (pointers.size > 2) return;
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    if (e.button === 1 || e.button === 2 || app.tool === 'pan' || app.spaceDown) { press = { mode: 'pan', sx: e.clientX, sy: e.clientY, ox0: view.ox, oy0: view.oy }; return; }
    press = { mode: 'tool', sx: e.clientX, sy: e.clientY, wx: w.x, wy: w.y, moved: false, pushed: false, drag: null };
    // an Изтрит Проект is only read: a drag over it moves the view, not the element
    if (app.tool === 'select' && !app.readOnly) { const d = sh.pickDrag(w); if (d != null) press.drag = (at, start) => sh.drag(d, at, start); }
    if (e.pointerType !== 'touch') app.hover = { wx: w.x, wy: w.y, snap: sh.snap(w) };
  });
  planEl.addEventListener('pointermove', (e) => {
    const sh = sheet(), view = sh.view;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture && pointers.size >= 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }]; const d = Math.hypot(a.x - b.x, a.y - b.y); const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ns = clamp(gesture.s0 * d / Math.max(1, gesture.d0), 15, 600); const r = planEl.getBoundingClientRect();
      const wx = (gesture.mid0.x - r.left - gesture.ox0) / gesture.s0, wy = (gesture.mid0.y - r.top - gesture.oy0) / gesture.s0;
      view.s = ns; view.ox = (mid.x - r.left) - wx * ns; view.oy = (mid.y - r.top) - wy * ns; draw2D(); return;
    }
    const { sx, sy } = evPos(e); const w = toWorld(sx, sy);
    $('coords').textContent = sh.coords(w);
    if (press && press.mode === 'pan') { view.ox = press.ox0! + (e.clientX - press.sx); view.oy = press.oy0! + (e.clientY - press.sy); draw2D(); return; }
    if (press && press.mode === 'tool') {
      if (Math.hypot(e.clientX - press.sx, e.clientY - press.sy) > (e.pointerType === 'touch' ? 8 : 4)) press.moved = true;
      if (press.moved) {
        if (press.drag) { if (!press.pushed) { pushHistory(); press.pushed = true; } press.drag(w, { x: press.wx!, y: press.wy! }); draw2D(); return; }
        if (!press.panning) { press.panning = true; press.ox0 = view.ox - (e.clientX - press.sx); press.oy0 = view.oy - (e.clientY - press.sy); }
        view.ox = press.ox0! + (e.clientX - press.sx); view.oy = press.oy0! + (e.clientY - press.sy); draw2D(); return;
      }
    }
    if (e.pointerType === 'touch' && !press) return;
    app.hover = { wx: w.x, wy: w.y, snap: sh.snap(w) }; draw2D();
  });
  const endPointer2 = (e: PointerEvent) => {
    const had = pointers.has(e.pointerId); pointers.delete(e.pointerId);
    if (gesture) { if (pointers.size < 2) gesture = null; press = null; return; }
    if (!had || !press) return;
    if (press.mode === 'tool') { if (!press.moved) act(sheet().tap({ x: press.wx!, y: press.wy! })); else if (press.drag) commit(); }
    press = null; draw2D();
  };
  planEl.addEventListener('pointerup', endPointer2); planEl.addEventListener('pointercancel', endPointer2);
  planEl.addEventListener('wheel', (e) => { e.preventDefault(); const { sx, sy } = evPos(e); zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), sx, sy); }, { passive: false });
  planEl.addEventListener('pointerleave', () => { if (!press) { app.hover = null; draw2D(); } });
}
