// „Визуализация“ (spec #161): the Project and the state of the view turned into a description of what is drawn. The
// scene (viz/) only reads it: what is shown, where and of what finish is decided here. Pure functions of the Project.
import type { Door, Project, Wall } from './index.ts';
import { WALL_T } from './constants.ts';
import { bounds, ceilH, wallLen, wallN, wallPieces, wallPt, type Bounds } from './geometry.ts';
import { beamSolid, columnSolid, type Solid } from './structure.ts';

/** Начините на показване, in the order they are offered. */
export const LOOKS = [{ id: 'model', label: 'Бял макет' }] as const;
export type Look = (typeof LOOKS)[number]['id'];
/** The начин на показване kept for the device; the first one when there is none or it is not known here. */
export const lookOf = (kept: unknown): Look => LOOKS.find((l) => l.id === kept)?.id ?? LOOKS[0].id;

/** The state of the view. It is not in the Project, its Версии or the history. */
export interface VizState { look: Look }

/** What something is seen to be made of; how each looks is up to the scene. */
export type Finish = 'white' | 'frame' | 'glass' | 'furniture' | 'floor';

/** A box: where it is and how big, what of the flat it is and its finish. */
export interface Block extends Solid { of: 'wall' | 'beam' | 'column' | 'glass' | 'frame' | 'furniture'; finish: Finish }
/** A floor: its outline in the plan, on the ground. */
export interface Floor { pts: [number, number][]; finish: Finish }
export interface VizScene { blocks: Block[]; floors: Floor[]; size: Bounds & { H: number } }

/** The profile of the frame of a прозорец as it is seen, how deep it is, and its glass, m. */
const FRAME = 0.05, FRAME_DEPTH = 0.07, GLASS = 0.01;
/** A прозорец wider than this, m, has two wings. */
const TWO_WINGS = 0.9;

export function describeScene(P: Project, _state: VizState): VizScene {
  const H = ceilH(P);
  return {
    blocks: [
      ...P.layout.walls.flatMap((w) => wallBlocks(P, w)),
      ...P.beams.map((b): Block => ({ of: 'beam', finish: 'white', ...beamSolid(b, H) })).filter((b) => b.w >= 0.02),
      ...P.columns.map((c): Block => ({ of: 'column', finish: 'white', ...columnSolid(c, H) })),
      ...P.layout.furniture.map((f): Block => ({ of: 'furniture', finish: 'furniture', x: f.x, y: f.y, a: f.a ?? 0, w: f.w, d: f.d, z0: 0, z1: f.h })),
    ],
    floors: [...P.layout.rooms.filter((r) => r.pts.length > 2).map((r) => r.pts), ...P.layout.walls.flatMap((w) => thresholds(P, w))].map((pts) => ({ pts, finish: 'floor' })),
    size: { ...bounds(P), H },
  };
}
/** The floor under the врати of a wall: a Стая ends at its face. */
function thresholds(P: Project, w: Wall): [number, number][][] {
  const L = wallLen(w), n = wallN(w), k = (w.th || WALL_T) / 2;
  if (!L) return [];
  return P.layout.doors.filter((o) => o.wallId === w.id && o.kind === 'door' && !o.z).map((o) => {
    const a = wallPt(w, o.t - o.w / 2 / L), b = wallPt(w, o.t + o.w / 2 / L);
    return [[a.x + n.x * k, a.y + n.y * k], [b.x + n.x * k, b.y + n.y * k], [b.x - n.x * k, b.y - n.y * k], [a.x - n.x * k, a.y - n.y * k]];
  });
}

/** A box in the wall `w`, from `a` to `b` along it and `d` thick. */
function inWall(w: Wall, what: Pick<Block, 'of' | 'finish'>, a: number, b: number, z0: number, z1: number, d: number): Block {
  return { ...what, ...wallPt(w, (a + b) / 2 / wallLen(w)), a: Math.atan2(w.y2 - w.y1, w.x2 - w.x1), w: b - a, d, z0, z1 };
}
/** The wall around its openings, and what stands in its прозорци; a врата is an open passage. */
function wallBlocks(P: Project, w: Wall): Block[] {
  const pieces = wallPieces(P, w);
  if (!pieces.length) return [];
  const windows = P.layout.doors.filter((o) => o.wallId === w.id && o.kind === 'window');
  return [...pieces.map((p) => inWall(w, { of: 'wall', finish: 'white' }, p.a, p.b, p.z0, p.z1, w.th || WALL_T)), ...windows.flatMap((o) => windowBlocks(P, w, o))];
}
function windowBlocks(P: Project, w: Wall, o: Door): Block[] {
  const mid = o.t * wallLen(w), a = mid - o.w / 2, b = mid + o.w / 2, z0 = o.z, z1 = Math.min(o.z + o.h, ceilH(P));
  if (o.w <= 2 * FRAME || z1 - z0 <= 2 * FRAME) return [];
  const bar = (from: number, to: number, bottom: number, top: number) => inWall(w, { of: 'frame', finish: 'frame' }, from, to, bottom, top, FRAME_DEPTH);
  return [
    bar(a, b, z0, z0 + FRAME), bar(a, b, z1 - FRAME, z1),
    bar(a, a + FRAME, z0 + FRAME, z1 - FRAME), bar(b - FRAME, b, z0 + FRAME, z1 - FRAME),
    ...(o.w > TWO_WINGS ? [bar(mid - FRAME / 2, mid + FRAME / 2, z0 + FRAME, z1 - FRAME)] : []),
    inWall(w, { of: 'glass', finish: 'glass' }, a + FRAME, b - FRAME, z0 + FRAME, z1 - FRAME, GLASS),
  ];
}
