// All that is needed to choose the places of a Кабел, in the units and names edit_cables takes.
import type { Device, Project, Wall, WallSide } from '@electro/shared';
import { levelHeight } from '@electro/shared/belts.ts';
import { TYPES, WALL_MATERIALS } from '@electro/shared/constants.ts';
import { circuitLabel, circuitName } from '@electro/shared/circuits.ts';
import { ceilH, devPos, deviceRoom, isStrip, roomAt, roomName, wallById, wallLen } from '@electro/shared/geometry.ts';
import { wallFaces, wallJoin } from '@electro/shared/route.ts';
import { lampWatts } from '@electro/shared/strips.ts';
import { z } from 'zod';
import { describeStrip, faceSpan, holeValues, lampKind, nicheEdges, stripPoints, metres as m, round } from '../describe.ts';
import { fromInput, page } from '../page.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { defineTool } from '../tool.ts';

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
  const span = (wallId: string, side: WallSide, t1: number, t2: number) => {
    const { wall, room, from, to } = faceSpan(P, wallId, side, t1, t2);
    return { стена: wall?.name ?? null, лице: side, 'към Стая': room, 'по стената': [from, to] };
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
      const v = holeValues(P, o);
      return { id: o.id, име: o.name, в: v.host, на: [v.x, v.y], височина: v.z, 'диаметър, mm': v.dia, състояние: v.status, Кабели: v.cables.map((c) => c.name) };
    })),
    ...of('Окачени тавани', P.ceilings.map((c) => ({ id: c.id, име: c.name, височина: m(c.h), ъгли: c.pts.map(([x, y]) => [m(x), m(y)]), ...nicheEdges(P, c) }))),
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
    id: d.id, име: d.name, вид: TYPES[d.type].label, ...lampKind(d), Стая: r ? roomName(P, r) : null,
    ...(w ? { стена: w.name, лице: d.side ?? 1, 'по стената': m(d.t! * wallLen(w)) } : { таван: [m(p.x), m(p.y)] }), височина: m(p.z),
    ...(isStrip(d) ? { 'мощност, W': round(lampWatts(P, d), 1), ...describeStrip(P, d), ...stripPoints(P, d) } : {}),
  };
}
