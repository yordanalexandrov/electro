// The places a Кабел goes through as Claude gives them, and as it reads them back (spec #140, „Трасе“).
import type { CablePoint, Project, Wall } from '@electro/shared';
import { levelHeight } from '@electro/shared/belts.ts';
import type { Placement } from '@electro/shared/drawing.ts';
import { ceilH, devById, deviceRoom, holeById, ptPos, roomName, wallById, wallLen, wallPt } from '@electro/shared/geometry.ts';
import { outlineOf } from '@electro/shared/outline.ts';
import { runProblem, wallFaces, type RouteProblem } from '@electro/shared/route.ts';
import { tidyLine } from '@electro/shared/strips.ts';
import { fmt as m } from '@electro/shared/util.ts';
import { z } from 'zod';
import { describeHole } from './describe.ts';
import { findObject, objectsOf } from './objects.ts';
import { resolve } from './resolve.ts';
import { ToolRefusal } from './tool.ts';

const onWall = {
  wall: z.string().describe('стена: id или единствено име'),
  along: z.number().min(0).describe('метри по стената от началото ѝ'),
  room: z.string().optional().describe('Стая: от нейната страна на стената. Задължително, когато стената има лица към повече от една Стая'),
  side: z.union([z.literal(1), z.literal(-1)]).optional().describe('вместо room, само за лице без Стая: „лице“ от get_routing_context'),
};
const xy = z.tuple([z.number(), z.number()]);
export const placeInput = z.union([
  z.strictObject({ ...onWall, belt: z.enum(['ceiling', 'floor']).describe('точно на линията на пояса под тавана или над пода') }),
  z.strictObject({ ...onWall, height: z.number().min(0).describe('метри от готовия под, приема се буквално') }),
  z.strictObject({ ceiling: xy.describe('[x, y] по тавана, в метри по Плана') }),
  z.strictObject({ floor: xy.describe('[x, y] в пода, в метри по Плана') }),
  z.strictObject({ hole: z.string().describe('през Отвор: id или единствено име. Точките от двете му страни се добавят сами') }),
]);
export type Place = z.output<typeof placeInput>;

/** A place of the Plan as Claude gives it: „[2.40, 1.05]“. */
export const xyText = (x: number, y: number) => `[${x.toFixed(2)}, ${y.toFixed(2)}]`;
/** How far past the drawn edge of a Стая a point is still on its face, m. */
const FACE_TOL = 0.3;

/** The point of the Трасе at the place; refuses one that is not there. */
export function placePoint(P: Project, x: Place): CablePoint {
  if ('ceiling' in x) return { kind: 'ceiling', x: x.ceiling[0], y: x.ceiling[1] };
  if ('floor' in x) return { kind: 'floor', x: x.floor[0], y: x.floor[1] };
  if ('hole' in x) {
    const o = resolve(P.holes, x.hole, { one: 'Отвор', hint: 'get_routing_context показва Отворите, а нов се прави с add_hole.', describe: (h) => describeHole(P, h) });
    if (P.goneWalls.some((g) => g.id === o.hostId)) throw new ToolRefusal(`Отвор ${o.name} е Откачен: стената му я няма.`);
    return { kind: 'hole', holeId: o.id };
  }
  const w = resolve(P.layout.walls, x.wall, { one: 'стена', hint: 'get_routing_context показва стените.' }), L = wallLen(w);
  if (x.along > L + 1e-6) throw new ToolRefusal(`Стена ${w.name} е дълга ${m(L)} m, а along е ${m(x.along)}.`);
  const z = 'belt' in x ? levelHeight(P, x.belt, null) : x.height;
  if (z > ceilH(P) + 1e-6) throw new ToolRefusal(`Височина ${m(z)} m на стена ${w.name} е над тавана (${m(ceilH(P))} m).`);
  return { kind: 'wall', wallId: w.id, t: Math.min(1, x.along / L), z, side: faceAt(P, w, x) };
}

/** Where a device goes: as the places of a Трасе, but a height that is left out is the one of the device. */
export const devicePlaceInput = z.union([
  z.strictObject({ ...onWall, height: z.number().min(0).optional().describe('метри от готовия под до центъра; без нея е подразбирането за вида, а при местене височината остава') }),
  z.strictObject({ ceiling: xy.describe('[x, y] по тавана, в метри по Плана') }),
]);
export type DevicePlace = z.output<typeof devicePlaceInput>;

/** The line of a ЛЕД лента: two points or more. */
export const lineInput = z.array(xy).min(2).max(50);
/** The points of a ЛЕД лента as given; refuses a line of no length, and one that goes out of the flat. */
export function stripLineOf(P: Project, line: z.output<typeof lineInput>): [number, number][] {
  if (tidyLine(line).length < 2) throw new ToolRefusal('линията на ЛЕД лентата няма дължина: дай поне две различни точки.');
  const pts = line.map(([x, y]): CablePoint => ({ kind: 'ceiling', x, y })), outline = outlineOf(P);
  const out = pts.find((p) => !outline.has(p as { x: number; y: number }));
  if (out) throw new ToolRefusal(`точката ${pointText(P, out)} е извън стените на апартамента.`);
  for (let i = 0; i < pts.length - 1; i++) { const problem = runProblem(P, pts, i, outline); if (problem) throw new ToolRefusal(problemText(P, problem)); }
  return line;
}

/** The place of a device, at `height` on a wall when `x` has none; refuses one that is not there. */
export function devicePlacement(P: Project, x: DevicePlace, height: number): Placement {
  const p = placePoint(P, 'ceiling' in x ? x : { ...x, height: x.height ?? height });
  if (p.kind === 'wall') return { wallId: p.wallId, t: p.t, side: p.side, ...wallPt(wallById(P, p.wallId)!, p.t), z: p.z };
  if (p.kind !== 'ceiling' || !outlineOf(P).has(p)) throw new ToolRefusal(`точката ${pointText(P, p)} е извън стените на апартамента.`);
  return { wallId: null, x: p.x, y: p.y, z: null };
}

/** Which face of the wall is meant at `along`. */
function faceAt(P: Project, w: Wall, { along, room, side }: { along: number; room?: string; side?: 1 | -1 }): 1 | -1 {
  const all = wallFaces(P, w), here = all.filter((f) => along >= f.from - FACE_TOL && along <= f.to + FACE_TOL);
  const label = (f: { roomId: string; from: number; to: number }) => `${roomName(P, P.layout.rooms.find((r) => r.id === f.roomId)!)} (${m(f.from)}–${m(f.to)} m)`;
  const faces = all.length ? `Лицата ѝ са към: ${all.map(label).join(', ')}.` : 'Тя няма лице към Стая: посочи side.';
  if (room !== undefined) {
    const r = findObject(objectsOf(P), room, 'Стая'), found = new Set(here.filter((f) => f.roomId === r.id).map((f) => f.side));
    if (side !== undefined && found.has(side)) return side;
    if (found.size === 1) return [...found][0]!;
    if (found.size) throw new ToolRefusal(`И двете лица на стена ${w.name} са към Стая „${r.name}“: посочи и side.`);
    throw new ToolRefusal(`Стена ${w.name} при ${m(along)} m няма лице към Стая „${r.name}“. ${faces}`);
  }
  if (side !== undefined) return side;
  const found = new Set(here.map((f) => f.side));
  if (found.size === 1 && new Set(all.map((f) => f.side)).size === 1) return [...found][0]!;
  throw new ToolRefusal(`Не е ясно от коя страна на стена ${w.name} е точката при ${m(along)} m: посочи room. ${faces}`);
}

/** How a point of a Трасе reads: „стена С2 при 4,30 m, височина 2,40 m, към Кухня“. */
export function pointText(P: Project, p: CablePoint): string {
  if (p.kind === 'device') return devById(P, p.deviceId)?.name ?? '?';
  if (p.kind === 'hole') return `Отвор ${holeById(P, p.holeId)?.name ?? '?'}`;
  if (p.kind !== 'wall') return `${p.kind === 'floor' ? 'под' : 'таван'} ${xyText(p.x, p.y)}`;
  const w = wallById(P, p.wallId); if (!w) return 'стена ?';
  const r = deviceRoom(P, p);
  return `стена ${w.name} при ${m(p.t * wallLen(w))} m, височина ${m(ptPos(P, p).z)} m, ${r ? `към ${roomName(P, r)}` : `лице ${p.side ?? 1}`}`;
}

/** Where a Трасе cannot go, why, and what to do about it. */
export function problemText(P: Project, { a, b, why, holeId }: RouteProblem): string {
  if (why === 'outside' && a === b) return `точката ${pointText(P, a)} е извън стените на апартамента.`;
  if (why === 'hole') return `„${pointText(P, a)}“ и „${pointText(P, b)}“ не са от двете страни на Отвор ${holeById(P, holeId)?.name ?? '?'}. Дай преди и след него места от двете страни на това, в което е.`;
  const run = `участъкът от „${pointText(P, a)}“ до „${pointText(P, b)}“`;
  switch (why) {
    case 'outside': return `${run} излиза извън стените на апартамента. Заобиколи с места вътре в него.`;
    case 'faces': return `${run} минава през стената: точките са от двете ѝ страни. За преминаване дай две точки една срещу друга, на същото място и височина, по една на всяко лице.`;
    case 'corner': return `${run} минава през стена: в ъгъла тези две лица не се допират. Провери от коя Стая е всяка точка.`;
    case 'air': return `${run} не лежи на стена, таван или под. Добави точка между тях: на стена, която се допира до двете, или по тавана.`;
  }
}
