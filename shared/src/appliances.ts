// Уреди (spec #27, §7 т. 5; ADR 0003): the templates and their defaults, and the connection of a
// Уред with its Крайна точка. A Уред has no place of its own: a Извод за кабел or a гнездо names it,
// so a deleted Крайна точка leaves it unconnected. Pure functions of the Project.
import { APPLIANCE_CONNECTION, type Appliance, type ApplianceTemplate, type Connection, type Device, type Outlet, type Project } from './index.ts';
import { TYPES } from './constants.ts';
import { devById, deviceRoom, type Place } from './geometry.ts';
import { ipWater } from './bathZones.ts';
import { retireId } from './ids.ts';

export type { Connection };

export interface ApplianceTemplateDef {
  id: ApplianceTemplate;
  label: string;
  /** W; 0 for one whose power is entered by hand */
  power: number;
  /** what to do about the Уред, when its template is not enough: shown with Л19 */
  note?: string;
  connection: Connection;
  /** the height of the Крайна точка, to its centre from the finished floor, m */
  z: number;
  /** the IP of the Крайна точка */
  ip: string;
}

/** The templates of §7 т. 5: their power, how they are fed, and the height and IP of their Крайна точка. */
export const APPLIANCE_TEMPLATES: readonly ApplianceTemplateDef[] = ([
  { id: 'hob', label: 'Котлон', power: 7000, z: 0.2, ip: 'IP20' },
  { id: 'oven', label: 'Фурна', power: 3500, z: 0.2, ip: 'IP20' },
  { id: 'boiler', label: 'Бойлер', power: 3000, z: 1.8, ip: 'IP44' },
  { id: 'ac', label: 'Климатик', power: 1500, z: 2.2, ip: 'IP20' },
  { id: 'washer', label: 'Пералня', power: 2200, z: 1.1, ip: 'IP44' },
  { id: 'dishwasher', label: 'Съдомиялна', power: 2000, z: 0.3, ip: 'IP20' },
  // through a терморегулатор: the Извод is where the терморегулатор goes. Its power is entered by hand.
  { id: 'floorHeating', label: 'Подово отопление', power: 0, z: 1.1, ip: 'IP20', note: 'въведи мощността; зоните идват с #114' },
  // about 4–5 m of strip at 10–12 W/m
  { id: 'led', label: 'ЛЕД осветление', power: 50, z: 2, ip: 'IP20' },
  { id: 'fan', label: 'Вентилатор', power: 20, z: 2.2, ip: 'IP44' },
] as const).map((t) => ({ ...t, connection: APPLIANCE_CONNECTION[t.id] }));

export const applianceTemplate = (id: ApplianceTemplate): ApplianceTemplateDef => APPLIANCE_TEMPLATES.find((t) => t.id === id)!;
export const templatesOf = (c: Connection): ApplianceTemplateDef[] => APPLIANCE_TEMPLATES.filter((t) => t.connection === c);
export const applianceById = (P: Project, id: string | null | undefined): Appliance | undefined => P.appliances.find((a) => a.id === id);

/**
 * A new Уред from a template (§7 т. 5), with its name and power. One whose power is entered by hand (подово
 * отопление) comes with it as a Нерешена стойност without possibilities and the note of the template (§11), so
 * the Проверки that read it say „не може да се провери“ until it is entered.
 */
export function makeAppliance(tpl: ApplianceTemplate, id: string): Appliance {
  const t = applianceTemplate(tpl);
  const a: Appliance = { id, name: t.label, template: tpl, power: t.power };
  if (!t.power) a.unresolved = { power: { options: [], note: t.note ?? '' } };
  return a;
}

/** The IP with the more protection from water: the second digit (IP44 over IP20). */
const stronger = (a: string, b: string): string => (ipWater(b) > ipWater(a) ? b : a);
/** The IP of a device in a баня at least (§7 т. 2): IP44. */
const BATH_IP = 'IP44';
/** Without a Уред, a Извод за кабел is at 110 cm and IP20. */
const BARE_OUTLET = { z: TYPES.outlet.z ?? 1.1, ip: 'IP20' };

/**
 * The height and IP a Извод за кабел at `at` gets with a Уред of `tpl`, or with none (§7 т. 5): those of
 * the template, and in a баня at least IP44, as a lamp or a Рамка there.
 */
export function outletDefaults(P: Project, at: Place, tpl: ApplianceTemplate | null): { z: number; ip: string } {
  const t = tpl ? applianceTemplate(tpl) : BARE_OUTLET;
  return { z: t.z, ip: deviceRoom(P, at)?.kind === 'bathroom' ? stronger(t.ip, BATH_IP) : t.ip };
}

/**
 * A Извод за кабел that gets a Уред of `tpl` in place of one of `was` takes the height and IP of the new
 * template, each only while it still has the default of the old one: a height or IP set by hand stays.
 */
function followTemplate(P: Project, d: Outlet, was: ApplianceTemplate | null, tpl: ApplianceTemplate): void {
  const before = outletDefaults(P, d, was), after = outletDefaults(P, d, tpl);
  if (d.wallId !== null && d.z !== null && Math.abs(d.z - before.z) < 1e-6) d.z = after.z;
  if (d.ip === before.ip) d.ip = after.ip;
}

/** A Крайна точка of Електро: a Извод за кабел, or the гнездо `module` of a Рамка. */
export interface Endpoint { deviceId: string; module?: number }
/** How the Уреди that go on a Крайна точка are fed. */
export const connectionOf = (ep: Endpoint): Connection => (ep.module === undefined ? 'direct' : 'socket');

/** Where the reference to the Уред of an Endpoint is kept: the Извод, or the гнездо; null for what is neither. */
function holder(P: Project, ep: Endpoint): { appliance?: string } | null {
  const d = devById(P, ep.deviceId);
  if (d?.type === 'outlet' && ep.module === undefined) return d;
  if (d?.type === 'frame' && ep.module !== undefined) { const m = d.modules[ep.module]; if (m?.kind === 'socket') return m; }
  return null;
}

/** The Крайни точки of a device: a Извод is one, and every гнездо of a Рамка. */
export function deviceEndpoints(d: Device): Endpoint[] {
  if (d.type === 'outlet') return [{ deviceId: d.id }];
  if (d.type === 'frame') return d.modules.flatMap((m, i) => (m.kind === 'socket' ? [{ deviceId: d.id, module: i }] : []));
  return [];
}

/** The Уред connected with a Крайна точка, if any. */
export function endpointAppliance(P: Project, ep: Endpoint): Appliance | undefined {
  return applianceById(P, holder(P, ep)?.appliance);
}

/**
 * Lights the Стая: a lamp, or a Извод за кабел with ЛЕД осветление. The Вид на Верига, Л5 and Л14 take the two
 * as one.
 */
export const isLamp = (P: Project, d: Device): d is Extract<Device, { type: 'light' | 'outlet' }> =>
  d.type === 'light' || (d.type === 'outlet' && endpointAppliance(P, { deviceId: d.id })?.template === 'led');

/** The Крайна точка a Уред is connected with; null for none. */
export function applianceEndpoint(P: Project, id: string): Endpoint | null {
  for (const d of P.devices) for (const ep of deviceEndpoints(d)) if (holder(P, ep)?.appliance === id) return ep;
  return null;
}

/** A Крайна точка in words: „Извод за кабел И1“, „гнездо 2 на Рамка К1“. */
export function endpointLabel(P: Project, ep: Endpoint): string {
  const d = devById(P, ep.deviceId);
  if (!d) return '?';
  return ep.module === undefined ? `${TYPES[d.type].label} ${d.name}` : `гнездо ${ep.module + 1} на Рамка ${d.name}`;
}

/**
 * Connects the Уред `id` with the Крайна точка `ep`, or none with null. The Уред leaves the
 * Крайна точка it was at, and the one there before is left unconnected. A Извод за кабел follows
 * the template of its new Уред (`followTemplate`), whether the Уред is new or was unconnected.
 */
export function connectAppliance(P: Project, ep: Endpoint, id: string | null): void {
  const h = holder(P, ep); if (!h) return;
  if (id === null) { delete h.appliance; return; }
  const a = applianceById(P, id); if (!a) return;
  const was = applianceEndpoint(P, id); if (was) delete holder(P, was)!.appliance;
  const d = devById(P, ep.deviceId);
  if (d?.type === 'outlet') followTemplate(P, d, applianceById(P, h.appliance)?.template ?? null, a.template);
  h.appliance = id;
}

/** The Уреди connected with nothing, of a connection: what a Крайна точка can take. */
export function unconnectedAppliances(P: Project, c: Connection): Appliance[] {
  return P.appliances.filter((a) => applianceTemplate(a.template).connection === c && !applianceEndpoint(P, a.id));
}

/** Deletes a Уред, and with it its connection. */
export function removeAppliance(P: Project, id: string): void {
  const ep = applianceEndpoint(P, id); if (ep) delete holder(P, ep)!.appliance;
  P.appliances = P.appliances.filter((a) => a.id !== id);
  retireId(P, 'applianceId', 'u', id);
}
