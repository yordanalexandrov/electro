// Зоните 0/1/2 в банята (spec #27, §10 т. 7; БДС HD 60364-7-701:2007, 701.30):
// computed from the вана or the душ among the furniture, never stored (§5).
// Pure functions of the Project: the zone a device is in, for Б1–Б4, and the
// shapes of the layer.
//
// The model is the furniture's box in the plan:
// - zone 0 is the box of the вана up to its rim, or of the душ up to 10 cm;
// - zone 1 is the box up to 2,25 m (the space under the вана counts as zone 0 here);
// - zone 2 is the band 60 cm around zone 1, up to 2,25 m, cut by the walls of the Стая.
// A душ without a tray (R = 120 cm from the water outlet) is not modelled: the outlet
// is not in the layout, so its box stands for it.
import type { Device, Furniture, Project, Room, RoomKind } from '@electro/shared';
import { deviceCables, devById, devPos, deviceRoom, distToFurniture, placeFace, roomAt, type XY } from './geometry.ts';
import { isOutlet } from './placement.ts';

export type BathZone = 0 | 1 | 2;

/** Zones 1 and 2 end 2,25 m above the floor (701.32.3, 701.32.4). */
export const ZONE_TOP = 2.25;
/** Zone 2 is 60 cm wide beyond zone 1. */
export const ZONE2_WIDTH = 0.6;
/** Zone 0 of a душ without a tray is the 10 cm over the floor. */
export const SHOWER_ZONE0 = 0.1;
/** A device closer than this to the box of the вана is over it: a вана against a wall is seldom drawn touching its face. */
const ON_EDGE = 0.05;

/** A вана or a душ: where the zones come from, and the Стая they stay in. */
export interface Fixture {
  kind: 'bath' | 'shower';
  furniture: Furniture;
  /** the Стая the fixture stands in, null outside every Стая; the zones do not leave it */
  roomId: string | null;
}

// a word that starts so: „Вана“, „ъглова вана“, but not „Диван“
const BATH = /(^|[^\p{L}])(ван|bath|tub)/iu;
const SHOWER = /(^|[^\p{L}])(душ|shower)/iu;

/** The вани and душове among the furniture of the layout. */
export function bathFixtures(P: Project): Fixture[] {
  return P.layout.furniture.flatMap((f) => {
    const kind = SHOWER.test(f.name) ? 'shower' : BATH.test(f.name) ? 'bath' : null;
    return kind ? [{ kind, furniture: f, roomId: roomAt(P, f.x, f.y)?.id ?? null } as Fixture] : [];
  });
}

/** How high zone 0 of a fixture goes. */
const zone0Top = (f: Fixture): number => Math.min(f.furniture.h, f.kind === 'shower' ? SHOWER_ZONE0 : ZONE_TOP);

/** The zone of a point of the Стая `roomId` for one fixture, or null outside its zones. */
function zoneOf(fx: Fixture, roomId: string | null, x: number, y: number, z: number): BathZone | null {
  if (roomId !== fx.roomId) return null;
  if (z > ZONE_TOP + 1e-9) return null;
  const d = distToFurniture({ x, y }, fx.furniture);
  if (d <= ON_EDGE) return z <= zone0Top(fx) ? 0 : 1;
  return d <= ZONE2_WIDTH + 1e-9 ? 2 : null;
}

/**
 * The zone a device is in, the strictest of all fixtures, or null outside every zone.
 * A device on a wall is taken at the face it is mounted on, as a point (its size is left out).
 */
export const deviceZone = (P: Project, d: Device): BathZone | null => zoneAmong(P, bathFixtures(P), d);

function zoneAmong(P: Project, fixtures: Fixture[], d: Device): BathZone | null {
  if (!fixtures.length) return null;
  const p = devPos(P, d), face = placeFace(P, d);
  const roomId = deviceRoom(P, d)?.id ?? null;
  let best: BathZone | null = null;
  for (const fx of fixtures) {
    const z = zoneOf(fx, roomId, face.x, face.y, p.z);
    if (z !== null && (best === null || z < best)) best = z;
  }
  return best;
}

/** One zone of the layer: a prism over the polygon `pts` from `z0` to `z1`. */
export interface ZoneShape { zone: BathZone; pts: XY[]; z0: number; z1: number }

/** The corners of a box of furniture, grown by `r` with round corners (`r` > 0). */
function boxOutline(f: Furniture, r: number): XY[] {
  const a = f.a || 0, c = Math.cos(a), s = Math.sin(a);
  const at = (u: number, v: number): XY => ({ x: f.x + u * c - v * s, y: f.y + u * s + v * c });
  const hw = f.w / 2, hd = f.d / 2;
  if (r <= 0) return [at(-hw, -hd), at(hw, -hd), at(hw, hd), at(-hw, hd)];
  const out: XY[] = [], N = 6;
  const corners: [number, number, number][] = [[hw, -hd, -Math.PI / 2], [hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI]];
  for (const [u, v, from] of corners) {
    for (let i = 0; i <= N; i++) { const t = from + (i / N) * (Math.PI / 2); out.push(at(u + r * Math.cos(t), v + r * Math.sin(t))); }
  }
  return out;
}

/** The polygon `subject` cut by the convex polygon `clip` (Sutherland–Hodgman). */
function clipConvex(subject: XY[], clip: XY[]): XY[] {
  // the side of the clip edges the inside is on, whatever the order of its corners
  let area = 0;
  for (let i = 0; i < clip.length; i++) { const a = clip[i]!, b = clip[(i + 1) % clip.length]!; area += a.x * b.y - b.x * a.y; }
  const sign = Math.sign(area) || 1;
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i]!, b = clip[(i + 1) % clip.length]!;
    const side = (p: XY) => sign * ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    const input = out; out = [];
    for (let j = 0; j < input.length; j++) {
      const p = input[j]!, q = input[(j + 1) % input.length]!, sp = side(p), sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
    }
  }
  return out;
}

/** The colours of the layer, zone 0 to 2: water blue, stronger nearer the water, the same in 3D and in the Plan. */
export const ZONE_COLOURS: Record<BathZone, string> = { 0: '#1565c0', 1: '#1e88e5', 2: '#64b5f6' };
export const ZONE_OPACITY: Record<BathZone, number> = { 0: 0.32, 1: 0.2, 2: 0.12 };

/** The shapes of the layer of the zones (§10 т. 7): zone 2, 1 and 0 of every fixture, in that order. */
export function zoneShapes(P: Project): ZoneShape[] {
  return bathFixtures(P).flatMap((fx) => {
    const room = P.layout.rooms.find((r) => r.id === fx.roomId);
    const outer = boxOutline(fx.furniture, ZONE2_WIDTH);
    const z2 = room ? clipConvex(room.pts.map(([x, y]) => ({ x, y })), outer) : outer;
    const box = boxOutline(fx.furniture, 0);
    return [
      { zone: 2 as const, pts: z2, z0: 0, z1: ZONE_TOP },
      { zone: 1 as const, pts: box, z0: 0, z1: ZONE_TOP },
      { zone: 0 as const, pts: box, z0: 0, z1: zone0Top(fx) },
    ].filter((s) => s.pts.length >= 3);
  });
}

/** The protection against water in an IP: its second digit, 0 when it is `X` or not given. */
export function ipWater(ip: string): number {
  const m = /^IP[0-9X]([0-9])/i.exec(ip.trim());
  return m ? Number(m[1]) : 0;
}

/** The least protection against water in a zone (701.512.2): IPX7 in zone 0, IPX4 in zones 1 and 2. */
export const minIpWater = (zone: BathZone): number => (zone === 0 ? 7 : 4);

/** The IP of a new lamp (§7 т. 2): IP44 in a баня, IP20 elsewhere. */
export const lampIp = (room: RoomKind | null): string => (room === 'bathroom' ? 'IP44' : 'IP20');

export type BathCheck = 'Б1' | 'Б2' | 'Б3' | 'Б4' | 'Б5' | 'Б6';

/** A кутия in zone 1 is allowed only for the consumers of the zone (701.512.3): one of its Cables reaches a лампа or a Извод за кабел (a бойлер) in zone 0 or 1. */
function feedsZone(P: Project, box: Device, zones: Map<string, BathZone | null>): boolean {
  return deviceCables(P, box).some((c) => c.points.some((p) => {
    if (p.kind !== 'device' || p.deviceId === box.id) return false;
    const d = devById(P, p.deviceId), z = zones.get(p.deviceId);
    return (d?.type === 'light' || d?.type === 'outlet') && z != null && z <= 1;
  }));
}

/**
 * The Проверки for the баня (spec #27, §10), by object: Б1 a device in zone 0, Б2 an IP
 * under the minimum of its zone, Б3 a ключ, a контакт or a чужда кутия in zone 1, Б4 a
 * контакт 230 V in zone 2, Б5 a Табло in a баня, Б6 a баня without the additional bonding.
 * The fixtures and the zones of the devices are found once, for the whole Project.
 */
export function bathChecks(P: Project): { device: (d: Device) => BathCheck[]; room: (r: Room) => BathCheck[] } {
  const fixtures = bathFixtures(P);
  const zones = new Map(P.devices.map((d) => [d.id, zoneAmong(P, fixtures, d)] as const));
  return {
    device: (d) => {
      const out: BathCheck[] = [], zone = zones.get(d.id) ?? null;
      if (zone === 0) out.push('Б1');
      if (zone !== null && (d.type === 'frame' || d.type === 'light' || d.type === 'outlet') && ipWater(d.ip) < minIpWater(zone)) out.push('Б2');
      if (zone === 1 && ((d.type === 'frame' && d.modules.length > 0) || (d.type === 'box' && !feedsZone(P, d, zones)))) out.push('Б3');
      if (zone === 2 && d.type === 'frame' && d.modules.some(isOutlet)) out.push('Б4');
      if (d.type === 'panel' && deviceRoom(P, d)?.kind === 'bathroom') out.push('Б5');
      return out;
    },
    room: (r) => (r.kind === 'bathroom' && !r.bonding ? ['Б6'] : []),
  };
}
