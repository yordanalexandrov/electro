// Placing, changing, moving and deleting devices (spec #27, §7), and a new Уред on a Крайна точка and its values: one set of rules for what
// is done by hand and what Claude does (spec #140). They change the Project they are given.
import { NICHE_DRIVER, NICHE_GAP, type Appliance, type ApplianceTemplate, type Ceiling, type Device, type DeviceType, type Frame, type LampKind, type NicheStrip, type PointLamp, type PointLampKind, type ProfileStrip, type Project, type Strip, type Unresolved } from './index.ts';
import { applianceTemplate, connectAppliance, makeAppliance, outletDefaults, type Endpoint } from './appliances.ts';
import { lampIp } from './bathZones.ts';
import { removePanel } from './boards.ts';
import { removeCable } from './cables.ts';
import { LAMP_KINDS, TOP_BAND, TYPES } from './constants.ts';
import type { Placement } from './drawing.ts';
import { frameFromTemplate, frameTemplate, type FrameTemplateId } from './frames.ts';
import { ceilH, deviceRoom, isNiche, isStrip, lineRooms } from './geometry.ts';
import { freshId, nextName, retireId } from './ids.ts';
import { pruneGroups } from './lighting.ts';
import { clampGap, nicheLine, nicheOn } from './niche.ts';
import { dropPoints } from './segments.ts';
import { moveStripTo, tidyLine } from './strips.ts';
import { dropHoles } from './structure.ts';
import { resolveValue, setUnresolved } from './unresolved.ts';
import { clamp } from './util.ts';
import type { Selection } from './validate.ts';

/** What a new device is made from: its kind, the вид of a Лампа, and the template of a Рамка or of the Уред of a Извод за кабел (null for none). */
export type NewDevice = { type: 'panel' | 'box' } | { type: 'light'; kind: PointLampKind } | { type: 'frame'; template: FrameTemplateId } | { type: 'outlet'; template: ApplianceTemplate | null };

/**
 * The height of a new device on a wall by default (§7 т. 2): a Рамка and a Извод за кабел from the template, a
 * кутия in the пояс under the ceiling.
 */
export function defaultHeight(P: Project, what: NewDevice): number {
  const z = what.type === 'frame' ? frameTemplate(what.template).z
    : what.type === 'outlet' && what.template ? applianceTemplate(what.template).z : TYPES[what.type].z ?? ceilH(P) - TOP_BAND;
  return clamp(z, 0, ceilH(P));
}

/** Whether a device of the kind may be on a wall, or on the ceiling. */
export const canPlace = (type: DeviceType, on: 'wall' | 'ceiling'): boolean => TYPES[type].place === 'any' || TYPES[type].place === on;

/** The power a new Лампа of a вид gets, W, and W/m of a ЛЕД лента: a setting of the Project. */
export const lampPower = (P: Project, kind: LampKind): number => P.settings[LAMP_KINDS[kind].power];

function newAppliance(P: Project, tpl: ApplianceTemplate): Appliance {
  const a = makeAppliance(tpl, freshId(P, 'applianceId', 'u'));
  P.appliances.push(a);
  return a;
}

/**
 * Adds a device at `at`, with the defaults of §7 т. 2: a Рамка from its template, a lamp of the power
 * of its вид (`lampPower`), IP44 in a баня. A Извод за кабел, and the гнездо of a template for a Уред, come with their Уред
 * from the template (§7 т. 5).
 */
export function placeDevice(P: Project, what: NewDevice, at: Placement): Device {
  const placed = { id: freshId(P, 'deviceId', 'd'), wallId: at.wallId, t: at.t, side: at.side || 1, x: at.x, y: at.y, z: at.z };
  const room = deviceRoom(P, at)?.kind ?? null;
  let d: Device;
  if (what.type === 'frame') {
    const tpl = frameTemplate(what.template);
    const f: Frame = { ...placed, type: 'frame', name: nextName(P, tpl.seq, tpl.short), ...frameFromTemplate(tpl.id, room) };
    const m = f.modules[0];
    if (tpl.appliance && m?.kind === 'socket') m.appliance = newAppliance(P, tpl.appliance).id;
    d = f;
  } else {
    const name = nextName(P, what.type, TYPES[what.type].short);
    if (what.type === 'light') d = { ...placed, type: 'light', name, kind: what.kind, power: lampPower(P, what.kind), ip: lampIp(room), group: null };
    else if (what.type === 'outlet') {
      const { ip } = outletDefaults(P, at, what.template);
      d = { ...placed, type: 'outlet', name, ip, ...(what.template ? { appliance: newAppliance(P, what.template).id } : {}), group: null };
    } else d = what.type === 'panel' ? { ...placed, type: 'panel', name } : { ...placed, type: 'box', name };
  }
  P.devices.push(d);
  return d;
}

/** What a new ЛЕД лента along `line` has, whatever hides it: the W/m of the Project (`lampPower`), and IP44 when any part of it is in a баня. */
function newStrip(P: Project, kind: Strip['kind'], line: readonly (readonly [number, number])[]) {
  const bath = lineRooms(P, line).some((r) => r.kind === 'bathroom');
  return {
    id: freshId(P, 'deviceId', 'd'), type: 'light', name: nextName(P, 'strip', 'ЛЕД'), wallId: null, z: null,
    wattsPerMetre: lampPower(P, kind), ip: lampIp(bath ? 'bathroom' : null), group: null,
  } as const;
}
/**
 * Adds a ЛЕД лента along `line`, захранена from its first point. Null when no line is left of its points.
 */
export function placeStrip(P: Project, line: readonly (readonly [number, number])[]): ProfileStrip | null {
  const pts = tidyLine(line);
  if (pts.length < 2) return null;
  const s: ProfileStrip = { ...newStrip(P, 'profile', pts), kind: 'profile', line: pts, fed: 'start', driverPlace: '' };
  P.devices.push(s);
  return s;
}

/**
 * Adds a ЛЕД лента in a Ниша along the край `edge` of an Окачен таван, from `from` to `to` m of it, захранена from `from`, which may be
 * the farther end; W/m and IP as in a Профил. Ask `nicheProblem` first.
 */
export function placeNiche(P: Project, c: Ceiling, edge: number, from: number, to: number): NicheStrip {
  const spot = { ...nicheOn(c, edge, Math.min(from, to), Math.max(from, to)), gap: NICHE_GAP };
  const s: NicheStrip = { ...newStrip(P, 'niche', nicheLine(P, spot)), kind: 'niche', ...spot, fed: from <= to ? 'start' : 'end', driverPlace: NICHE_DRIVER };
  P.devices.push(s);
  return s;
}

/**
 * A new Уред from a template, connected with the Крайна точка `ep` (§7 т. 5); the one there before is left
 * unconnected. A Извод за кабел follows the template as `connectAppliance` says; a Рамка keeps its height
 * and IP, as its other Модули may need them.
 */
export function addAppliance(P: Project, ep: Endpoint, tpl: ApplianceTemplate): Appliance {
  const a = newAppliance(P, tpl);
  connectAppliance(P, ep, a.id);
  return a;
}

export interface ApplianceChange {
  /** empty for the one of its template */
  name?: string;
  /** W; it is then no longer a Нерешена стойност */
  power?: number;
  /** leaves the power a Нерешена стойност */
  unresolved?: Unresolved;
}
/** Changes the Уред; what is not named stays. */
export function changeAppliance(P: Project, a: Appliance, x: ApplianceChange): void {
  const power = { owner: 'appliance', id: a.id, field: 'power' } as const;
  if (x.name !== undefined) a.name = x.name.trim() || applianceTemplate(a.template).label;
  if (x.power !== undefined) resolveValue(P, power, x.power);
  if (x.unresolved) setUnresolved(P, power, x.unresolved);
}

export interface DeviceChange {
  name?: string;
  /** of one on a wall: the height, m, the place along the wall and the face */
  z?: number; t?: number; side?: number;
  /** of a Рамка, a лампа and a Извод за кабел */
  ip?: string;
  /** of a лампа, W; not of a ЛЕД лента, whose power comes from its length */
  power?: number;
  /** of a ЛЕД лента, W/m */
  wattsPerMetre?: number;
  /** of a ЛЕД лента: which край is the захранен one */
  fed?: Strip['fed'];
  /** of a ЛЕД лента: „Място на драйвера“, in words */
  driverPlace?: string;
  /** of a ЛЕД лента in a Ниша: its процеп, m */
  gap?: number;
  /** of a кутия: with a ревизионен отвор */
  access?: boolean;
  /** of a Рамка */
  orient?: Frame['orient'];
}
/** Changes the properties of a device. What is not named stays, and so does what a device of its kind does not have. */
export function changeDevice(d: Device, x: DeviceChange): void {
  if (x.name !== undefined) d.name = x.name;
  if (d.wallId && x.z !== undefined) d.z = x.z;
  if (d.wallId && x.t !== undefined) d.t = x.t;
  if (d.wallId && x.side !== undefined) d.side = x.side;
  if (x.ip !== undefined && (d.type === 'frame' || d.type === 'light' || d.type === 'outlet')) d.ip = x.ip;
  if (x.power !== undefined && d.type === 'light' && !isStrip(d)) d.power = x.power;
  if (x.wattsPerMetre !== undefined && isStrip(d)) d.wattsPerMetre = x.wattsPerMetre;
  if (x.fed !== undefined && isStrip(d)) d.fed = x.fed;
  if (x.driverPlace !== undefined && isStrip(d)) d.driverPlace = x.driverPlace.trim();
  if (x.gap !== undefined && isNiche(d)) d.gap = clampGap(x.gap);
  if (x.access !== undefined && d.type === 'box') d.access = x.access;
  if (x.orient !== undefined && d.type === 'frame') d.orient = x.orient;
}

/**
 * Makes a Пендел a Луна or the other way round; its group and its Кабели stay. A ЛЕД лента is a line, so it never becomes one of them. Its power becomes that of a new one of the вид only when
 * it was that of a new one before: another was entered by hand.
 */
export function setLampKind(P: Project, d: PointLamp, kind: PointLampKind): void {
  if (d.kind === kind) return;
  if (d.power === lampPower(P, d.kind)) d.power = lampPower(P, kind);
  d.kind = kind;
}

/**
 * Moves a device to `to`; everything else of it stays, its IP too. A Кабел follows it only with the point that
 * is the device: the other points of the Трасе stay where they are. In a drag by hand `followDevice` moves them too. A ЛЕД лента moves as a whole, its захранен край to `to`;
 * one in a Ниша stays, as its place is that of its таван.
 */
export function moveDevice(P: Project, d: Device, to: Placement): void {
  if (isNiche(d)) return;
  if (isStrip(d)) { if (to.x !== undefined && to.y !== undefined) moveStripTo(P, d, { x: to.x, y: to.y }); return; }
  d.wallId = to.wallId; d.z = to.z;
  if (to.wallId) { d.t = to.t; d.side = to.side; }
  if (to.x !== undefined) { d.x = to.x; d.y = to.y; }
}

/**
 * Deletes devices. The Апарати and Вериги of a Табло go with it, and its Кабели stay without a Верига. A Кабел
 * loses its point at a deleted device, and goes when fewer than two are left. The Уред of a deleted Крайна точка
 * is left unconnected, and an Осветителна група that lost its last lamp and Клавиш goes.
 */
export function removeDevices(P: Project, ids: ReadonlySet<string>): void {
  for (const d of P.devices) if (ids.has(d.id) && d.type === 'panel') removePanel(P, d.id);
  P.devices = P.devices.filter((d) => !ids.has(d.id));
  for (const id of ids) retireId(P, 'deviceId', 'd', id);
  for (const c of P.cables) dropPoints(c, (p) => !(p.kind === 'device' && ids.has(p.deviceId)));
  for (const c of P.cables) if (c.points.length < 2) removeCable(P, c.id);
  pruneGroups(P);
}

/** The ЛЕД ленти in the Ниши of an Окачен таван. */
export const nicheStrips = (S: Project, ceilingId: string): NicheStrip[] => S.devices.filter(isNiche).filter((d) => d.ceilingId === ceilingId);
/**
 * Deletes an object of the Конструкция; a Греда or a Колона takes its Отвори with it, and an Окачен таван the ЛЕД ленти in its Ниши,
 * as any device is deleted. The Луни under it stay.
 */
export function removeStructure(S: Project, sel: Selection): void {
  if (sel.kind === 'beam') { S.beams = S.beams.filter((b) => b.id !== sel.id); dropHoles(S, sel.id); }
  else if (sel.kind === 'column') { S.columns = S.columns.filter((c) => c.id !== sel.id); dropHoles(S, sel.id); }
  else if (sel.kind === 'hole') S.holes = S.holes.filter((o) => o.id !== sel.id);
  else if (sel.kind === 'ceiling') {
    removeDevices(S, new Set(nicheStrips(S, sel.id).map((d) => d.id)));
    S.ceilings = S.ceilings.filter((o) => o.id !== sel.id);
  }
  else if (sel.kind === 'lining') S.linings = S.linings.filter((o) => o.id !== sel.id);
  else if (sel.kind === 'zone') S.zones = S.zones.filter((o) => o.id !== sel.id);
}
