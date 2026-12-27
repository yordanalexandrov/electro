// Everything about the objects asked for, of any kind, and on request the Обяснение of each computed value.
import {
  BREAKER_FIELDS, BREAKER_KINDS_BG, LAYING_PLACES, mm2, num, outerDia, unresolvedOr,
  type Breaker, type Cable, type Circuit, type Device, type ForbiddenZone, type Hole, type LightingGroup, type Project, type Room, type Wall, type WallSide,
} from '@electro/shared';
import { applianceEndpoint, applianceTemplate } from '@electro/shared/appliances.ts';
import { deviceZone } from '@electro/shared/bathZones.ts';
import { ceilingArea } from '@electro/shared/cavity.ts';
import { effectiveSegments } from '@electro/shared/cavityChecks.ts';
import { breakerLabel, circuitDevices, circuitKc, circuitLabel, circuitPanelId, deviceCircuits, fedPanels, powerText, rcdLabel, rcdOf } from '@electro/shared/circuits.ts';
import { WALL_MATERIALS } from '@electro/shared/constants.ts';
import { explainedValues } from '@electro/shared/explained.ts';
import { moduleLabel } from '@electro/shared/frames.ts';
import { deviceCables, deviceRoom, devPos, ptPos, roomName, segmentRuns, wallById, wallLen } from '@electro/shared/geometry.ts';
import { groupKeys, groupLabel, groupMembers } from '@electro/shared/lighting.ts';
import { holeCables, obstacleName } from '@electro/shared/obstacles.ts';
import { unresolvedWordsOf } from '@electro/shared/unresolved.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { z } from 'zod';
import { describeCable, describeDevice, describePanel, describeRoom, round } from '../describe.ts';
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

type Named = { id: string; name: string };
const ref = (o: Named) => ({ id: o.id, име: o.name });
const refs = (items: readonly Named[]) => items.map(ref);
const circuitRef = (P: Project, c: Circuit) => ({ id: c.id, име: c.name.trim() || circuitLabel(P, c) });
const byId = <T extends { id: string }>(items: readonly T[], id: string | null | undefined): T | undefined => items.find((x) => x.id === id);
const m = (v: number) => round(v, 3);
const mm = (v: number) => round(v * 1000, 1);
/** The key only when there is something under it. */
const some = <T>(key: string, v: T | undefined | null | '') => (v === undefined || v === null || v === '' ? {} : { [key]: v });

/** A place on a wall: which one, how far along it from its start and, with a face, which Стая that looks to. */
function onWall(P: Project, wallId: string, t: number, side?: number) {
  const w = wallById(P, wallId), r = side === undefined ? undefined : deviceRoom(P, { wallId, t, side });
  return { ...(w ? { стена: ref(w), 'по стената, m': m(t * wallLen(w)) } : {}), ...some('към Стая', r && roomName(P, r)) };
}

/** What there is to say of the object, by its kind. The ids are unique over the whole document, so one lookup finds it. */
function details(P: Project, { id, name }: ObjectRef): object {
  const base = { id, име: name };
  const room = byId(P.layout.rooms, id); if (room) return roomDetails(P, room);
  const device = byId(P.devices, id); if (device) return deviceDetails(P, device);
  const breaker = byId(P.breakers, id); if (breaker) return { ...base, ...breakerDetails(P, breaker) };
  const circuit = byId(P.circuits, id); if (circuit) return { ...base, ...circuitDetails(P, circuit) };
  const cable = byId(P.cables, id); if (cable) return cableDetails(P, cable);
  const group = byId(P.groups, id); if (group) return { ...base, ...groupDetails(P, group) };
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
  const hole = byId(P.holes, id); if (hole) return { ...base, ...holeDetails(P, hole) };
  const ceiling = byId(P.ceilings, id);
  if (ceiling) return { ...base, 'височина, m': m(ceiling.h), 'кухина до плочата, m': m(P.layout.H - ceiling.h), 'площ, m²': round(ceilingArea(ceiling), 2), топлоизолация: ceiling.insulation, ъгли: corners(ceiling.pts) };
  const l = byId(P.linings, id);
  if (l) return { ...base, ...span(P, l.wallId, l.side, l.t1, l.t2), 'кухина, m': m(l.depth), топлоизолация: l.insulation };
  return { ...base, ...zoneDetails(P, byId(P.zones, id)!) };
}

const corners = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y]) => [m(x), m(y)]);
/** A part of a face of a wall, from `t1` to `t2` along it. */
function span(P: Project, wallId: string, side: WallSide, t1: number, t2: number) {
  const w = wallById(P, wallId), L = w ? wallLen(w) : 0, r = deviceRoom(P, { wallId, side, t: (t1 + t2) / 2 });
  return { стена: w && ref(w), 'към Стая': r ? roomName(P, r) : null, 'от, m по стената': m(t1 * L), 'до, m по стената': m(t2 * L) };
}
const unresolved = (P: Project, owner: 'breaker' | 'cable' | 'appliance', id: string) => some('Нерешени стойности', unresolvedWordsOf(P, owner, id));

function roomDetails(P: Project, r: Room) {
  const has = roomContents(P, r);
  return {
    ...describeRoom(P, r), ...(r.kind === 'bathroom' ? { 'допълнително изравняване на потенциалите': r.bonding } : {}), ъгли: corners(r.pts),
    устройства: refs(has.devices), 'Кабели, които минават': refs(has.cables), Вериги: has.circuits.map((c) => circuitRef(P, c)),
    'Осветителни групи': has.groups.map((g) => ({ id: g.id, име: groupLabel(g) })), мебели: has.furniture.map((f) => f.name),
  };
}

function deviceDetails(P: Project, d: Device) {
  const p = devPos(P, d), zone = deviceZone(P, d);
  const groupRef = (id: string | null) => { const g = byId(P.groups, id); return g ? { id: g.id, име: groupLabel(g) } : null; };
  const applianceRef = (id: string | undefined) => { const a = byId(P.appliances, id); return a ? ref(a) : null; };
  return {
    ...(d.type === 'panel' ? describePanel(P, d) : describeDevice(P, d)),
    x: m(p.x), y: m(p.y), 'височина, m': m(p.z), ...(d.wallId ? onWall(P, d.wallId, d.t!) : {}),
    ...(zone === null ? {} : { 'Зона в баня': zone }),
    ...('ip' in d ? { IP: d.ip } : {}),
    ...(d.type === 'frame' ? {
      места: d.slots, монтаж: d.orient === 'h' ? 'хоризонтална' : 'вертикална',
      Модули: d.modules.map((x, i) => ({
        Модул: i + 1, вид: moduleLabel(x),
        ...(x.kind === 'socket' ? some('Уред', applianceRef(x.appliance)) : { Клавиши: x.keys.map((k, n) => ({ Клавиш: n + 1, 'Осветителна група': groupRef(k.group) })) }),
      })),
    } : {}),
    ...(d.type === 'box' ? { 'ревизионен отвор': d.access ?? false } : {}),
    ...(d.type === 'light' || d.type === 'outlet' ? { 'Осветителна група': groupRef(d.group) } : {}),
    ...(d.type === 'outlet' ? { Уред: applianceRef(d.appliance) } : {}),
    ...(d.type === 'panel' ? {
      Апарати: P.breakers.filter((b) => b.panelId === d.id).map((b) => ({ id: b.id, Апарат: breakerLabel(b) })),
      ...(d.feed ? {} : { Входно: true, 'захранващ кабел': { 'дължина, m': d.supplyLength ?? 'не е въведена', сечение: d.supplySection === undefined ? 'не е въведено' : mm2(d.supplySection) } }),
    } : {}),
    Кабели: refs(deviceCables(P, d)), Вериги: deviceCircuits(P, d).value.map((c) => circuitRef(P, c)),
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
  const kind = byId(P.beams, id) ? 'beam' : byId(P.columns, id) ? 'column' : wallById(P, id) ? 'wall' : null;
  return kind ? obstacleName(P, { kind, id }) : 'изтрито препятствие';
}

const groupDetails = (P: Project, g: LightingGroup) => ({
  членове: refs(groupMembers(P, g.id)), Клавиши: groupKeys(P, g.id).map((k) => ({ ...ref(k.frame), Клавиш: k.number })),
});

const wallDetails = (P: Project, w: Wall) => ({
  от: [m(w.x1), m(w.y1)], до: [m(w.x2), m(w.y2)], 'дължина, m': m(wallLen(w)), 'дебелина, m': m(w.th), материал: WALL_MATERIALS[w.material],
  ...(P.goneWalls.includes(w) ? { изчезнала: 'при Повторен внос; обектите на нея са Откачени' } : {}),
  'врати и прозорци': P.layout.doors.filter((o) => o.wallId === w.id).map((o) => ({ id: o.id, вид: o.kind === 'door' ? 'врата' : 'прозорец', 'център по стената, m': m(o.t * wallLen(w)), 'ширина, m': m(o.w) })),
  устройства: refs(P.devices.filter((d) => d.wallId === w.id)), Отвори: refs(P.holes.filter((h) => h.hostId === w.id)),
});

function holeDetails(P: Project, o: Hole) {
  const host = o.host === 'beam' ? byId(P.beams, o.hostId) : o.host === 'column' ? byId(P.columns, o.hostId) : wallById(P, o.hostId), p = ptPos(P, { kind: 'hole', holeId: o.id });
  return {
    в: host ? ref(host) : null, x: m(p.x), y: m(p.y), 'височина, m': m(o.z), 'диаметър, mm': mm(o.dia),
    състояние: o.status === 'permitted' ? 'разрешен' : 'съществуващ', ...some('причина', o.reason.trim()), Кабели: refs(holeCables(P, o)),
  };
}

function zoneDetails(P: Project, zone: ForbiddenZone) {
  const at = zone.on === 'wall'
    ? { ...span(P, zone.wallId, zone.side, zone.t1, zone.t2), 'от височина, m': m(zone.z1), 'до височина, m': m(zone.z2) }
    : { място: zone.on === 'floor' ? 'под' : 'таван', от: [m(zone.x1), m(zone.y1)], до: [m(zone.x2), m(zone.y2)] };
  return { ...at, причина: zone.reason };
}
