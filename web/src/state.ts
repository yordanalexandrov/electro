// Shared UI state of the editor. One mutable object, so every module reads and
// writes the same values the POC kept in globals.
import { emptyProject, type ApplianceTemplate, type DeviceType, type LampKind, type Project, type WallMaterial } from '@electro/shared';
import type { FrameTemplateId } from '@electro/shared/frames.ts';
import type { ProjectMeta, Proposal, ProposalMeta } from './api.ts';
import type { Vector3 } from 'three';
import type { ToolId } from './constants.ts';
import type { CheckReport, SelKind, Selection } from '@electro/shared/validate.ts';
import type { Draft, Snap as DrawnSnap } from '@electro/shared/drawing.ts';
import type { Face } from '@electro/shared/elevation.ts';
import type { CableLevel } from '@electro/shared/belts.ts';
import { focusIds, showExists, type Show } from '@electro/shared/focus.ts';
import type { Mode } from '@electro/shared/structure.ts';
import { freshViz, lookOf, type LampChoice, type VizState } from '@electro/shared/visualization.ts';
import { keyAt, type KeyRef } from '@electro/shared/lighting.ts';
import { ZONES, type PenPref, type PointerKind, type Zone } from './input.ts';
import type { BomBy } from '@electro/shared/bom.ts';
import type { SheetHeight } from './phone.ts';

export type { Selection };

/** „3D | План | Разгъвка | Отпред | Визуализация“ (§9 т. 2, §6 т. 7, #161): `front` is the Изглед отпред of the Табла, `viz` is „Визуализация“ */
export type ViewMode = '3d' | '2d' | 'elev' | 'front' | 'viz';
/** the views the Project is worked in: all but „Визуализация“ */
export type WorkMode = Exclude<ViewMode, 'viz'>;
/** the views drawn as a 2D sheet: all but 3D and „Визуализация“ */
export type SheetMode = Exclude<WorkMode, '3d'>;

export type { Draft };

/** The pointer snapped, on screen: in 3D also where it is in the scene. */
export interface Snap extends DrawnSnap { pos3?: Vector3 }

export const app = {
  S: emptyProject(),
  /** the open Project on the server; null until one is opened */
  projectId: null as string | null,
  /** what is open is shown, not edited: an Изтрит Проект until „Възстанови“ (§4.4 т. 3–4), or `review` */
  readOnly: false,
  /** the Предложена промяна of the open Project, as last heard from the server */
  proposal: null as ProposalMeta | null,
  /** the Предложена промяна shown in place of the open Project: `S` is its document */
  review: null as Proposal | null,
  /** the list from the server, as last read; null until it is */
  projects: null as ProjectMeta[] | null,
  view: { s: 80, ox: 60, oy: 60 }, // 2D plan: px per metre and offsets
  /** the view on the stage; with „3D + 2D“ the one of the two last worked in: the keys, the zoom buttons and the hint go by it */
  viewMode: '3d' as ViewMode,
  /** the view „Визуализация“ was opened from, to go back to */
  viewBack: '3d' as WorkMode,
  /** „Визуализация“ as it is looked at: not in the Project, its Версии or the history */
  viz: freshViz(lookOf(null)),
  /** how many лампи light in it at once; kept for the device */
  vizLamps: 'auto' as LampChoice,
  /** what was picked last in the scene of „Визуализация“, and the selection and the linked Клавиш before the first pick, to be given back */
  vizPick: null as { sel: Selection | null; before: Selection | null; litKey: KeyRef | null } | null,
  /** „3D + 2D“: 3D and a sheet side by side, one Project, selection and draft in both */
  split: false,
  /** the sheet beside 3D: the last one opened */
  sheetMode: '2d' as SheetMode,
  /** Разгъвка: the wall and the face of it on the stage, and its own px per metre and offsets */
  elev: { wallId: null as string | null, side: 1 as Face, view: { s: 80, ox: 40, oy: 40 } },
  /** the wall last turned in the small Разгъвка of its properties, and its face shown there: the big one opens on it */
  smallElev: null as { wallId: string; side: Face } | null,
  /** „Конструкция | Трасе | Осветление“ (§8 т. 2): changed only by the user */
  mode: 'route' as Mode,
  /** „Покажи“: what stays on the drawing while the rest fades */
  show: 'all' as Show,
  /** „Скрий другите“: the rest is not drawn at all */
  hideOthers: false,
  /** the Клавиш being linked with lamps in „Осветление“: a click on a lamp puts it in its група or takes it out (§7 т. 4) */
  litKey: null as KeyRef | null,
  tool: 'select' as ToolId,
  sel: null as Selection | null,
  /** the Проверки as last run, ~300 ms after the last change (§10 т. 4) */
  checks: { errors: [], warnings: [], accepted: [], unresolved: [], keep: [] } as CheckReport,
  /** show the Предупреждения on every object, not only on the selected one (§10 т. 6) */
  showAllWarnings: false,
  /** the breakdown of the panel „Сметка“ (§12 т. 9): по Стаи by default */
  bomBy: 'room' as BomBy,
  /** the objects a row of „Сметка“ lights: the rest fades on the Plan and in 3D (§12 т. 9); null for none */
  lit: null as Set<string> | null,
  draft: null as Draft | null,
  hover: null as { wx: number; wy: number; snap: Snap | null } | null, // 2D
  showGrid: true,
  ortho: true,
  xray: false,
  showLabels: true,
  /** „Отзад“: the other Лице of the wall shows faintly on the Разгъвка; off, nothing on it is drawn but the selected object */
  showBack: true,
  /** „Цвят на Кабелите“ (§6 т. 6): по сечение (the type of the Cable) or по Верига */
  planColor: 'section' as 'section' | 'circuit',
  /** the row of the tree of a Табло whose „↳“ is open, picking where it goes */
  moving: null as { kind: 'breaker' | 'circuit'; id: string } | null,
  /** „Под тавана | над пода | при Рамката“ (§9 т. 3): the height of a Cable point on a wall in the Plan, and where a click in a Room goes; Tab changes it */
  cableLevel: 'ceiling' as CableLevel,
  /** „Прилепване“ turned off from the HUD, until it is turned on again */
  snapOff: false,
  /** Shift is held: no snapping while it is (§9 т. 3) */
  shiftDown: false,
  /** the layer of the belts, on its own; it shows anyway while the tool „Кабел“ is active */
  showBelts: false,
  /** the layer of the zones 0/1/2 in the баня (§10 т. 7) */
  showBathZones: false,
  fixDevH: true, // 3D: use preset device heights instead of the clicked height
  cableType: '3x2.5',
  /** the heights the HUD sets for a new device, m; a kind not in it takes its default (`placeZ`) */
  placeH: { panel: 1.5 } as Partial<Record<DeviceType, number>>,
  /** the template the tool „Рамка“ places (§7 т. 1) */
  frameTpl: 'socket1' as FrameTemplateId,
  boxPlace: 'ceiling' as 'ceiling' | 'wall',
  /** the Уред the tool „Извод за кабел“ places with the Извод (§7 т. 5), or none */
  /** the вид of the next Лампа */
  lampKind: 'pendant' as LampKind,
  outletTpl: 'boiler' as ApplianceTemplate | 'none',
  outletPlace: 'wall' as 'ceiling' | 'wall',
  /** the Материал the tool „Материал“ gives a wall it is clicked on */
  material: 'concrete' as WallMaterial,
  /** the tool „Окачен таван“ draws a polygon corner by corner, or takes the whole of the Стая clicked (§8 т. 3) */
  ceilingWhole: false,
  /** in the Plan, and off the walls in 3D, the tool „Забранена зона“ draws on the ceiling or on the floor (§8 т. 3); Tab changes it */
  zoneOn: 'floor' as 'ceiling' | 'floor',
  spaceDown: false,
  /** the kind of the last pointer event (§16 т. 1): the zones, the handles and the Лента с команди go by it */
  pointer: 'mouse' as PointerKind,
  /** Режим писалка, as kept for the device (§16 т. 6) */
  penPref: null as PenPref,
  /** Телефонна подредба (§16 т. 8–10): the drawing on the whole screen, only looked at, and the panel a bottom sheet */
  phone: false,
  /** the height of the bottom sheet in Телефонна подредба */
  sheet: 'min' as SheetHeight,
};

/** What „Покажи“ is on now: its own choice, else the lighting in „Осветление“. */
export const showNow = (): Show => (app.show !== 'all' && showExists(app.S, app.show) ? app.show : app.mode === 'lighting' ? 'lighting' : 'all');
/** The objects it leaves as they are, null for all. The selected one always stays: it may be picked from a list. */
export function focusNow(): Set<string> | null {
  const ids = focusIds(app.S, showNow()); if (ids && app.sel) ids.add(app.sel.id);
  return ids;
}
/** Whether an object is on the drawing, to be clicked or snapped to: with „Скрий другите“ what „Покажи“ is not on is not. */
export function onStage(): (id: string) => boolean {
  const ids = app.hideOthers ? focusNow() : null;
  return (id) => !ids || ids.has(id);
}
/** What the Plan and the Разгъвка are told of it. */
export const focusScene = () => { const s = showNow(); return { focus: focusNow(), hideOthers: app.hideOthers, onlyGroup: s.startsWith('g:') ? s.slice(2) : null }; };

/** „Визуализация“ is on the stage: always alone, and the Project is only looked at in it. */
export const showsViz = (): boolean => app.viewMode === 'viz';
/** 3D and a sheet are side by side; a phone has no room for both, and „Визуализация“ takes the whole stage. */
export const splitOn = (): boolean => app.split && !app.phone && !showsViz();
/** 3D is on the stage, alone or beside a sheet. */
export const shows3 = (): boolean => app.viewMode === '3d' || splitOn();
/** A 2D sheet is on the stage, alone or beside 3D. */
export const showsSheet = (): boolean => (app.viewMode !== '3d' && !showsViz()) || splitOn();
/** The sheet on the stage, or the one that would be beside 3D. */
export const sheetMode = (): SheetMode => (app.viewMode === '3d' || app.viewMode === 'viz' ? app.sheetMode : app.viewMode);
/** Makes `mode` the view on the stage. „Визуализация“ remembers where it was opened from and leaves „3D + 2D“ as it is. */
export function putView(mode: ViewMode): void {
  if (mode === 'viz') { if (app.viewMode !== 'viz') app.viewBack = app.viewMode; }
  else if (mode !== '3d') app.sheetMode = mode;
  if (mode !== 'viz') giveBackPick();
  app.viewMode = mode;
}
/** Selects a Рамка in the scene of „Визуализация“, or nothing. It is only for the picture there: the views the user goes back to get their selection again. */
export function pickInViz(sel: Selection | null): void {
  // something selected elsewhere since the last pick, from „Списък“ say, is the one to go back to
  const was = app.vizPick && app.vizPick.sel === app.sel ? app.vizPick : { before: app.sel, litKey: app.litKey };
  app.vizPick = { sel, before: was.before, litKey: was.litKey };
  app.sel = sel; app.litKey = null;
}
function giveBackPick(): void {
  const p = app.vizPick; app.vizPick = null;
  if (!p || p.sel !== app.sel) return;
  app.sel = p.before && isIn(app.S, p.before) ? p.before : null;
  app.litKey = p.litKey && app.mode === 'lighting' && keyAt(app.S, p.litKey) ? p.litKey : null;
}
/** Whether an object is still in the Project. */
function isIn(S: Project, { kind, id }: Selection): boolean {
  const of: Record<SelKind, readonly { id: string }[]> = {
    wall: S.layout.walls, room: S.layout.rooms, device: S.devices, cable: S.cables, breaker: S.breakers, circuit: S.circuits, group: S.groups,
    beam: S.beams, column: S.columns, hole: S.holes, ceiling: S.ceilings, lining: S.linings, zone: S.zones,
  };
  return of[kind].some((o) => o.id === id);
}

/** Another Project is opened: „Визуализация“ starts as at first, in the same начин на показване. */
export function resetViz(): void { app.viz = freshViz(app.viz.look); app.vizPick = null; }

/** The zones of the last pointer, px (§16 т. 3). */
export const zone = (): Zone => ZONES[app.pointer];
/** Nothing is drawn, moved or deleted on the drawing: Телефонна подредба is for looking and properties (§16 т. 9). */
export const geometryOff = (): boolean => app.phone;
/** Режим писалка is on: only the pen draws on the drawing (§16 т. 6). */
export const penMode = (): boolean => app.penPref === 'on';
/** Snapping is on: not turned off in the HUD and Shift is not held (§9 т. 3). */
export const snapOn = (): boolean => !app.snapOff && !app.shiftDown;
/** The belts glow while the tool „Кабел“ is active, and show with their layer on. */
export const beltsShown = (): boolean => app.showBelts || app.tool === 'cable';
