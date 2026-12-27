// Placing, moving and deleting devices (spec #27, §7), and a new Уред on a Крайна точка: one set of rules for what
// is done by hand and what Claude does (spec #140). They change the Project they are given.
import type { Appliance, ApplianceTemplate, Device, DeviceType, Frame, Project } from './index.ts';
import { applianceTemplate, connectAppliance, makeAppliance, outletDefaults, type Endpoint } from './appliances.ts';
import { lampIp } from './bathZones.ts';
import { freshId, removePanel, retireId } from './boards.ts';
import { removeCable } from './cables.ts';
import { TOP_BAND, TYPES } from './constants.ts';
import type { Placement } from './drawing.ts';
import { frameFromTemplate, frameTemplate, type FrameTemplateId } from './frames.ts';
import { ceilH, deviceRoom } from './geometry.ts';
import { pruneGroups } from './lighting.ts';
import { dropPoints } from './segments.ts';
import { clamp } from './util.ts';

/** What a new device is made from: its kind, and the template of a Рамка or of the Уред of a Извод за кабел (null for none). */
export type NewDevice = { type: 'panel' | 'box' | 'light' } | { type: 'frame'; template: FrameTemplateId } | { type: 'outlet'; template: ApplianceTemplate | null };

/** The next name counted in `seq[kind]`: „К3“. */
export function nextName(P: Project, kind: string, short: string): string { P.seq[kind] = (P.seq[kind] || 0) + 1; return short + P.seq[kind]; }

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

function newAppliance(P: Project, tpl: ApplianceTemplate): Appliance {
  const a = makeAppliance(tpl, freshId(P, 'applianceId', 'u'));
  P.appliances.push(a);
  return a;
}

/**
 * Adds a device at `at`, with the defaults of §7 т. 2: a Рамка from its template, a lamp of the Мощност на лампа
 * of the Project, IP44 in a баня. A Извод за кабел, and the гнездо of a template for a Уред, come with their Уред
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
    if (what.type === 'light') d = { ...placed, type: 'light', name, power: P.settings.lampPower, ip: lampIp(room), group: null };
    else if (what.type === 'outlet') {
      const { ip } = outletDefaults(P, at, what.template);
      d = { ...placed, type: 'outlet', name, ip, ...(what.template ? { appliance: newAppliance(P, what.template).id } : {}), group: null };
    } else d = { ...placed, type: what.type, name };
  }
  P.devices.push(d);
  return d;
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

/**
 * Moves a device to `to`; everything else of it stays, its IP too. A Кабел follows it only with the point that
 * is the device: the other points of the Трасе stay where they are.
 */
export function moveDevice(d: Device, to: Placement): void {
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
