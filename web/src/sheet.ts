// A sheet on the stage: the План or the Разгъвка. The stage (view2d.ts) owns the pointer,
// pan, zoom and pinch, and works in screen px; a sheet says what its world points mean.
// A sheet's world point is in metres, at screen (ox + x·s, oy + y·s) of its view.
// Sheets need no DOM: what a tap does comes back as a `TapAction` for the stage to carry out.
import type { DeviceType } from '@electro/shared';
import type { XY } from '@electro/shared/geometry.ts';
import type { Placement, PlanView } from '@electro/shared/drawing.ts';
import type { PlanScene } from '@electro/shared/planSvg.ts';
import type { Selection, Snap } from './state.ts';
import type { HoleAt } from '@electro/shared/structure.ts';
import type { KeyRef } from '@electro/shared/lighting.ts';
import type { NicheAt } from '@electro/shared/niche.ts';
import type { LiningAt, ZoneAt } from '@electro/shared/cavity.ts';

/** What a tap on a sheet does. */
export type TapAction =
  | { kind: 'select'; sel: Selection | null }
  /** the next corner of a wall being drawn */
  | { kind: 'wallPt'; at: Snap }
  /** the next point of a Cable being drawn */
  | { kind: 'cablePt'; at: Snap }
  | { kind: 'place'; tool: DeviceType; at: Placement }
  /** the next point of a Греда being drawn (§8 т. 3), snapped */
  | { kind: 'beamPt'; at: XY }
  /** a new Колона, placed */
  | { kind: 'column'; at: XY & { a: number } }
  /** a new Отвор in `at`, clicked at (x, y) in the plan and height z (null in the plan) */
  | { kind: 'hole'; at: HoleAt; x: number; y: number; z: number | null }
  /** „Материал“ on a wall */
  | { kind: 'material'; wallId: string }
  /** „Осветление“: the Клавиш clicked becomes the active one (§7 т. 4) */
  | { kind: 'key'; ref: KeyRef }
  /** „Осветление“: the lamp or Извод clicked goes into the група of the active Клавиш, or out of it */
  | { kind: 'link'; memberId: string }
  /** the next corner of an Окачен таван being drawn; `close` closes it */
  | { kind: 'ceilingPt'; at: XY & { close?: boolean } }
  /** „Цялата Стая“: an Окачен таван over the whole of the Стая */
  | { kind: 'ceilingRoom'; roomId: string }
  /** the next point of a ЛЕД лента being drawn, snapped */
  | { kind: 'stripPt'; at: XY }
  /** the next end of a ЛЕД лента in a Ниша, on a край of an Окачен таван */
  | { kind: 'nichePt'; at: NicheAt }
  /** the next end of an Обшивка being drawn */
  | { kind: 'liningPt'; at: LiningAt }
  /** the next corner of a Забранена зона being drawn */
  | { kind: 'zonePt'; at: ZoneAt }
  /** nothing changes; the user is told why */
  | { kind: 'say'; text: string };

/** What the stage hands a sheet to draw: all of the scene but the Project and the view, which are the sheet's. */
export type SheetScene = Omit<PlanScene, 'S' | 'view' | 'marks'>;

/** A sheet, with `D` for what a press on it drags. */
export interface Sheet<D = unknown> {
  /** px per metre and offsets; the stage pans and zooms it */
  readonly view: PlanView;
  /** The view that fits the sheet into W × H px, or null when there is nothing to fit. */
  fit(W: number, H: number): PlanView | null;
  /** The pointer's position, as the status line shows it. */
  coords(w: XY): string;
  /** Where the current tool would put a point at `w`. */
  snap(w: XY): Snap | null;
  /** What a tap at `w` does with the current tool. */
  tap(w: XY): TapAction | null;
  /** Every object at `w` with „Избор“, the one a tap selects first: what „Кое?“ offers (§16 т. 3). */
  pickAll(w: XY): Selection[];
  /** What taking `sel` from under the pointer does: it selects it, or does what the mode does with it. From a tap and from „Кое?“. */
  choose(sel: Selection | null): TapAction;
  /** What is under everything on the sheet: it does not count for „Кое?“. */
  background(s: Selection): boolean;
  /** What a press at `w` with „Избор“ drags, if anything. */
  pickDrag(w: XY): D | null;
  /** Moves what is dragged to `w`; the press was at `start`. With `keep` the Кабели of a dragged device stay. Changes the Project. */
  drag(d: D, w: XY, start: XY, keep?: boolean): void;
  /** The sheet as SVG markup. */
  render(sc: SheetScene): string;
}
