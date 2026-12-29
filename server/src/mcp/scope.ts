// A part of a Project: one Стая, one Верига or one Кабел with what belongs to it, for the tools that answer
// about a part only.
import type { Cable, CablePoint, Circuit, Device, Furniture, LightingGroup, Project, Room } from '@electro/shared';
import { inPoly } from '@electro/shared/util.ts';
import { circuitDevices, deviceCircuits, rcdsAbove } from '@electro/shared/circuits.ts';
import { deviceRoom, deviceRooms, devById, placeFace, ptPos, roomAt, type XY } from '@electro/shared/geometry.ts';
import { groupKeys, groupMembers } from '@electro/shared/lighting.ts';

/** How often along a Участък the Стая is looked up, m. */
const STEP = 0.1;

/** Where a point of a Трасе is in the plan; on a wall, just in front of the face it is on, as for a device. */
function inPlan(P: Project, p: CablePoint): XY {
  const on = p.kind === 'device' ? devById(P, p.deviceId) : p.kind === 'wall' ? p : undefined;
  return on?.wallId ? placeFace(P, on, 0.05) : ptPos(P, p);
}

/** The Стаи the Трасе goes through, each once, from its start. */
export function cableRooms(P: Project, c: Cable): Room[] {
  const out = new Set<Room>(), pts = c.points.map((p) => inPlan(P, p));
  pts.slice(1).forEach((b, i) => {
    const a = pts[i]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP));
    for (let k = 0; k <= n; k++) { const r = roomAt(P, a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n); if (r) out.add(r); }
  });
  return [...out];
}

export interface RoomContents { devices: Device[]; cables: Cable[]; circuits: Circuit[]; groups: LightingGroup[]; furniture: Furniture[] }
/** What is in a Стая: its devices, the Кабели that go through it, and the Вериги and Осветителни групи of its devices. */
export function roomContents(P: Project, r: Room): RoomContents {
  const devices = P.devices.filter((d) => deviceRooms(P, d).includes(r)), here = new Set(devices);
  const circuits = new Set(devices.flatMap((d) => (d.type === 'panel' ? [] : deviceCircuits(P, d).value)));
  return {
    devices, cables: P.cables.filter((c) => cableRooms(P, c).includes(r)), circuits: P.circuits.filter((c) => circuits.has(c)),
    groups: P.groups.filter((g) => groupMembers(P, g.id).some((d) => here.has(d)) || groupKeys(P, g.id).some((k) => here.has(k.frame))),
    furniture: P.layout.furniture.filter((f) => roomAt(P, f.x, f.y) === r),
  };
}

const ids = (...lists: (readonly { id: string }[])[]) => new Set(lists.flatMap((l) => l.map((x) => x.id)));
const holesOf = (P: Project, cables: readonly Cable[]) => P.holes.filter((h) => cables.some((c) => c.points.some((p) => p.kind === 'hole' && p.holeId === h.id)));

/** The ids of a Стая and of all in it, with the Апарати of a Табло there and the Конструкция with Проверки: Отвори, Окачени тавани, Обшивки and Забранени зони. */
export function roomScope(P: Project, r: Room): Set<string> {
  const has = roomContents(P, r), at = (x: number, y: number) => roomAt(P, x, y) === r;
  const onFace = (o: { wallId: string; side: number; t1: number; t2: number }) => deviceRoom(P, { wallId: o.wallId, side: o.side, t: (o.t1 + o.t2) / 2 }) === r;
  return ids([r], has.devices, has.cables, has.circuits, has.groups,
    P.breakers.filter((b) => has.devices.some((d) => d.id === b.panelId)),
    P.holes.filter((h) => { const p = ptPos(P, { kind: 'hole', holeId: h.id }); return at(p.x, p.y); }),
    P.ceilings.filter((c) => c.pts.some(([x, y]) => at(x, y)) || r.pts.some(([x, y]) => inPoly(c.pts, x, y))),
    P.linings.filter(onFace),
    P.zones.filter((z) => (z.on === 'wall' ? onFace(z) : at((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2))));
}

/** The ids of a Верига, its Апарат and the ДТЗ above, its Кабели with the Отвори they go through, and its devices with their Осветителни групи; not of the Табло it starts from. */
export function circuitScope(P: Project, c: Circuit): Set<string> {
  const cables = P.cables.filter((x) => x.circuitId === c.id), devices = circuitDevices(P, c).filter((d) => d.type !== 'panel'), here = new Set(devices);
  return ids([c], P.breakers.filter((b) => b.id === c.breakerId), rcdsAbove(P, c), cables, holesOf(P, cables), devices,
    P.groups.filter((g) => groupMembers(P, g.id).some((d) => here.has(d))));
}

/** The ids of a Кабел and of the Отвори it goes through. */
export const cableScope = (P: Project, c: Cable): Set<string> => ids([c], holesOf(P, [c]));
