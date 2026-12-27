// The summary of a Project: every Стая, device, Табло, Верига and Кабел in a line of its own, with its id.
import { BREAKER_KINDS_BG, enclosureText, type Breaker, type Cable, type Device, type Project, type Room } from '@electro/shared';
import { cableTypeLabel, ROOM_KINDS, TYPES } from '@electro/shared/constants.ts';
import { moduleLabel } from '@electro/shared/frames.ts';
import { enclosureOf, type Panel } from '@electro/shared/front.ts';
import { cableLength, deviceRoom, roomArea, roomName } from '@electro/shared/geometry.ts';
import { z } from 'zod';
import { describeProject, openProject, projectRef } from '../projects.ts';
import { defineTool } from '../tool.ts';

export const getProject = defineTool({
  name: 'get_project',
  title: 'Какво има в Проекта',
  description: 'Обобщение на един Проект или Вариант: всичките му Стаи, устройства (Рамки, Лампи, Разклонителни кутии, Изводи за кабел), Табла, Вериги и Кабели, с id на всяко. '
    + 'Без Трасетата на Кабелите, Конструкцията, Уредите, Осветителните групи и Проверките. Височините са в метри от готовия под.',
  input: z.object({ project: projectRef }),
  readOnly: true,
  run({ project }, { projects }) {
    const opened = openProject(projects, project), P = opened.data;
    return {
      ...describeProject(opened),
      'височина на тавана, m': P.layout.H,
      Стаи: P.layout.rooms.map((r) => room(P, r)),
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

/** after a value that is a Нерешена стойност: it is not decided yet */
const UNRESOLVED = ' (Нерешена стойност)';

const nameOf = (items: readonly { id: string; name: string }[], id: string | null | undefined) => items.find((x) => x.id === id)?.name ?? null;
const round = (v: number, digits: number) => Number(v.toFixed(digits));

const room = (P: Project, r: Room) => ({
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

const device = (P: Project, d: Device) => ({
  id: d.id, име: d.name, вид: TYPES[d.type].label, ...place(P, d),
  ...(d.type === 'frame' ? { Модули: d.modules.map(moduleLabel) } : {}),
  ...(d.type === 'light' ? { 'мощност, W': d.power } : {}),
  ...(d.type === 'outlet' && d.appliance ? { Уред: nameOf(P.appliances, d.appliance) } : {}),
});

const panel = (P: Project, d: Panel) => ({
  id: d.id, име: d.name, ...place(P, d),
  Апарати: P.breakers.filter((b) => b.panelId === d.id).length,
  Корпус: enclosureText(enclosureOf(P, d)),
  ...(d.feed ? { 'захранва се от Верига': nameOf(P.circuits, d.feed) } : {}),
});

/** The Апарат of a Верига, an автомат or RCBO: „Q3 автомат B32“. */
const breaker = (b: Breaker) => `${b.name} ${BREAKER_KINDS_BG[b.kind]} ${b.curve}${b.In}`.trim() + (b.unresolved ? UNRESOLVED : '');

function cable(P: Project, c: Cable) {
  const end = (p: Cable['points'][number] | undefined) => (p?.kind === 'device' ? nameOf(P.devices, p.deviceId) : null);
  return {
    id: c.id, име: c.name, вид: cableTypeLabel(c) + (c.unresolved ? UNRESOLVED : ''), Верига: nameOf(P.circuits, c.circuitId),
    от: end(c.points[0]), до: end(c.points.at(-1)), 'дължина, m': round(cableLength(P, c).value, 2),
  };
}
