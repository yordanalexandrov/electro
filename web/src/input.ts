// Вид на въвеждането (spec #27, §16 т. 1–6): mouse, pen or finger, from the pointerType of the
// last event, never from media queries. The zones to grab and to snap and the size of the handles
// go by it, and so does what a press on the drawing does in Режим писалка, the Лента с команди
// and „Кое?“. Pure: the stages (view2d.ts, view3d.ts) and the bar (pointer.ts) use it.
import type { Strip } from '@electro/shared';
import type { ToolId } from './constants.ts';
import type { XY } from '@electro/shared/geometry.ts';
import type { ViewMode } from './state.ts';
import type { Selection } from '@electro/shared/validate.ts';

export type PointerKind = 'mouse' | 'pen' | 'touch';

/** The kind of a pointerType: the eraser end is a pen, anything unknown a mouse. */
export function pointerKind(type: string): PointerKind {
  if (type === 'touch') return 'touch';
  return type === 'pen' || type === 'eraser' ? 'pen' : 'mouse';
}

/**
 * px on screen for each kind (§16 т. 3): to grab an object or a handle, to snap, and the handle as it is
 * seen; and how far a press goes before it is a drag and not a tap.
 */
export interface Zone { grab: number; snap: number; handle: number; move: number }
export const ZONES: Record<PointerKind, Zone> = {
  mouse: { grab: 8, snap: 10, handle: 8, move: 4 },
  pen: { grab: 16, snap: 14, handle: 12, move: 4 },
  touch: { grab: 24, snap: 24, handle: 20, move: 8 },
};

/** Режим писалка as kept for the device: on, turned off by the user, or never yet (no pen seen). */
export type PenPref = 'on' | 'off' | null;

/** Режим писалка after a press of `kind`: it turns on by itself with the first pen; once turned off, it stays off. */
export function penPrefAfter(pref: PenPref, kind: PointerKind): PenPref {
  return pref === null && kind === 'pen' ? 'on' : pref;
}

/** What a press on the drawing does: draws, selects and drags (`tool`), only moves and zooms the view, or nothing. */
export type Role = 'tool' | 'view' | 'ignore';

/**
 * In Режим писалка only the pen (and a mouse) draws, a finger moves and zooms the view,
 * and a touch while the pen is near (`penNear`) is the palm and does nothing (§16 т. 6).
 */
export function roleOf(kind: PointerKind, penMode: boolean, penNear: boolean): Role {
  if (!penMode || kind !== 'touch') return 'tool';
  return penNear ? 'ignore' : 'view';
}

/**
 * In Режим писалка a pen that comes down takes over from a press that only moves the view: a palm
 * that came down before the pen was near, or a finger (§16 т. 6).
 */
export const yieldsToPen = (active: Role, kind: PointerKind, penMode: boolean): boolean => penMode && kind === 'pen' && active === 'view';

/** How long after the last event of the pen a touch is taken for the palm, ms. */
export const PALM_MS = 600;
/** Two taps closer than this are a double tap, ms. */
export const DOUBLE_TAP_MS = 300;
/** A press held this long without moving is a long press, ms: „Кое?“ with a mouse or a pen. */
export const LONG_PRESS_MS = 550;

/** A tap: where (in the units of `reach`: screen px) and when (ms). */
export interface Tap extends XY { t: number }

/**
 * A tap of a finger against the one before it: soon and at the same place it is a double tap
 * (it zooms in), later at the same place it is a second tap („Кое?“ takes the next object, a preview
 * is confirmed), else a new one.
 */
export function classifyTap(prev: Tap | null, tap: Tap, reach: number): 'double' | 'again' | 'new' {
  if (!prev || Math.hypot(tap.x - prev.x, tap.y - prev.y) > reach) return 'new';
  return tap.t - prev.t <= DOUBLE_TAP_MS ? 'double' : 'again';
}

/** A button of the Лента с команди, with the key it stands for. */
export type Command =
  | 'snap' // Прилепване вкл./изкл. (Shift)
  | 'level' // Ниво (Tab)
  | 'undoPt' // Точка назад (Backspace)
  | 'cancel' // Отказ (Esc)
  | 'finish' // Готово (Enter)
  | 'undo' | 'redo' // Ctrl+Z, Ctrl+Y
  | 'toElev'; // „Към Разгъвката“ of the tool „Кабел“ in 3D

/** The Лента с команди shows with a drawing tool when the last touch was a pen or a finger (§16 т. 7). */
export const commandBarShown = (tool: ToolId, kind: PointerKind): boolean => kind !== 'mouse' && tool !== 'select' && tool !== 'pan';

/** The buttons of the Лента с команди for `tool` in `view`: only those of the tool; `strip` when „Лампа“ draws a ЛЕД лента: in a Профил by points, in a Ниша with two clicks. */
export function commandsFor(tool: ToolId, view: ViewMode, strip: Strip['kind'] | null = null): Command[] {
  const out: Command[] = [];
  // what is drawn point by point, and what is drawn with two clicks (§8 т. 3)
  const drawn = tool === 'light' && view === '2d' ? strip : null, line = drawn === 'profile', points = tool === 'wall' || tool === 'cable' || tool === 'ceiling' || line, two = drawn === 'niche' || tool === 'beam' || tool === 'lining' || tool === 'zone';
  if (tool === 'cable' || tool === 'ceiling' || line || two) out.push('snap');
  // on the Разгъвка a point has a height of its own (§9 т. 3); there a Забранена зона is on the wall
  if ((tool === 'cable' || tool === 'zone') && view !== 'elev') out.push('level');
  if (points) out.push('undoPt');
  if (points || two) out.push('cancel');
  if (points) out.push('finish');
  out.push('undo', 'redo');
  if (tool === 'cable' && view === '3d') out.push('toElev');
  return out;
}

/** „Кое?“: the objects under the pointer, and which of them is taken. */
export interface Which { list: Selection[]; i: number }

const sameList = (a: Selection[], b: Selection[]) => a.length === b.length && a.every((s, i) => s.kind === b[i]!.kind && s.id === b[i]!.id);

/**
 * The object a tap takes from `list` (the objects under it, the likeliest first): the first at a new
 * place, the next one with a second tap at the same place (§16 т. 3). Null with nothing under it.
 */
export function pickWhich(prev: Which | null, list: Selection[], tap: 'again' | 'new'): Which | null {
  if (!list.length) return null;
  if (tap === 'again' && prev && sameList(prev.list, list)) return { list, i: (prev.i + 1) % list.length };
  return { list, i: 0 };
}

/**
 * „Кое?“ opens when there are several objects under the pointer. What is under everything (the Стая in
 * the Plan, the wall on its Разгъвка) does not count; it is in the list when the list opens anyway.
 */
export const whichShown = (list: Selection[], background: (s: Selection) => boolean): boolean => list.filter((s) => !background(s)).length >= 2;

/** What a tap of a finger does on a drawing; `P` is where a point would go, as the stage keeps it. */
export type FingerTap<P> =
  | { do: 'zoom' }
  | { do: 'select'; sel: Selection | null; list: Selection[]; i: number }
  | { do: 'preview'; at: P }
  | { do: 'confirm'; at: P }
  | { do: 'nothing' };

/**
 * The taps of a finger on one drawing (§16 т. 3–5): a double tap zooms in (also in Режим писалка);
 * with „Избор“ a tap selects and a second one at the same place takes the next object of „Кое?“;
 * with a drawing tool a tap shows where the point goes and a second one there puts it.
 */
export class FingerTaps<P> {
  private last: Tap | null = null;
  private which: Which | null = null;
  private pending: P | null = null;
  /** Forgets the taps and the preview: the tool or the view changed, or Отказ, Undo, „← Точка“. */
  clear(): void { this.last = null; this.which = null; this.pending = null; }
  /** A preview is shown: the pointer leaving the drawing keeps it. */
  get previewing(): boolean { return this.pending !== null; }
  /** A tap at the screen point `at` (px, ms); `here` is where a point would go, `list` the objects under it. */
  tap(at: Tap, o: { tool: ToolId; role: 'tool' | 'view'; here: P; list: () => Selection[] }): FingerTap<P> {
    const kind = classifyTap(this.last, at, ZONES.touch.grab);
    this.last = at;
    const drawing = o.tool !== 'select' && o.tool !== 'pan';
    if (kind === 'double' && (!drawing || o.role === 'view')) { this.last = null; return { do: 'zoom' }; }
    if (o.role === 'view' || o.tool === 'pan') return { do: 'nothing' };
    if (!drawing) {
      this.which = pickWhich(this.which, o.list(), kind === 'new' ? 'new' : 'again');
      return this.which ? { do: 'select', sel: this.which.list[this.which.i]!, list: this.which.list, i: this.which.i } : { do: 'select', sel: null, list: [], i: 0 };
    }
    if (this.pending !== null && kind !== 'new') { const p = this.pending; this.pending = null; this.last = null; return { do: 'confirm', at: p }; }
    this.pending = o.here;
    return { do: 'preview', at: o.here };
  }
}

/**
 * One press of a pointer on a drawing: it moves past the zone of its kind (then it drags or pans), or a
 * long press offers „Кое?“, or it is let go of as a tap. „Кое?“ does not hold the press: it still drags.
 */
export class PressTrack {
  private moved = false;
  private offered = false;
  constructor(readonly kind: PointerKind) {}
  /** The press is now (dx, dy) px from where it came down; true once it has moved. */
  move(dx: number, dy: number): boolean { if (!this.moved && Math.hypot(dx, dy) > ZONES[this.kind].move) this.moved = true; return this.moved; }
  get hasMoved(): boolean { return this.moved; }
  /** The press was held: true when „Кое?“ is to be offered, i.e. it has not moved. */
  longPress(): boolean { if (this.moved) return false; this.offered = true; return true; }
  /** What letting go does: the end of a drag or a pan, nothing after „Кое?“, else a tap. */
  release(): 'moved' | 'offered' | 'tap' { return this.moved ? 'moved' : this.offered ? 'offered' : 'tap'; }
}

/**
 * What a press on a drawing moves: the tool's (it drags, or draws and selects when let go of) or only
 * the view. A finger only moves the view, whatever is under it; its tap still selects or draws (§16 т. 4).
 */
export function pressMode(kind: PointerKind, o: { role: Role; tool: ToolId; button: number; space: boolean }): 'tool' | 'view' {
  if (kind === 'touch' || o.role !== 'tool') return 'view';
  return o.button === 1 || o.button === 2 || o.tool === 'pan' || o.space ? 'view' : 'tool';
}
