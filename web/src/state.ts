// Shared UI state of the editor. One mutable object, so every module reads and
// writes the same values the POC kept in globals.
import { emptyProject, type CablePoint, type DeviceType } from '@electro/shared';
import type { FrameTemplateId } from './frames.ts';
import type { ProjectMeta } from './api.ts';
import type { Vector3 } from 'three';
import type { ToolId } from './constants.ts';
import type { XY } from './geometry.ts';
import type { CheckReport, Selection } from './validate.ts';
import type { Face } from './elevation.ts';

export type { Selection };

/** „3D | План | Разгъвка“ (§9 т. 2) */
export type ViewMode = '3d' | '2d' | 'elev';

export type Draft = { type: 'wall'; pts: XY[] } | { type: 'cable'; pts: CablePoint[] };

/** A snapped pointer position: a plan point, or a Cable point in the making. */
export interface Snap {
  x?: number;
  y?: number;
  d?: number;
  label?: string;
  close?: boolean;
  kind?: CablePoint['kind'];
  deviceId?: string;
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
  viewMode: '3d' as ViewMode,
  /** Разгъвка: the wall and the face of it on the stage, and its own px per metre and offsets */
  elev: { wallId: null as string | null, side: 1 as Face, view: { s: 80, ox: 40, oy: 40 } },
  tool: 'select' as ToolId,
  sel: null as Selection | null,
  /** the Проверки as last run, ~300 ms after the last change (§10 т. 4) */
  checks: { errors: [], warnings: [], accepted: [], keep: [] } as CheckReport,
  /** show the Предупреждения on every object, not only on the selected one (§10 т. 6) */
  showAllWarnings: false,
  draft: null as Draft | null,
  hover: null as { wx: number; wy: number; snap: Snap | null } | null, // 2D
  showGrid: true,
  ortho: true,
  xray: false,
  showLabels: true,
  cableMode: 'wall' as 'wall' | 'ceiling',
  fixDevH: true, // 3D: use preset device heights instead of the clicked height
  cableType: '3x2.5',
  /** the heights the HUD sets for a new device, m; a kind not in it takes its default (`placeZ`) */
  placeH: { panel: 1.5 } as Partial<Record<DeviceType, number>>,
  /** the template the tool „Рамка“ places (§7 т. 1) */
  frameTpl: 'socket1' as FrameTemplateId,
  boxPlace: 'ceiling' as 'ceiling' | 'wall',
  spaceDown: false,
  isTouchOnly: false,
};
