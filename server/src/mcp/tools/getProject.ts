// The summary of a Project: every Стая, device, Табло, Верига and Кабел in a line of its own, with its id.
import { BREAKER_KINDS_BG, enclosureText, num, type Breaker, type Cable, type Device, type Module, type Project, type Room, type RoomKind } from '@electro/shared';
import { z } from 'zod';
import { describeProject, projectRef } from '../projects.ts';
import { defineTool } from '../tool.ts';

export const getProject = defineTool({
  name: 'get_project',
  title: 'Какво има в Проекта',
  description: 'Обобщение на един Проект или Вариант: всичките му Стаи, устройства (Рамки, лампи, разклонителни кутии, Изводи за кабел), Табла, Вериги и Кабели, с id на всяко. '
    + 'Без Трасетата на Кабелите, Конструкцията, Уредите, Осветителните групи и Проверките. Височините са в метри от готовия под.',
  input: z.object({ project: projectRef }),
  readOnly: true,
  run({ project: ref }, { projects }) {
    const opened = projects.open(ref), P = opened.project;
    return {
      ...describeProject(opened),
      'височина на тавана, m': P.layout.H,
      Стаи: P.layout.rooms.map(room),
      устройства: P.devices.filter((d) => d.type !== 'panel').map((d) => device(P, d)),
      Табла: P.devices.filter((d) => d.type === 'panel').map((d) => panel(P, d)),
      Вериги: P.circuits.map((c) => {
        const b = P.breakers.find((x) => x.id === c.breakerId);
        return {
          id: c.id, име: c.name,
          Табло: b && nameOf(P.devices, b.panelId),
          Апарат: b && breaker(b),
          Кабели: P.cables.filter((x) => x.circuitId === c.id).length,
        };
      }),
      Кабели: P.cables.map((c) => cable(P, c)),
    };
  },
});

const ROOM_KINDS: Record<RoomKind, string> = { bathroom: 'баня', kitchen: 'кухня', corridor: 'коридор', living: 'жилищна', other: 'друга' };
const DEVICE_KINDS: Record<Device['type'], string> = { panel: 'Табло', box: 'разклонителна кутия', frame: 'Рамка', light: 'лампа', outlet: 'Извод за кабел' };
const SOCKETS = { schuko: 'гнездо', 'schuko-ip44': 'гнездо IP44', usb: 'гнездо USB' };
/** after a value that is a Нерешена стойност: it is not decided yet */
const UNRESOLVED = ' (Нерешена стойност)';

const nameOf = (items: readonly { id: string; name: string }[], id: string | null | undefined) => items.find((x) => x.id === id)?.name;
const round = (m: number) => Math.round(m * 1000) / 1000;

const room = (r: Room) => ({
  id: r.id, име: r.name, вид: r.kind ? ROOM_KINDS[r.kind] : 'без вид (смята се за жилищна)',
  ...(r.area === undefined ? {} : { 'площ, m²': Math.round(r.area * 100) / 100 }),
});

/** Where a device is: its wall, or the ceiling. */
const place = (P: Project, d: Device) => ({
  място: d.wallId ? `стена ${nameOf([...P.layout.walls, ...P.goneWalls], d.wallId) ?? ''}`.trim() : 'таван',
  ...(d.z === null ? {} : { 'височина, m': round(d.z) }),
});

const device = (P: Project, d: Device) => ({
  id: d.id, име: d.name, вид: DEVICE_KINDS[d.type], ...place(P, d),
  ...(d.type === 'frame' ? { Модули: d.modules.map(module) } : {}),
  ...(d.type === 'light' ? { 'мощност, W': d.power } : {}),
  ...(d.type === 'outlet' && d.appliance ? { Уред: nameOf(P.appliances, d.appliance) } : {}),
});

const module = (m: Module) => (m.kind === 'socket' ? SOCKETS[m.socket] : `ключ с ${m.keys.length} ${m.keys.length === 1 ? 'Клавиш' : 'Клавиша'}`);

const panel = (P: Project, d: Extract<Device, { type: 'panel' }>) => ({
  id: d.id, име: d.name, ...place(P, d),
  Апарати: P.breakers.filter((b) => b.panelId === d.id).length,
  ...(d.enclosure ? { Корпус: enclosureText(d.enclosure) } : {}),
  ...(d.feed ? { 'захранва се от Верига': nameOf(P.circuits, d.feed) } : {}),
});

/** „Q3 автомат B32“, „F1 ДТЗ 40 A, 30 mA“ */
function breaker(b: Breaker): string {
  const rating = b.kind === 'mcb' ? `${b.curve}${b.In}` : b.kind === 'rcbo' ? `${b.curve}${b.In}, ${b.idn} mA` : `${b.In} A`;
  return `${b.name} ${BREAKER_KINDS_BG[b.kind]} ${rating}`.trim() + (b.unresolved ? UNRESOLVED : '');
}

function cable(P: Project, c: Cable) {
  const end = (p: Cable['points'][number] | undefined) => (p?.kind === 'device' ? nameOf(P.devices, p.deviceId) : undefined);
  return {
    id: c.id, име: c.name,
    вид: `${c.kind} ${c.cores}×${num(c.section).replace(/,?0+$/, '')}` + (c.unresolved ? UNRESOLVED : ''),
    Верига: nameOf(P.circuits, c.circuitId) ?? null,
    от: end(c.points[0]) ?? null, до: end(c.points.at(-1)) ?? null,
  };
}
