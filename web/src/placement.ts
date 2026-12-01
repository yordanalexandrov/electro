// Проверки за разположение (spec #27, §10, Р1–Р6): the heights of the контакти and
// ключове, the side of the door a ключ is on, how many контакти a Стая has for its
// area and Вид, how near a мивка or котлон a контакт is, and the profile
// „Достъпна среда“. Pure functions of the Project; the text of each Проверка is in
// the catalog in shared/.
import { num, type Device, type Frame, type Furniture, type Module, type Project, type Room, type RoomKind } from '@electro/shared';
import { devPos, placeFace, deviceRoom, roomArea, wallById, wallLen, type XY } from './geometry.ts';

/** One place where a Проверка за разположение fails, with the value against the norm. */
export interface PlacementFinding {
  check: 'Р1' | 'Р2' | 'Р3' | 'Р4' | 'Р5' | 'Р6';
  /** the device or the Стая it fails for */
  kind: 'device' | 'room';
  id: string;
  /** the value against the norm: „1,6 m > 1,5 m“ */
  detail: string;
}

/** Heights of the centre of a Рамка from the finished floor, m (Н3 чл. 1768; Р6 by РД-02-20-2, чл. 64). */
const SOCKET_MIN = 0.3, SOCKET_MAX = 1.5, SWITCH_MAX = 1.0, ACCESS_MIN = 0.4, ACCESS_MAX = 1.2;
/** within a millimetre counts as on the limit */
const EPS = 1e-3;
/** A height to the centimetre, as the Обяснение shows it, so a value shown on the limit passes. */
const toCm = (v: number) => Math.round(v * 100) / 100;

/** A value as the Обяснение writes it, without trailing zeros: „0,3 m“, „7,5 m²“. */
const val = (v: number, unit: string) => num(v).replace(/,?0+$/, '') + ' ' + unit;
const m = (v: number) => val(v, 'm');
const sq = (v: number) => val(v, 'm²');
/** `v` against the range [lo, hi]: „0,2 m < 0,3 m“, or null when it is inside. */
function outside(raw: number, lo: number, hi: number): string | null {
  const v = toCm(raw);
  if (v < lo - EPS) return `${m(v)} < ${m(lo)}`;
  if (v > hi + EPS) return `${m(v)} > ${m(hi)}`;
  return null;
}

/** A гнездо 230 V: the Модул Р1, Р4 and Р5 count as a контакт. A USB гнездо is not one. */
export const isOutlet = (mod: Module): boolean => mod.kind === 'socket' && mod.socket !== 'usb';
const hasOutlet = (f: Frame) => f.modules.some(isOutlet);
const hasSwitch = (f: Frame) => f.modules.some((mod) => mod.kind === 'switch');
const frames = (P: Project): Frame[] => P.devices.filter((d: Device): d is Frame => d.type === 'frame');

export function placementFindings(P: Project): PlacementFinding[] {
  const out: PlacementFinding[] = [];
  const at = (check: PlacementFinding['check'], kind: PlacementFinding['kind'], id: string, detail: string | null) => {
    if (detail !== null) out.push({ check, kind, id, detail });
  };
  for (const f of frames(P)) {
    const z = devPos(P, f).z;
    if (hasOutlet(f)) at('Р1', 'device', f.id, outside(z, SOCKET_MIN, SOCKET_MAX));
    if (hasSwitch(f)) at('Р2', 'device', f.id, outside(z, -Infinity, SWITCH_MAX));
    if (hasSwitch(f)) at('Р3', 'device', f.id, hingeSide(P, f));
    if (hasOutlet(f)) at('Р5', 'device', f.id, nearWet(P, f));
    if (P.settings.accessible && (hasOutlet(f) || hasSwitch(f))) at('Р6', 'device', f.id, outside(z, ACCESS_MIN, ACCESS_MAX));
  }
  for (const r of P.layout.rooms) at('Р4', 'room', r.id, fewOutlets(P, r));
  return out;
}

/** The area per контакт a Вид на Стая asks (Н3 чл. 1768), m²; a Стая without a Вид is жилищна. None for a баня or a друга Стая. */
const AREA_PER_OUTLET: Record<RoomKind | 'null', number | null> = { living: 4, null: 4, kitchen: 2, corridor: 6, bathroom: null, other: null };

/** Р4: the гнезда in the Стая against its area over the area per контакт of its Вид, rounded up. */
function fewOutlets(P: Project, r: Room): string | null {
  const per = AREA_PER_OUTLET[r.kind ?? 'null'], area = roomArea(r);
  if (per === null || !(area > 0)) return null;
  const need = Math.ceil(area / per - EPS);
  const have = frames(P).filter((f) => deviceRoom(P, f)?.id === r.id).reduce((n, f) => n + f.modules.filter(isOutlet).length, 0);
  return have < need ? `${have} < ${need} (${sq(area)} / ${sq(per)})` : null;
}

/** A мивка or котлон by the name of the мебел in the layout. */
const WET = /мивк|котлон|печк|sink|hob|cooktop|cooker|stove/i;

/** Р5: the nearest мивка or котлон nearer the face of the wall at the Рамка than the Праг Р5. */
function nearWet(P: Project, f: Frame): string | null {
  const p = placeFace(P, f);
  let best: { d: number; name: string } | null = null;
  for (const fu of P.layout.furniture) {
    if (!WET.test(fu.name)) continue;
    const d = distRect(p, fu);
    if (!best || d < best.d) best = { d, name: fu.name };
  }
  const limit = P.settings.wetDistance;
  return best && best.d < limit - EPS ? `${m(best.d)} < ${m(limit)} (${best.name})` : null;
}

/** The plan distance from `p` to the footprint of a мебел (a `w` × `d` rectangle about (x, y), turned by `a`). */
function distRect(p: XY, f: Furniture): number {
  const a = f.a ?? 0, dx = p.x - f.x, dy = p.y - f.y;
  const u = dx * Math.cos(a) + dy * Math.sin(a), v = -dx * Math.sin(a) + dy * Math.cos(a);
  return Math.hypot(Math.max(Math.abs(u) - f.w / 2, 0), Math.max(Math.abs(v) - f.d / 2, 0));
}

/** How far from a door Р3 looks for a ключ, m. */
const DOOR_REACH = 1;
/**
 * The lowest opening Р3 takes for a door, m. The layout keeps doors and windows alike, with no
 * kind; a door is at least ~2 m high, a window rarely over 1,6 m, so a lower opening is a window.
 */
const DOOR_MIN_H = 1.8;

/**
 * Р3: a ключ on the wall of a door, within 1 m of it, on the side of the hinges. The layout
 * has no side of the hinges, so they are taken to be by the nearer end of the wall: a door
 * is hung so that it opens against the wall beside it. A door as near one end as the other is left out.
 */
function hingeSide(P: Project, f: Frame): string | null {
  const w = wallById(P, f.wallId);
  if (!w || f.t === undefined) return null;
  const L = wallLen(w), u = f.t * L;
  let near: { gap: number; hinge: boolean } | null = null;
  for (const o of P.layout.doors) {
    if (o.wallId !== w.id || o.h < DOOR_MIN_H) continue;
    const a = o.t * L - o.w / 2, b = o.t * L + o.w / 2;
    if (Math.abs(a - (L - b)) < 0.01 || (u >= a && u <= b)) continue;
    const before = u < a, gap = before ? a - u : u - b;
    const hingeBefore = a < L - b;
    if (gap <= DOOR_REACH && (!near || gap < near.gap)) near = { gap, hinge: before === hingeBefore };
  }
  return near?.hinge ? `${m(near.gap)} от вратата, откъм пантите` : null;
}
