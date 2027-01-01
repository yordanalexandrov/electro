// How the objects of a Project read in the answers: what get_project says of each in one line and get_objects
// starts from. Lengths and heights are in metres; the keys say so.
import { BREAKER_KINDS_BG, enclosureText, mm2, type Breaker, type Cable, type Ceiling, type Circuit, type Device, type Hole, type LightingGroup, type Project, type Room, type WallSide } from '@electro/shared';
import { deviceZone } from '@electro/shared/bathZones.ts';
import { breakerLabel, circuitLabel, deviceCircuits } from '@electro/shared/circuits.ts';
import { cableTypeLabel, LAMP_KINDS, ROOM_KINDS, TYPES } from '@electro/shared/constants.ts';
import { moduleLabel } from '@electro/shared/frames.ts';
import { enclosureOf, type Panel } from '@electro/shared/front.ts';
import { cableLength, deviceCables, deviceRoom, devPos, fedPoint, isNiche, isStrip, roomArea, roomName, stripLine, wallById, wallLen } from '@electro/shared/geometry.ts';
import { holeHost, holeHostSpan } from '@electro/shared/holes.ts';
import { allKeys, groupById, groupKeys, groupLabel, groupMembers } from '@electro/shared/lighting.ts';
import { holeCables, obstacleName } from '@electro/shared/obstacles.ts';
import { edgeLength, edgeWalls, nicheCeiling } from '@electro/shared/niche.ts';
import { STRIP_MOUNTS, driverText, lampWatts, stripDriver, stripLength, stripMount } from '@electro/shared/strips.ts';
import { holePos } from '@electro/shared/structure.ts';

/** after a value that is a Нерешена стойност: it is not decided yet */
export const UNRESOLVED = ' (Нерешена стойност)';

export const nameOf = (items: readonly { id: string; name: string }[], id: string | null | undefined): string | null => items.find((x) => x.id === id)?.name ?? null;
export const round = (v: number, digits: number): number => Number(v.toFixed(digits));

type Named = { id: string; name: string };
export const ref = (o: Named) => ({ id: o.id, име: o.name });
export const refs = (items: readonly Named[]) => items.map(ref);
export const circuitRef = (P: Project, c: Circuit) => ({ id: c.id, име: c.name.trim() || circuitLabel(P, c) });
export const byId = <T extends { id: string }>(items: readonly T[], id: string | null | undefined): T | undefined => items.find((x) => x.id === id);
/** Metres in an answer: to the millimetre. */
export const metres = (v: number) => round(v, 3);
/** The key only when there is something under it. */
export const some = <T>(key: string, v: T | undefined | null | '') => (v === undefined || v === null || v === '' ? {} : { [key]: v });

/** A part of a face of a wall, from `t1` to `t2` along it: the wall, the Стая it looks to, and where it is, m from the start of the wall. */
export function faceSpan(P: Project, wallId: string, side: WallSide, t1: number, t2: number) {
  const wall = wallById(P, wallId), L = wall ? wallLen(wall) : 0, r = deviceRoom(P, { wallId, side, t: (t1 + t2) / 2 });
  return { wall, room: r ? roomName(P, r) : null, from: metres(t1 * L), to: metres(t2 * L) };
}

/** A place on a wall: which one, how far along it from its start and, with a face, which Стая that looks to. */
export function onWall(P: Project, wallId: string, t: number, side?: number) {
  const w = wallById(P, wallId), r = side === undefined ? undefined : deviceRoom(P, { wallId, t, side });
  return { ...(w ? { стена: ref(w), 'по стената, m': metres(t * wallLen(w)) } : {}), ...some('към Стая', r && roomName(P, r)) };
}

export const describeRoom = (P: Project, r: Room) => ({
  id: r.id, име: roomName(P, r), вид: r.kind ? ROOM_KINDS[r.kind] : 'без вид (жилищна)', 'площ, m²': round(roomArea(r), 2),
});

/** Where a device is: its Стая, and its wall or the ceiling. */
function place(P: Project, d: Device) {
  const r = deviceRoom(P, d);
  return {
    Стая: r ? roomName(P, r) : null,
    // the wall of an Откачен обект is among the gone ones
    място: d.wallId ? `стена ${nameOf([...P.layout.walls, ...P.goneWalls], d.wallId)}` : 'таван',
    ...(d.z === null ? {} : { 'височина, m': round(d.z, 3) }),
  };
}

/** The вид of a Лампа; nothing for any other device. */
export const lampKind = (d: Device) => (d.type === 'light' ? { 'вид лампа': LAMP_KINDS[d.kind].label } : {});

/** What a ЛЕД лента has besides the rest of a Лампа: how long it is, how its Профил is mounted or where its Ниша is, its Драйвер and where its Кабел ends; nothing for any other device. */
export function describeStrip(P: Project, d: Device) {
  if (!isStrip(d)) return {};
  const fed = fedPoint(P, d);
  const c = isNiche(d) ? nicheCeiling(P, d) : undefined, L = c && isNiche(d) ? edgeLength(c, d.edge) : 0;
  const held = isNiche(d) ? { Ниша: { 'Окачен таван': c?.name ?? null, край: d.edge + 1, 'от, m': metres(d.from * L), 'до, m': metres(d.to * L), 'процеп, m': d.gap } } : { Профил: STRIP_MOUNTS[stripMount(P, d)].full };
  return { 'дължина, m': metres(stripLength(P, d).value), 'мощност на метър, W/m': d.wattsPerMetre, ...held, Драйвер: driverText(stripDriver(P, d).value), 'място на драйвера': d.driverPlace || 'не е описано', 'захранен край': [metres(fed.x), metres(fed.y)] };
}
/** The краища of an Окачен таван a Ниша can be along, by their number, with the wall each part of them is by. */
export function nicheEdges(P: Project, c: Ceiling) {
  const all = c.pts.flatMap((_, i) => edgeWalls(P, c, i).map((w) => ({ край: i + 1, 'дължина, m': metres(edgeLength(c, i)), стена: w.wall.name, 'по края, m': [metres(w.from), metres(w.to)] })));
  return all.length ? { 'краища за Ниша': all } : {};
}
/** The points of a ЛЕД лента; nothing for any other device. */
export const stripPoints = (P: Project, d: Device) => (isStrip(d) ? { линия: stripLine(P, d).map(([x, y]) => [metres(x), metres(y)]) } : {});

export const describeDevice = (P: Project, d: Device) => ({
  id: d.id, име: d.name, вид: TYPES[d.type].label, ...place(P, d),
  ...(d.type === 'frame' ? { Модули: d.modules.map(moduleLabel) } : {}),
  ...lampKind(d), ...(d.type === 'light' ? { 'мощност, W': round(lampWatts(P, d), 1), ...describeStrip(P, d) } : {}),
  ...(d.type === 'outlet' && d.appliance ? { Уред: nameOf(P.appliances, d.appliance) } : {}),
});

export const groupRef = (g: LightingGroup) => ({ id: g.id, име: groupLabel(g) });
const groupOf = (P: Project, id: string | null) => { const g = groupById(P, id); return g ? groupRef(g) : null; };

/**
 * The Клавиши of a Рамка, or of one Модул in it, each by its number in the whole Рамка: as the app numbers them, and
 * as edit_lighting takes them.
 */
export const describeKeys = (P: Project, frameId: string, module?: number) => allKeys(P)
  .filter((k) => k.frame.id === frameId && (module === undefined || k.ref.module === module))
  .map((k) => ({ Клавиш: k.number, 'Осветителна група': groupOf(P, k.key.group) }));

/** What a device has to do with the lighting: the Клавиши of a Рамка, the група of a lamp or a Извод. */
export function describeSwitching(P: Project, d: Device) {
  if (d.type === 'light' || d.type === 'outlet') return { 'Осветителна група': groupOf(P, d.group) };
  const keys = d.type === 'frame' ? describeKeys(P, d.id) : [];
  return keys.length ? { Клавиши: keys } : {};
}

/** What a група is made of: its lamps and Изводи, and its Клавиши with their Рамки. */
export const groupMakeup = (P: Project, g: LightingGroup) => ({
  членове: groupMembers(P, g.id).map((d) => ({ id: d.id, име: d.name })),
  Клавиши: groupKeys(P, g.id).map((k) => ({ id: k.frame.id, име: k.frame.name, Клавиш: k.number })),
});

export const describePanel = (P: Project, d: Panel) => ({
  id: d.id, име: d.name, ...place(P, d),
  Апарати: P.breakers.filter((b) => b.panelId === d.id).length,
  Корпус: enclosureText(enclosureOf(P, d)),
  ...(d.feed ? { 'захранва се от Верига': nameOf(P.circuits, d.feed) } : {}),
});

/** The Апарат of a Верига, an автомат or RCBO: „Q3 автомат B32“. */
export const describeBreaker = (b: Breaker): string => `${b.name} ${BREAKER_KINDS_BG[b.kind]} ${b.curve}${b.In}`.trim() + (b.unresolved ? UNRESOLVED : '');

/** Everything about a device: `describeDevice` with its exact place, its parts, its Кабели and Вериги. */
export function deviceDetails(P: Project, d: Device) {
  const p = devPos(P, d), zone = deviceZone(P, d);
  const applianceRef = (id: string | undefined) => { const a = byId(P.appliances, id); return a ? ref(a) : null; };
  return {
    ...(d.type === 'panel' ? describePanel(P, d) : describeDevice(P, d)),
    x: metres(p.x), y: metres(p.y), 'височина, m': metres(p.z), ...(d.wallId ? onWall(P, d.wallId, d.t!) : {}),
    ...stripPoints(P, d),
    ...(zone === null ? {} : { 'Зона в баня': zone }),
    ...('ip' in d ? { IP: d.ip } : {}),
    ...(d.type === 'frame' ? {
      места: d.slots, монтаж: d.orient === 'h' ? 'хоризонтална' : 'вертикална',
      Модули: d.modules.map((x, i) => ({
        Модул: i + 1, вид: moduleLabel(x),
        ...(x.kind === 'socket' ? some('Уред', applianceRef(x.appliance)) : x.kind === 'switch' ? { Клавиши: describeKeys(P, d.id, i) } : {}),
      })),
    } : {}),
    ...(d.type === 'box' ? { 'ревизионен отвор': d.access ?? false } : {}),
    ...(d.type === 'light' || d.type === 'outlet' ? describeSwitching(P, d) : {}),
    ...(d.type === 'outlet' ? { Уред: applianceRef(d.appliance) } : {}),
    ...(d.type === 'panel' ? {
      Апарати: P.breakers.filter((b) => b.panelId === d.id).map((b) => ({ id: b.id, Апарат: breakerLabel(b) })),
      ...(d.feed ? {} : { Входно: true, 'захранващ кабел': { 'дължина, m': d.supplyLength ?? 'не е въведена', сечение: d.supplySection === undefined ? 'не е въведено' : mm2(d.supplySection) } }),
    } : {}),
    Кабели: refs(deviceCables(P, d)), Вериги: deviceCircuits(P, d).value.map((c) => circuitRef(P, c)),
  };
}

export function describeCable(P: Project, c: Cable) {
  const end = (p: Cable['points'][number] | undefined) => (p?.kind === 'device' ? nameOf(P.devices, p.deviceId) : null);
  return {
    id: c.id, име: c.name, вид: cableTypeLabel(c) + (c.unresolved ? UNRESOLVED : ''), Верига: nameOf(P.circuits, c.circuitId),
    от: end(c.points[0]), до: end(c.points.at(-1)), 'дължина, m': round(cableLength(P, c).value, 2),
  };
}

/** The values of an Отвор, for the answers that tell of it more or less. */
export function holeValues(P: Project, o: Hole) {
  const p = holePos(P, o);
  return { host: holeHost(P, o)?.name ?? null, x: metres(p.x), y: metres(p.y), z: metres(o.z), dia: round(o.dia * 1000, 1), status: o.status === 'permitted' ? 'разрешен' : 'съществуващ', cables: holeCables(P, o) };
}

/** An Отвор: in what, where, how high and how wide, whether it is разрешен and why, and the Кабели through it. */
export function describeHole(P: Project, o: Hole) {
  const v = holeValues(P, o), span = holeHostSpan(P, o), reason = o.reason.trim();
  return {
    в: { id: o.hostId, име: v.host },
    място: obstacleName(P, { kind: o.host, id: o.hostId }) + (span && o.host !== 'column' ? `, на ${metres(o.t * span.length)} m от началото` : ''),
    x: v.x, y: v.y, 'височина, m': v.z, 'диаметър, mm': v.dia,
    състояние: v.status, ...(reason ? { причина: reason } : {}),
    Кабели: refs(v.cables),
  };
}
