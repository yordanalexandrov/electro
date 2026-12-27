// Shared UI state of the editor. One mutable object, so every module reads and
// writes the same values the POC kept in globals.
import { emptyProject, type ApplianceTemplate, type CablePoint, type CableSegment, type DeviceType, type WallMaterial } from '@electro/shared';
import type { FrameTemplateId } from '@electro/shared/frames.ts';
import type { ProjectMeta } from './api.ts';
import type { Vector3 } from 'three';
import type { ToolId } from './constants.ts';
import type { XY } from '@electro/shared/geometry.ts';
import type { CheckReport, Selection } from '@electro/shared/validate.ts';
import type { Face } from './elevation.ts';
import type { CableLevel } from '@electro/shared/belts.ts';
import type { Mode } from '@electro/shared/structure.ts';
import type { KeyRef } from '@electro/shared/lighting.ts';
import { ZONES, type PenPref, type PointerKind, type Zone } from './input.ts';
import type { LiningAt, ZoneAt } from '@electro/shared/cavity.ts';
import type { BomBy } from '@electro/shared/bom.ts';
import type { SheetHeight } from './phone.ts';

export type { Selection };

/** „3D | План | Разгъвка | Отпред“ (§9 т. 2, §6 т. 7): `front` is the Изглед отпред of the Табла */
export type ViewMode = '3d' | '2d' | 'elev' | 'front';
/** the views drawn as a 2D sheet: all but 3D */
export type SheetMode = Exclude<ViewMode, '3d'>;

/**
 * What is being drawn point by point: walls, a Cable (with its Участъци, `segs[i]` between points i
 * and i + 1, as a choice at an obstacle sets them), a Греда, an Обшивка or a Забранена зона (two
 * points each), or an Окачен таван (a polygon, §8 т. 3).
 */
export type Draft = { type: 'wall'; pts: XY[] } | { type: 'cable'; pts: CablePoint[]; segs: CableSegment[] } | { type: 'beam'; pts: XY[] }
  | { type: 'ceiling'; pts: XY[] } | { type: 'lining'; pts: LiningAt[] } | { type: 'zone'; pts: ZoneAt[] };

/** A snapped pointer position: a plan point, or a Cable point in the making. */
export interface Snap {
  x?: number;
  y?: number;
  d?: number;
  label?: string;
  close?: boolean;
  kind?: CablePoint['kind'];
  deviceId?: string;
  /** a point in an Отвор (§9 т. 5) */
  holeId?: string;
  wallId?: string;
  t?: number;
  z?: number;
  side?: number;
  pos3?: Vector3;
}

export const app = {
  S: emptyProject(),
  /** the open Project on the server; null until one is opened */
  projectId: null as string | null,
  /** the open Project is deleted: it is shown, not edited, until „Възстанови“ (§4.4 т. 3–4) */
  readOnly: false,
  /** the list from the server, as last read; null until it is */
  projects: null as ProjectMeta[] | null,
  view: { s: 80, ox: 60, oy: 60 }, // 2D plan: px per metre and offsets
  /** the view on the stage; with „3D + 2D“ the one of the two last worked in: the keys, the zoom buttons and the hint go by it */
  viewMode: '3d' as ViewMode,
  /** „3D + 2D“: 3D and a sheet side by side, one Project, selection and draft in both */
  split: false,
  /** the sheet beside 3D: the last one opened */
  sheetMode: '2d' as SheetMode,
  /** Разгъвка: the wall and the face of it on the stage, and its own px per metre and offsets */
  elev: { wallId: null as string | null, side: 1 as Face, view: { s: 80, ox: 40, oy: 40 } },
  /** „Конструкция | Трасе | Осветление“ (§8 т. 2): changed only by the user */
  mode: 'route' as Mode,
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

/** 3D and a sheet are side by side; a phone has no room for both. */
export const splitOn = (): boolean => app.split && !app.phone;
/** 3D is on the stage, alone or beside a sheet. */
export const shows3 = (): boolean => app.viewMode === '3d' || splitOn();
/** A 2D sheet is on the stage, alone or beside 3D. */
export const showsSheet = (): boolean => app.viewMode !== '3d' || splitOn();
/** The sheet on the stage, or the one that would be beside 3D. */
export const sheetMode = (): SheetMode => (app.viewMode === '3d' ? app.sheetMode : app.viewMode);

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
