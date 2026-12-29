// What the Plan and the Разгъвка are drawn from besides the Project: the view, what is being
// drawn point by point, and the pointer snapped. The app fills them from its state.
import type { CablePoint, CableSegment } from './project.ts';
import type { LiningAt, ZoneAt } from './cavity.ts';
import type { XY } from './geometry.ts';
import type { NicheAt } from './niche.ts';

/** px per metre and the screen position of the world's origin */
export interface PlanView { s: number; ox: number; oy: number }

/**
 * What is being drawn point by point: walls, a Cable (with its Участъци, `segs[i]` between points i
 * and i + 1, as a choice at an obstacle sets them), a Греда, an Обшивка or a Забранена зона (two
 * points each), an Окачен таван (a polygon, §8 т. 3), or a ЛЕД лента (a line, or in a Ниша two places on one край).
 */
export type Draft = { type: 'wall'; pts: XY[] } | { type: 'cable'; pts: CablePoint[]; segs: CableSegment[] } | { type: 'beam'; pts: XY[] }
  | { type: 'ceiling'; pts: XY[] } | { type: 'strip'; pts: XY[] } | { type: 'niche'; pts: NicheAt[] } | { type: 'lining'; pts: LiningAt[] } | { type: 'zone'; pts: ZoneAt[] };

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
}

/** The point of a Трасе a snapped pointer stands for. */
export function cleanPt(p: Snap): CablePoint {
  if (p.kind === 'device') return { kind: 'device', deviceId: p.deviceId! };
  if (p.kind === 'wall') return { kind: 'wall', wallId: p.wallId!, t: p.t!, z: p.z!, side: p.side || 1 };
  if (p.kind === 'floor') return { kind: 'floor', x: p.x!, y: p.y! };
  if (p.kind === 'hole') return { kind: 'hole', holeId: p.holeId! };
  return { kind: 'ceiling', x: p.x!, y: p.y! };
}

/** Where a new device goes: on a wall (wallId, t, side, z) or on the ceiling (x, y, z = null). */
export interface Placement { wallId: string | null; t?: number; side?: number; x?: number; y?: number; z: number | null }
/** The place of a new device under the pointer, or why it cannot go there. */
export interface PlaceSnap extends Placement { ok: boolean; label: string }
