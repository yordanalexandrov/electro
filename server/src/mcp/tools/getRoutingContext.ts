// All that is needed to choose the places of a Кабел, in the units and names edit_cables takes.
import type { Device, Project, Wall } from '@electro/shared';
import { levelHeight } from '@electro/shared/belts.ts';
import { TYPES, WALL_MATERIALS } from '@electro/shared/constants.ts';
import { circuitLabel, circuitName } from '@electro/shared/circuits.ts';
import { ceilH, devPos, deviceRoom, roomAt, roomName, wallById, wallLen } from '@electro/shared/geometry.ts';
import { holeCables } from '@electro/shared/obstacles.ts';
import { wallFaces, wallJoin } from '@electro/shared/route.ts';
import { holePos } from '@electro/shared/structure.ts';
import { z } from 'zod';
import { nameOf, round } from '../describe.ts';
import { fromInput, page } from '../page.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { defineTool } from '../tool.ts';

const m = (v: number) => round(v, 3);

export const getRoutingContext = defineTool({
  name: 'get_routing_context',
  title: 'Какво има за Трасе',
  description: 'Всичко нужно, за да се избере откъде да мине Кабел: стените с дължини, лица към Стаите и места на допиране, вратите и прозорците, мебелите, поясите, устройствата, Вериги, '
    + 'Гредите, Колоните, Отворите, Окачените тавани, Обшивките и Забранените зони. Всичко е в метри. Координатите са по Плана: x надясно, y надолу; „по стената“ е от началото ѝ, както along в edit_cables.',
  input: z.object({ project: projectRef, show: showInput, from: fromInput }),
  readOnly: true,
  run({ project, show, from }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data;
    const { rows, note } = page(rowsOf(P), from);
    const groups: Record<string, object[]> = {};
    for (const { group, row } of rows) (groups[group] ??= []).push(row);
    return {
      ...answerHeader(opened),
      'височина на тавана': ceilH(P),
      пояси: {
        профил: P.settings.beltProfile === 'din' ? 'DIN 18015-3' : 'Наредба № 3',
        'belt: ceiling, на височина': m(levelHeight(P, 'ceiling', null)), 'belt: floor, на височина': m(levelHeight(P, 'floor', null)),
        правило: 'По стена Кабелът върви хоризонтално в пояс, а вертикално право над или под устройство или до врата. По тавана е свободен; в пода е до 0,15 m от стена.',
      },
      ...groups, ...note,
    };
  },
});

function rowsOf(P: Project): { group: string; row: object }[] {
  const of = (group: string, rows: object[]) => rows.map((row) => ({ group, row }));
  const span = (wallId: string, side: 1 | -1, t1: number, t2: number) => {
    const w = wallById(P, wallId), L = w ? wallLen(w) : 0, r = deviceRoom(P, { wallId, side, t: (t1 + t2) / 2 });
    return { стена: w?.name ?? null, лице: side, 'към Стая': r ? roomName(P, r) : null, 'по стената': [m(t1 * L), m(t2 * L)] };
  };
  return [
    ...of('стени', P.layout.walls.map((w) => wall(P, w))),
    ...of('Стаи', P.layout.rooms.map((r) => ({ id: r.id, име: roomName(P, r), ъгли: r.pts.map(([x, y]) => [m(x), m(y)]) }))),
    ...of('мебели', P.layout.furniture.map((f) => {
      const r = roomAt(P, f.x, f.y);
      return { име: f.name, Стая: r ? roomName(P, r) : null, център: [m(f.x), m(f.y)], ширина: m(f.w), дълбочина: m(f.d), височина: m(f.h), ...(f.a ? { 'завъртане, °': round(f.a * 180 / Math.PI, 1) } : {}) };
    })),
    ...of('устройства', P.devices.map((d) => device(P, d))),
    ...of('Вериги', P.circuits.map((c) => ({ id: c.id, име: circuitName(P, c).value, 'в приложението': circuitLabel(P, c) }))),
    ...of('Греди', P.beams.map((b) => ({ id: b.id, име: b.name, от: [m(b.x1), m(b.y1)], до: [m(b.x2), m(b.y2)], ширина: m(b.w), 'изместване от оста': m(b.off), 'под тавана': m(b.depth) }))),
    ...of('Колони', P.columns.map((c) => ({ id: c.id, име: c.name, център: [m(c.x), m(c.y)], ширина: m(c.w), дълбочина: m(c.d), 'завъртане, °': round(c.a * 180 / Math.PI, 1) }))),
    ...of('Отвори', P.holes.map((o) => {
      const p = holePos(P, o), host = o.host === 'beam' ? nameOf(P.beams, o.hostId) : o.host === 'column' ? nameOf(P.columns, o.hostId) : wallById(P, o.hostId)?.name;
      return { id: o.id, име: o.name, в: host ?? null, на: [m(p.x), m(p.y)], височина: m(o.z), 'диаметър, mm': round(o.dia * 1000, 1), състояние: o.status === 'permitted' ? 'разрешен' : 'съществуващ', Кабели: holeCables(P, o).map((c) => c.name) };
    })),
    ...of('Окачени тавани', P.ceilings.map((c) => ({ id: c.id, име: c.name, височина: m(c.h), ъгли: c.pts.map(([x, y]) => [m(x), m(y)]) }))),
    ...of('Предстенни обшивки', P.linings.map((l) => ({ id: l.id, име: l.name, ...span(l.wallId, l.side, l.t1, l.t2), кухина: m(l.depth) }))),
    ...of('Забранени зони', P.zones.map((o) => ({
      id: o.id, име: o.name, причина: o.reason,
      ...(o.on === 'wall' ? { ...span(o.wallId, o.side, o.t1, o.t2), височина: [m(o.z1), m(o.z2)] } : { място: o.on === 'floor' ? 'под' : 'таван', от: [m(o.x1), m(o.y1)], до: [m(o.x2), m(o.y2)] }),
    }))),
  ];
}

function wall(P: Project, w: Wall) {
  const L = wallLen(w), faces = wallFaces(P, w);
  const joins = P.layout.walls.flatMap((x) => { const j = x === w ? null : wallJoin(w, x); return j ? [{ стена: x.name, 'по стената': m(j.a * L) }] : []; });
  const doors = P.layout.doors.filter((o) => o.wallId === w.id);
  return {
    id: w.id, име: w.name, от: [m(w.x1), m(w.y1)], до: [m(w.x2), m(w.y2)], дължина: m(L), дебелина: m(w.th), материал: WALL_MATERIALS[w.material],
    лица: ([1, -1] as const).map((side) => ({ лице: side, Стаи: faces.filter((f) => f.side === side).map((f) => ({ Стая: nameOfRoom(P, f.roomId), 'по стената': [m(f.from), m(f.to)] })) })),
    'допира се до': joins,
    ...(doors.length ? { 'врати и прозорци': doors.map((o) => ({ id: o.id, вид: o.kind === 'door' ? 'врата' : 'прозорец', 'по стената': [m(o.t * L - o.w / 2), m(o.t * L + o.w / 2)], височина: [m(o.z), m(o.z + o.h)] })) } : {}),
  };
}
const nameOfRoom = (P: Project, id: string) => roomName(P, P.layout.rooms.find((r) => r.id === id)!);

function device(P: Project, d: Device) {
  const p = devPos(P, d), w = wallById(P, d.wallId), r = deviceRoom(P, d);
  return {
    id: d.id, име: d.name, вид: TYPES[d.type].label, Стая: r ? roomName(P, r) : null,
    ...(w ? { стена: w.name, лице: d.side ?? 1, 'по стената': m(d.t! * wallLen(w)) } : { таван: [m(p.x), m(p.y)] }), височина: m(p.z),
  };
}
