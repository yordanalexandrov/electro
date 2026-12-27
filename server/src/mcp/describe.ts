// How the objects of a Project read in the answers: what get_project says of each in one line and get_objects
// starts from. Lengths and heights are in metres; the keys say so.
import { BREAKER_KINDS_BG, enclosureText, type Breaker, type Cable, type Device, type Hole, type LightingGroup, type Project, type Room } from '@electro/shared';
import { cableTypeLabel, ROOM_KINDS, TYPES } from '@electro/shared/constants.ts';
import { moduleLabel } from '@electro/shared/frames.ts';
import { enclosureOf, type Panel } from '@electro/shared/front.ts';
import { cableLength, deviceRoom, roomArea, roomName } from '@electro/shared/geometry.ts';
import { holeHostSpan } from '@electro/shared/holes.ts';
import { allKeys, groupById, groupKeys, groupLabel, groupMembers } from '@electro/shared/lighting.ts';
import { holeCables, obstacleName } from '@electro/shared/obstacles.ts';
import { holePos } from '@electro/shared/structure.ts';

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

export function describeCable(P: Project, c: Cable) {
  const end = (p: Cable['points'][number] | undefined) => (p?.kind === 'device' ? nameOf(P.devices, p.deviceId) : null);
  return {
    id: c.id, име: c.name, вид: cableTypeLabel(c) + (c.unresolved ? UNRESOLVED : ''), Верига: nameOf(P.circuits, c.circuitId),
    от: end(c.points[0]), до: end(c.points.at(-1)), 'дължина, m': round(cableLength(P, c).value, 2),
  };
}

/** An Отвор: in what, where, how high and how wide, whether it is разрешен and why, and the Кабели through it. */
export function describeHole(P: Project, o: Hole) {
  const p = holePos(P, o), span = holeHostSpan(P, o), kind = o.host, reason = o.reason.trim();
  return {
    в: { id: o.hostId, име: nameOf({ beam: P.beams, column: P.columns, wall: [...P.layout.walls, ...P.goneWalls] }[kind], o.hostId) },
    място: obstacleName(P, { kind, id: o.hostId }) + (span && kind !== 'column' ? `, на ${round(o.t * span.length, 3)} m от началото` : ''),
    x: round(p.x, 3), y: round(p.y, 3), 'височина, m': round(o.z, 3), 'диаметър, mm': round(o.dia * 1000, 1),
    състояние: o.status === 'permitted' ? 'разрешен' : 'съществуващ', ...(reason ? { причина: reason } : {}),
    Кабели: holeCables(P, o).map((c) => ({ id: c.id, име: c.name })),
  };
}
