// How the objects of a Project read in the answers: what get_project says of each in one line and get_objects
// starts from. Lengths and heights are in metres; the keys say so.
import { BREAKER_KINDS_BG, enclosureText, type Breaker, type Cable, type Device, type Project, type Room } from '@electro/shared';
import { cableTypeLabel, ROOM_KINDS, TYPES } from '@electro/shared/constants.ts';
import { moduleLabel } from '@electro/shared/frames.ts';
import { enclosureOf, type Panel } from '@electro/shared/front.ts';
import { cableLength, deviceRoom, roomArea, roomName } from '@electro/shared/geometry.ts';

/** after a value that is a Нерешена стойност: it is not decided yet */
export const UNRESOLVED = ' (Нерешена стойност)';

export const nameOf = (items: readonly { id: string; name: string }[], id: string | null | undefined): string | null => items.find((x) => x.id === id)?.name ?? null;
export const round = (v: number, digits: number): number => Number(v.toFixed(digits));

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

export const describeDevice = (P: Project, d: Device) => ({
  id: d.id, име: d.name, вид: TYPES[d.type].label, ...place(P, d),
  ...(d.type === 'frame' ? { Модули: d.modules.map(moduleLabel) } : {}),
  ...(d.type === 'light' ? { 'мощност, W': d.power } : {}),
  ...(d.type === 'outlet' && d.appliance ? { Уред: nameOf(P.appliances, d.appliance) } : {}),
});

export const describePanel = (P: Project, d: Panel) => ({
  id: d.id, име: d.name, ...place(P, d),
  Апарати: P.breakers.filter((b) => b.panelId === d.id).length,
  Корпус: enclosureText(enclosureOf(P, d)),
  ...(d.feed ? { 'захранва се от Верига': nameOf(P.circuits, d.feed) } : {}),
});

/** The Апарат of a Верига, an автомат or RCBO: „Q3 автомат B32“. */
export const describeBreaker = (b: Breaker): string => `${b.name} ${BREAKER_KINDS_BG[b.kind]} ${b.curve}${b.In}`.trim() + (b.unresolved ? UNRESOLVED : '');

export function describeCable(P: Project, c: Cable) {
  const end = (p: Cable['points'][number] | undefined) => (p?.kind === 'device' ? nameOf(P.devices, p.deviceId) : null);
  return {
    id: c.id, име: c.name, вид: cableTypeLabel(c) + (c.unresolved ? UNRESOLVED : ''), Верига: nameOf(P.circuits, c.circuitId),
    от: end(c.points[0]), до: end(c.points.at(-1)), 'дължина, m': round(cableLength(P, c).value, 2),
  };
}
