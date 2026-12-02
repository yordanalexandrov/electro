// Проверки (spec #27, §10): the rules that find where a Project breaks a
// Проверка, the report the panel „Проверки“ shows, Приети отклонения, and the
// marks on the objects. Pure functions of the Project. The title, level,
// „защо“, поправка and source of each Проверка are in the catalog in shared/.
import { amps, checkById, mm2, num, OWN_CIRCUIT_W, type AcceptedDeviation, type CheckDef, type Device, type Project, type Room } from '@electro/shared';
import { TYPES } from './constants.ts';
import { routeFindings } from './belts.ts';
import { bathChecks, ipWater } from './bathZones.ts';
import { devById, deviceCables, roomById, roomName } from './geometry.ts';
import { circuitById, circuitKind, circuitLabel, circuitPanelId, consumers, deviceCircuits, isConsumer } from './circuits.ts';
import { minSection, protection } from './rating.ts';
import { applianceTemplate, deviceEndpoints, endpointAppliance, endpointLabel } from './appliances.ts';
import { placementFindings } from './placement.ts';
import { groupById, groupLabel, lightingFindings } from './lighting.ts';
import { cavityFindings } from './cavityChecks.ts';

/** What can be selected: an object of the plan, of the Конструкция, a row of the tree of a Табло (an Апарат or a Верига), or an Осветителна група. */
export type SelKind = 'wall' | 'device' | 'cable' | 'room' | 'breaker' | 'circuit' | 'group' | 'beam' | 'column' | 'hole' | 'ceiling' | 'lining' | 'zone';
export interface Selection { kind: SelKind; id: string }

/** One place where a Проверка fails: for an object, or for the whole Project (`sel` null). */
export interface Finding {
  /** the id of the Проверка in the catalog */
  check: string;
  sel: Selection | null;
  /** the object as the panel names it: „Каб1“, „Рамка К1“, „Стая Хол“ */
  name: string;
  /** the value against the norm, when the Проверка has one: „1,6 m > 1,5 m“ */
  detail?: string;
}

/** The most an осветителна Верига may have, A (Н3 чл. 1876, В3). */
const LIGHTING_MAX = 16;

/** A Стая as the panel names it: „Стая Хол“, or „Стая 2“ while it has no name. */
const roomLabel = (P: Project, r: Room) => (r.name.trim() ? `Стая ${r.name.trim()}` : roomName(P, r));

export function validate(P: Project): Finding[] {
  const out: Finding[] = [];
  const at = (check: string, kind: SelKind, id: string, name: string) => out.push({ check, sel: { kind, id }, name });
  if (!P.devices.some((d) => d.type === 'panel')) out.push({ check: 'Л13', sel: null, name: 'Проект' });
  const fed = fedCables(P);
  for (const c of P.cables) {
    const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    if (a.kind !== 'device' || b.kind !== 'device' || !fed.has(c.id)) at('Л1', 'cable', c.id, c.name);
    if (a.kind === 'device' && b.kind === 'device') {
      const da = devById(P, a.deviceId), db = devById(P, b.deviceId);
      if (da && db && !['panel', 'box'].includes(da.type) && !['panel', 'box'].includes(db.type)) at('Л14', 'cable', c.id, c.name);
    }
    for (const check of routeFindings(P, c)) at(check, 'cable', c.id, c.name);
    const min = minSection(P, c).value;
    if (c.section < min) out.push({ check: 'В1', sel: { kind: 'cable', id: c.id }, name: c.name, detail: `${mm2(c.section)} < ${mm2(min)}` });
  }
  for (const v of P.circuits) {
    const name = 'Верига ' + circuitLabel(P, v), sel = { kind: 'circuit' as const, id: v.id };
    const p = protection(P, v);
    if (!p.holds) out.push({ check: 'В2', sel, name, detail: p.detail });
    if (circuitKind(P, v).value === 'lighting' && p.In > LIGHTING_MAX) out.push({ check: 'В3', sel, name, detail: `${amps(p.In)} > ${amps(LIGHTING_MAX)}` });
  }
  const bath = bathChecks(P);
  for (const d of P.devices) {
    const n = deviceCables(P, d).length, name = `${TYPES[d.type].label} ${d.name}`;
    for (const check of bath.device(d)) at(check, 'device', d.id, name);
    if (n === 0 && d.type !== 'panel') at('Л15', 'device', d.id, name);
    if (d.type === 'box' && n === 1) at('Л16', 'device', d.id, name);
    if (d.type === 'panel' && n === 0 && P.cables.length) at('Л17', 'device', d.id, name);
    if (isConsumer(d) && deviceCircuits(P, d).value.length > 1) at('Л2', 'device', d.id, name);
    const v9 = sharedBigAppliances(P, d);
    if (v9) out.push({ check: 'В9', sel: { kind: 'device', id: d.id }, name, detail: v9 });
    for (const f of applianceFindings(P, d)) out.push({ ...f, sel: { kind: 'device', id: d.id }, name });
  }
  // a Стая without a Вид counts as „жилищна“ (§7 т. 6)
  for (const r of P.layout.rooms) {
    if (r.kind === null) at('Л7', 'room', r.id, roomLabel(P, r));
    for (const check of bath.room(r)) at(check, 'room', r.id, roomLabel(P, r));
  }
  // Осветителни групи (§7 т. 3): Л3, Л5 and Л6
  for (const f of lightingFindings(P)) {
    const d = f.kind === 'device' ? devById(P, f.id) : undefined, g = f.kind === 'group' ? groupById(P, f.id) : undefined;
    const name = d ? `${TYPES[d.type].label} ${d.name}` : g ? groupLabel(g) : f.id;
    out.push({ check: f.check, sel: { kind: f.kind, id: f.id }, name, ...(f.detail ? { detail: f.detail } : {}) });
  }
  out.push(...cavityFindings(P));
  for (const f of placementFindings(P)) {
    const d = f.kind === 'device' ? devById(P, f.id) : undefined, r = f.kind === 'room' ? roomById(P, f.id) : undefined;
    const name = d ? `${TYPES[d.type].label} ${d.name}` : r ? roomLabel(P, r) : f.id;
    out.push({ check: f.check, sel: { kind: f.kind, id: f.id }, name, detail: f.detail });
  }
  return out;
}

/**
 * The Уреди at the Крайни точки of `d` (§7 т. 5): a Извод without a Уред (Л18), a Уред whose power is
 * not entered (Л19), and a гнездо under the IP of the template of its Уред (Л20). One finding of each
 * for the device.
 */
function applianceFindings(P: Project, d: Device): { check: string; detail?: string }[] {
  const out: { check: string; detail?: string }[] = [];
  const eps = deviceEndpoints(d), own = eps.flatMap((ep) => { const a = endpointAppliance(P, ep); return a ? [a] : []; });
  if (d.type === 'outlet' && !own.length) out.push({ check: 'Л18' });
  const zero = own.filter((a) => a.power === 0);
  if (zero.length) out.push({ check: 'Л19', detail: zero.map((a) => `${a.name}: 0 W${applianceTemplate(a.template).note ? ' (' + applianceTemplate(a.template).note + ')' : ''}`).join(', ') });
  if (d.type === 'frame') {
    const wet = own.filter((a) => ipWater(applianceTemplate(a.template).ip) > ipWater(d.ip));
    if (wet.length) out.push({ check: 'Л20', detail: wet.map((a) => `${a.name} иска ${applianceTemplate(a.template).ip}`).join(', ') + `, а Рамката е ${d.ip}` });
  }
  return out;
}

/**
 * В9 for the device `d`: its Уреди over 2 kW whose Верига feeds another consumer too, another device
 * or another гнездо of the same Рамка. One detail for the device, naming its big Уреди and what else is
 * on the Верига; null when it passes.
 */
function sharedBigAppliances(P: Project, d: Device): string | null {
  const eps = deviceEndpoints(d), circuits = deviceCircuits(P, d).value;
  if (!circuits.length) return null;
  const big = eps.flatMap((ep) => { const a = endpointAppliance(P, ep); return a && a.power > OWN_CIRCUIT_W ? [{ ep, a }] : []; });
  if (!big.length) return null;
  // an empty Извод за кабел draws nothing yet, so it does not count
  const others = [...new Set(circuits.flatMap((c) => consumers(P, c).filter((k) => k.d.id !== d.id && !(k.kind === 'outlet' && k.power === 0)).map((k) => k.d.name)))];
  // the other гнезда of the Рамка; with two big Уреди in it, each shares with the other
  const near = eps.filter((e) => big.length > 1 || e !== big[0]!.ep).map((e) => endpointLabel(P, e));
  const all = [...others, ...near];
  if (!all.length) return null;
  const names = big.map(({ a }) => `${a.name} ${num(a.power / 1000, 1)} kW`).join(', ');
  return `${names} > ${num(OWN_CIRCUIT_W / 1000, 0)} kW, а на Веригата има и ${all.join(', ')}`;
}

/**
 * The Cables with a path to the Табло of their Верига along Cables of the same Верига (Л1):
 * from each Табло, the devices reached along the Cables of each of its Вериги.
 */
function fedCables(P: Project): Set<string> {
  const out = new Set<string>();
  const ends = (c: Project['cables'][number]) => c.points.flatMap((p) => (p.kind === 'device' ? [p.deviceId] : []));
  for (const circuit of P.circuits) {
    const panel = circuitPanelId(P, circuit); if (!panel) continue;
    const cables = P.cables.filter((c) => circuitById(P, c.circuitId) === circuit);
    const reached = new Set([panel]);
    for (let grew = true; grew;) {
      grew = false;
      for (const c of cables) {
        if (out.has(c.id) || !ends(c).some((id) => reached.has(id))) continue;
        out.add(c.id); grew = true;
        for (const id of ends(c)) reached.add(id);
      }
    }
  }
  return out;
}

/** A row of the panel „Проверки“: a finding with its Проверка, and its acceptance if it is accepted. */
export interface CheckRow extends Omit<Finding, 'check'> {
  check: CheckDef;
  accepted?: AcceptedDeviation;
}

export interface CheckReport {
  errors: CheckRow[];
  warnings: CheckRow[];
  /** Приети отклонения, Грешки and Предупреждения alike */
  accepted: CheckRow[];
  /**
   * the Project's acceptances to keep: those whose Проверка still fails for their object, and those
   * of a Проверка the catalog does not know while their object exists; the rest are to be dropped
   */
  keep: AcceptedDeviation[];
}

/**
 * The panel „Проверки“ (§10 т. 2, 3, 5): the findings in Грешки, Предупреждения
 * and Приети отклонения, without the Предупреждения turned off for the Project.
 */
export function checkReport(P: Project): CheckReport {
  const r: CheckReport = { errors: [], warnings: [], accepted: [], keep: [] };
  const off = new Set(P.settings.disabledWarnings);
  const kept = new Set<AcceptedDeviation>();
  for (const f of validate(P)) {
    const check = checkById(f.check);
    if (!check) continue;
    const accepted = f.sel ? P.accepted.find((a) => a.check === f.check && a.objectId === f.sel!.id) : undefined;
    if (accepted) kept.add(accepted);
    // a Предупреждение turned off is not shown at all, accepted or not
    if (check.level === 'warning' && off.has(check.id)) continue;
    const row = { ...f, check };
    if (accepted) r.accepted.push({ ...row, accepted });
    else (check.level === 'error' ? r.errors : r.warnings).push(row);
  }
  // an unknown Проверка (renamed, or from a newer catalog) is not known to pass, so its acceptance stays with its object
  const objects = new Set([...P.layout.walls, ...P.layout.doors, ...P.layout.rooms, ...P.devices, ...P.cables, ...P.breakers, ...P.circuits, ...P.groups, ...P.beams, ...P.columns, ...P.holes, ...P.ceilings, ...P.linings, ...P.zones].map((o) => o.id));
  r.keep = P.accepted.filter((a) => kept.has(a) || (!checkById(a.check) && objects.has(a.objectId)));
  return r;
}

/**
 * Accepts the finding of `row` for its object (§10 т. 2). A Грешка needs a
 * reason; without one, or without an object, nothing is kept and it says false.
 */
export function acceptDeviation(P: Project, row: CheckRow, reason: string): boolean {
  if (!canAccept(row, reason)) return false;
  P.accepted.push({ check: row.check.id, objectId: row.sel!.id, reason: reason.trim() });
  return true;
}

/** Whether `row` can be accepted with `reason`: it has an object, and a Грешка has a reason. */
export function canAccept(row: CheckRow, reason: string): boolean {
  return !!row.sel && (row.check.level !== 'error' || !!reason.trim());
}

/** The mark on an object: red for a Грешка, yellow for a Предупреждение, grey for an Прието отклонение. */
export type CheckMark = 'error' | 'warning' | 'accepted';
/** The sign in the badge of a mark. */
export const MARK_SIGN: Record<CheckMark, string> = { error: '!', warning: '!', accepted: '✓' };

/**
 * The marks on the objects (§10 т. 6), by object id: the most severe one each
 * has. Грешки are always shown; Предупреждения and Приети отклонения on the
 * selected object, or everywhere with `showAll`.
 */
export function checkMarks(r: CheckReport, sel: Selection | null, showAll: boolean): Map<string, CheckMark> {
  const out = new Map<string, CheckMark>();
  const shown = (id: string) => showAll || sel?.id === id;
  const put = (rows: CheckRow[], mark: CheckMark, always = false) => {
    for (const row of rows) if (row.sel && !out.has(row.sel.id) && (always || shown(row.sel.id))) out.set(row.sel.id, mark);
  };
  put(r.errors, 'error', true);
  put(r.warnings, 'warning');
  put(r.accepted, 'accepted');
  return out;
}
