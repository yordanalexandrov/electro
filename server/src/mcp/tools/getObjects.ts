// Everything about the objects asked for, of any kind, and on request the Обяснение of each computed value.
import {
  BREAKER_FIELDS, BREAKER_KINDS_BG, LAYING_PLACES, num, outerDia, unresolvedOr,
  type Breaker, type Cable, type Circuit, type ForbiddenZone, type Project, type Room, type Wall, type WallSide,
} from '@electro/shared';
import { applianceEndpoint, applianceTemplate } from '@electro/shared/appliances.ts';
import { ceilingArea } from '@electro/shared/cavity.ts';
import { effectiveSegments } from '@electro/shared/cavityChecks.ts';
import { breakerLabel, circuitDevices, circuitKc, circuitLabel, circuitPanelId, fedPanels, powerText, rcdLabel, rcdOf } from '@electro/shared/circuits.ts';
import { WALL_MATERIALS } from '@electro/shared/constants.ts';
import { explainedValues } from '@electro/shared/explained.ts';
import { ptPos, roomName, segmentRuns, wallLen } from '@electro/shared/geometry.ts';
import { hostKind } from '@electro/shared/holes.ts';
import { obstacleName } from '@electro/shared/obstacles.ts';
import { unresolvedWordsOf } from '@electro/shared/unresolved.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { z } from 'zod';
import {
  byId, circuitRef, describeCable, describeHole, describeRoom, deviceDetails, faceSpan, groupMakeup, groupRef,
  metres as m, nicheEdges, onWall, ref, refs, round, some,
} from '../describe.ts';
import { explanationAnswer } from '../explain.ts';
import { findObject, objectsOf, type ObjectRef } from '../objects.ts';
import { fromInput, page } from '../page.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { cableRooms, roomContents } from '../scope.ts';
import { defineTool } from '../tool.ts';

export const getObjects = defineTool({
  name: 'get_objects',
  title: 'Подробности за обекти',
  description: 'Подробностите на посочени обекти от всеки вид: Стая, устройство, Табло, Апарат, Верига, Кабел (с Трасето и Участъците), Осветителна група, Уред, стена, врата, Греда, Колона, Отвор, Окачен таван, Предстенна обшивка, Забранена зона. '
    + 'С explain дава и Обяснението на изчислените стойности (I_B, I_Z, минимално сечение, дължина, Вид на Верига, управление, запълване на Отвор): формулата, числата и източниците им, както ги показва приложението. '
    + 'Ползвай го за въпроси „защо“: например защо Кабел е с дадено сечение. Координатите x и y са в метри в плана, височините са от готовия под.',
  input: z.object({
    project: projectRef,
    show: showInput,
    objects: z.array(z.string().trim().min(1)).min(1).max(200).describe('Обектите: id или единствено име на всеки. Врата и прозорец имат само id.'),
    explain: z.boolean().default(false).describe('Да има ли Обяснение на изчислените стойности'),
    from: fromInput,
  }),
  readOnly: true,
  run({ project, show, objects, explain, from }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data, all = objectsOf(P);
    const found = [...new Set(objects.map((ref) => findObject(all, ref)))];
    const report = explain ? checkReport(P) : null;
    const { rows, note } = page(found.map((o) => ({
      обект: o.kind, ...details(P, o),
      ...(report ? { Обяснения: explainedValues(P, report, o.id).map(explanationAnswer) } : {}),
    })), from);
    return { ...answerHeader(opened), обекти: rows, ...note };
  },
});

/** What there is to say of the object, by its kind. The ids are unique over the whole document, so one lookup finds it. */
function details(P: Project, { id, name }: ObjectRef): object {
  const base = { id, име: name };
  const room = byId(P.layout.rooms, id); if (room) return roomDetails(P, room);
  const device = byId(P.devices, id); if (device) return deviceDetails(P, device);
  const breaker = byId(P.breakers, id); if (breaker) return { ...base, ...breakerDetails(P, breaker) };
  const circuit = byId(P.circuits, id); if (circuit) return { ...base, ...circuitDetails(P, circuit) };
  const cable = byId(P.cables, id); if (cable) return cableDetails(P, cable);
  const group = byId(P.groups, id); if (group) return { ...base, ...groupMakeup(P, group) };
  const a = byId(P.appliances, id);
  if (a) {
    const ep = applianceEndpoint(P, id), d = ep && byId(P.devices, ep.deviceId);
    return { ...base, вид: applianceTemplate(a.template).label, мощност: powerText(a), 'свързан с': d ? { ...ref(d), ...(ep.module === undefined ? {} : { Модул: ep.module + 1 }) } : null, ...unresolved(P, 'appliance', id) };
  }
  const wall = byId(P.layout.walls, id) ?? byId(P.goneWalls, id); if (wall) return { ...base, ...wallDetails(P, wall) };
  const door = byId(P.layout.doors, id);
  if (door) return { id, ...onWall(P, door.wallId, door.t), 'ширина, m': m(door.w), 'височина на отвора, m': m(door.h), 'долен край, m': m(door.z) };
  const beam = byId(P.beams, id);
  if (beam) return { ...base, от: [m(beam.x1), m(beam.y1)], до: [m(beam.x2), m(beam.y2)], 'ширина, m': m(beam.w), 'под тавана, m': m(beam.depth), 'изместване от оста, m': m(beam.off), Отвори: refs(P.holes.filter((h) => h.hostId === id)) };
  const column = byId(P.columns, id);
  if (column) return { ...base, център: [m(column.x), m(column.y)], 'ширина, m': m(column.w), 'дълбочина, m': m(column.d), 'завъртане, °': round(column.a * 180 / Math.PI, 1), Отвори: refs(P.holes.filter((h) => h.hostId === id)) };
  const hole = byId(P.holes, id); if (hole) return { ...base, ...describeHole(P, hole) };
  const ceiling = byId(P.ceilings, id);
  if (ceiling) return { ...base, 'височина, m': m(ceiling.h), 'кухина до плочата, m': m(P.layout.H - ceiling.h), 'площ, m²': round(ceilingArea(ceiling), 2), топлоизолация: ceiling.insulation, ъгли: corners(ceiling.pts), ...nicheEdges(P, ceiling) };
  const l = byId(P.linings, id);
  if (l) return { ...base, ...span(P, l.wallId, l.side, l.t1, l.t2), 'кухина, m': m(l.depth), топлоизолация: l.insulation };
  return { ...base, ...zoneDetails(P, byId(P.zones, id)!) };
}

const corners = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y]) => [m(x), m(y)]);
/** A part of a face of a wall, from `t1` to `t2` along it. */
function span(P: Project, wallId: string, side: WallSide, t1: number, t2: number) {
  const { wall, room, from, to } = faceSpan(P, wallId, side, t1, t2);
  return { стена: wall && ref(wall), 'към Стая': room, 'от, m по стената': from, 'до, m по стената': to };
}
const unresolved = (P: Project, owner: 'breaker' | 'cable' | 'appliance', id: string) => some('Нерешени стойности', unresolvedWordsOf(P, owner, id));

function roomDetails(P: Project, r: Room) {
  const has = roomContents(P, r);
  return {
    ...describeRoom(P, r), ...(r.kind === 'bathroom' ? { 'допълнително изравняване на потенциалите': r.bonding } : {}), ъгли: corners(r.pts),
    устройства: refs(has.devices), 'Кабели, които минават': refs(has.cables), Вериги: has.circuits.map((c) => circuitRef(P, c)),
    'Осветителни групи': has.groups.map(groupRef), мебели: has.furniture.map((f) => f.name),
  };
}

function breakerDetails(P: Project, b: Breaker) {
  const has = (f: 'In' | 'curve' | 'idn') => BREAKER_FIELDS[b.kind].includes(f), u = b.unresolved;
  const panel = byId(P.devices, b.panelId), parent = byId(P.breakers, b.parentId), circuit = P.circuits.find((c) => c.breakerId === b.id);
  return {
    вид: BREAKER_KINDS_BG[b.kind], Табло: panel && ref(panel), под: parent ? ref(parent) : null,
    ...(has('In') ? { I_n: unresolvedOr(u?.In, b.In, (v) => `${v} A`) } : {}),
    ...(has('curve') ? { характеристика: unresolvedOr(u?.curve, b.curve, String) } : {}),
    ...(has('idn') ? { I_Δn: unresolvedOr(u?.idn, b.idn, (v) => `${v} mA`), 'тип на ДТЗ': b.rcdType, закъснение: b.rcdDelay === 'S' ? 'S (селективна)' : 'обикновена' } : {}),
    полюси: b.poles, 'ширина, DIN модули': b.width,
    ...(circuit ? { Верига: circuitRef(P, circuit) } : {}), 'под него': refs(P.breakers.filter((x) => x.parentId === b.id)), ...unresolved(P, 'breaker', b.id),
  };
}

function circuitDetails(P: Project, c: Circuit) {
  const b = byId(P.breakers, c.breakerId), panel = byId(P.devices, b?.panelId), rcd = rcdOf(P, c), kc = circuitKc(P, c);
  return {
    'в приложението': circuitLabel(P, c), Табло: panel && ref(panel), Апарат: b && ref(b), 'Апаратът е': b && breakerLabel(b),
    ДТЗ: rcd ? rcdLabel(P, rcd, circuitPanelId(P, c)) : 'няма', Kс: `${num(kc.value, 1)} (${c.kc === null ? 'по Вида' : 'зададен'})`,
    устройства: refs(circuitDevices(P, c)), Кабели: refs(P.cables.filter((x) => x.circuitId === c.id)),
    ...some('захранва подтабла', refs(fedPanels(P, c)).length ? refs(fedPanels(P, c)) : null),
  };
}

function cableDetails(P: Project, c: Cable) {
  const circuit = byId(P.circuits, c.circuitId), runs = segmentRuns(P, c);
  return {
    ...describeCable(P, c), Верига: circuit ? circuitRef(P, circuit) : null,
    'външен диаметър, mm': c.outerDia ?? outerDia(c.cores, c.section), 'минава през Стаи': cableRooms(P, c).map((r) => ({ id: r.id, име: roomName(P, r) })),
    Трасе: c.points.map((p) => {
      const q = ptPos(P, p), at = { x: m(q.x), y: m(q.y), 'височина, m': m(q.z) };
      if (p.kind === 'device') { const d = byId(P.devices, p.deviceId); return { устройство: d ? ref(d) : null, ...at }; }
      if (p.kind === 'wall') return { ...onWall(P, p.wallId, p.t, p.side ?? 1), ...at };
      if (p.kind === 'hole') { const h = byId(P.holes, p.holeId); return { Отвор: h ? ref(h) : null, ...at }; }
      return { място: p.kind === 'floor' ? 'под' : 'таван', ...at };
    }),
    Участъци: effectiveSegments(P, c).map((s, i) => ({
      между: `${i + 1}–${i + 2}`, положен: LAYING_PLACES[s.place], 'в тръба': s.conduit, ...some('гофре, mm', s.conduit ? s.conduitDia : null), 'дължина, m': m(runs[i] ?? 0),
      ...(s.drill && Object.keys(s.drill).length ? { Пробиви: Object.entries(s.drill).map(([id, dia]) => ({ през: drilled(P, id), 'диаметър, mm': dia })) } : {}),
    })),
    ...unresolved(P, 'cable', c.id),
  };
}
/** The Греда, Колона or wall of a Пробив, by its id. */
function drilled(P: Project, id: string): string {
  const kind = hostKind(P, id);
  return kind ? obstacleName(P, { kind, id }) : 'изтрито препятствие';
}

const wallDetails = (P: Project, w: Wall) => ({
  от: [m(w.x1), m(w.y1)], до: [m(w.x2), m(w.y2)], 'дължина, m': m(wallLen(w)), 'дебелина, m': m(w.th), материал: WALL_MATERIALS[w.material],
  ...(P.goneWalls.includes(w) ? { изчезнала: 'при Повторен внос; обектите на нея са Откачени' } : {}),
  'врати и прозорци': P.layout.doors.filter((o) => o.wallId === w.id).map((o) => ({ id: o.id, вид: o.kind === 'door' ? 'врата' : 'прозорец', 'център по стената, m': m(o.t * wallLen(w)), 'ширина, m': m(o.w) })),
  устройства: refs(P.devices.filter((d) => d.wallId === w.id)), Отвори: refs(P.holes.filter((h) => h.hostId === w.id)),
});

function zoneDetails(P: Project, zone: ForbiddenZone) {
  const at = zone.on === 'wall'
    ? { ...span(P, zone.wallId, zone.side, zone.t1, zone.t2), 'от височина, m': m(zone.z1), 'до височина, m': m(zone.z2) }
    : { място: zone.on === 'floor' ? 'под' : 'таван', от: [m(zone.x1), m(zone.y1)], до: [m(zone.x2), m(zone.y2)] };
  return { ...at, причина: zone.reason };
}
