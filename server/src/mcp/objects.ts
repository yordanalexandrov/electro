// Every object of a Project that has an id, of any kind, as the tools find and name it.
import type { Project } from '@electro/shared';
import { TYPES } from '@electro/shared/constants.ts';
import { circuitLabel, circuitName } from '@electro/shared/circuits.ts';
import { roomName } from '@electro/shared/geometry.ts';
import { groupLabel } from '@electro/shared/lighting.ts';
import { resolve } from './resolve.ts';

export interface ObjectRef {
  id: string;
  name: string;
  /** in words: „Стая“, „Рамка“, „Верига“ */
  kind: string;
  aliases?: string[];
}

export function objectsOf(P: Project): ObjectRef[] {
  const named = (kind: string, items: readonly { id: string; name: string }[]) => items.map((x): ObjectRef => ({ id: x.id, name: x.name, kind }));
  return [
    ...P.layout.rooms.map((r): ObjectRef => ({ id: r.id, name: roomName(P, r), kind: 'Стая' })),
    ...P.devices.map((d): ObjectRef => ({ id: d.id, name: d.name, kind: TYPES[d.type].label })),
    ...named('Апарат', P.breakers),
    ...P.circuits.map((c): ObjectRef => ({ id: c.id, name: circuitName(P, c).value, kind: 'Верига', aliases: [circuitLabel(P, c)] })),
    ...named('Кабел', P.cables),
    ...P.groups.map((g): ObjectRef => ({ id: g.id, name: groupLabel(g), kind: 'Осветителна група' })),
    ...named('Уред', P.appliances),
    ...named('Стена', P.layout.walls), ...named('Стена', P.goneWalls),
    // a door or a window has no name: only its id finds it
    ...P.layout.doors.map((o): ObjectRef => ({ id: o.id, name: '', kind: o.kind === 'door' ? 'Врата' : 'Прозорец' })),
    ...named('Греда', P.beams), ...named('Колона', P.columns), ...named('Отвор', P.holes),
    ...named('Окачен таван', P.ceilings), ...named('Предстенна обшивка', P.linings), ...named('Забранена зона', P.zones),
  ];
}

/** The object `ref` names, by id or by a name only it has; of one kind when `kind` is given. Refuses otherwise. */
export function findObject(objects: readonly ObjectRef[], ref: string, kind?: string): ObjectRef {
  return resolve(kind ? objects.filter((x) => x.kind === kind) : objects, ref, {
    one: kind ?? 'обект', hint: 'get_project показва Стаите, устройствата, Таблата, Веригите и Кабелите.',
    describe: (x) => ({ вид: x.kind }), aliases: (x) => x.aliases ?? [],
  });
}
