// Проверки (spec #27, §10): the rules that find where a Project breaks a
// Проверка, the report the panel „Проверки“ shows, Приети отклонения, and the
// marks on the objects. Pure functions of the Project. The title, level,
// „защо“, поправка and source of each Проверка are in the catalog in shared/.
import { amps, checkById, mm2, num, OWN_CIRCUIT_W, type AcceptedDeviation, type CheckDef, type Circuit, type Derivation, type Device, type Project, type Room } from './index.ts';
import { TYPES } from './constants.ts';
import { routeFindings } from './belts.ts';
import { bathChecks, ipWater } from './bathZones.ts';
import { ceilingAt, devById, deviceCables, isStrip, openingAt, roomById, roomName } from './geometry.ts';
import { needsCable } from './frames.ts';
import { stripMount, stripThrough } from './strips.ts';
import { breakerById, circuitById, circuitIB, circuitKind, circuitLabel, circuitPanelId, consumers, deviceCircuits, isConsumer } from './circuits.ts';
import { circuitIZ, minSection, protection } from './rating.ts';
import { applianceTemplate, deviceEndpoints, endpointAppliance, endpointLabel } from './appliances.ts';
import { placementFindings } from './placement.ts';
import { groupById, groupLabel, joinsInGroup, lightingFindings } from './lighting.ts';
import { cavityFindings } from './cavityChecks.ts';
import {
  blockingWords, derivedOver, MAX_COMBINATIONS, optionText, ownerLabel, UNRESOLVED_FIELDS, unresolvedReach, unresolvedSel, unresolvedValues, withValues,
  type UnresolvedValue,
} from './unresolved.ts';
import { boardFindings } from './boardChecks.ts';
import { frontFindings } from './front.ts';
import { obstacleFindings } from './obstacles.ts';
import { detachedObjects } from './detached.ts';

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
  // Откачени обекти: their wall went with a Повторен внос (§14 т. 14)
  for (const o of detachedObjects(P)) at('Л11', o.kind, o.id, o.kind === 'device' ? `${TYPES[devById(P, o.id)!.type].label} ${o.name}` : o.name);
  const fed = fedCables(P);
  for (const c of P.cables) {
    const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    if (a.kind !== 'device' || b.kind !== 'device' || !fed.has(c.id)) at('Л1', 'cable', c.id, c.name);
    if (a.kind === 'device' && b.kind === 'device') {
      const da = devById(P, a.deviceId), db = devById(P, b.deviceId);
      if (da && db && !['panel', 'box'].includes(da.type) && !['panel', 'box'].includes(db.type) && !joinsInGroup(P, da, db)) at('Л14', 'cable', c.id, c.name);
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
  // the Табла, the ДТЗ and the подтабла: Л4, В1 for the захранващ кабел, В4–В8 and В10
  out.push(...boardFindings(P), ...frontFindings(P));
  const bath = bathChecks(P);
  for (const d of P.devices) {
    const n = deviceCables(P, d).length, name = `${TYPES[d.type].label} ${d.name}`;
    for (const check of bath.device(d)) at(check, 'device', d.id, name);
    if (n === 0 && d.type !== 'panel' && needsCable(d)) at('Л15', 'device', d.id, name);
    if (d.type === 'light' && d.kind === 'downlight' && !ceilingAt(P, d.x ?? 0, d.y ?? 0)) at('Л22', 'device', d.id, name);
    const through = isStrip(d) ? stripThrough(P, d) : null;
    if (through) out.push({ check: 'Л23', sel: { kind: 'device', id: d.id }, name, detail: through });
    if (isStrip(d) && d.kind === 'profile' && !d.driverPlace.trim() && stripMount(P, d) === 'recessed') at('Л24', 'device', d.id, name);
    if (d.type === 'box' && n === 1) at('Л16', 'device', d.id, name);
    // a door a Повторен внос moved onto a Рамка or a кутия (§14 т. 15)
    if (openingAt(P, d)) at('Л12', 'device', d.id, name);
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
  out.push(...cavityFindings(P), ...obstacleFindings(P));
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
  /**
   * the possibilities with which it fails, when it fails only with some of them (§11 т. 2): then it is
   * a Предупреждение whatever the level of the Проверка, shown even when the Предупреждения are off
   */
  unresolved?: string[];
}

/** A row of the group „Нерешени“ (§11 т. 4): a Нерешена стойност with its possibilities and note. */
export interface UnresolvedRow {
  value: UnresolvedValue;
  /** the object as the panel names it: „Апарат Q1“ */
  name: string;
  /** the field: „I_n“ */
  field: string;
  /** the possibilities in words: „B10“, „B16“ */
  options: string[];
  sel: Selection | null;
  /**
   * why the Проверки that read it are not run (§11 т. 3): it has no possibilities, or the
   * combinations would be too many; null when they go through its possibilities
   */
  unchecked: 'empty' | 'many' | null;
}

export interface CheckReport {
  errors: CheckRow[];
  warnings: CheckRow[];
  /** Приети отклонения, Грешки and Предупреждения alike */
  accepted: CheckRow[];
  /** Нерешени стойности (§11 т. 4) */
  unresolved: UnresolvedRow[];
  /**
   * the Project's acceptances to keep: those whose Проверка still fails for their object, and those
   * of a Проверка the catalog does not know while their object exists; the rest are to be dropped
   */
  keep: AcceptedDeviation[];
}

export { MAX_COMBINATIONS };

/** A finding over the combinations: `unresolved` are the possibilities it fails with, when it does not fail with all. */
interface Resolved { f: Finding; unresolved?: string[] }

/**
 * The findings of the Project with its Нерешени стойности (§11 т. 2, 3). The Проверки go through every
 * combination of the possibilities: what fails with all of them is a finding as usual, what fails with some
 * names those. A value without possibilities, or one past `MAX_COMBINATIONS`, keeps the value of its field,
 * and the Проверки that read it say nothing of the objects it reaches: those findings are `hidden`.
 */
function resolvedFindings(P: Project): { findings: Resolved[]; hidden: Finding[]; rows: UnresolvedRow[] } {
  const values = unresolvedValues(P);
  const varied: UnresolvedValue[] = [], unchecked = new Map<UnresolvedValue, 'empty' | 'many'>();
  let n = 1;
  // the values with fewer possibilities first, so as many as can are checked; one no Проверка reads is not gone through
  for (const v of [...values].sort((a, b) => a.options.length - b.options.length)) {
    if (!v.options.length) unchecked.set(v, 'empty');
    else if (!UNRESOLVED_FIELDS[v.field].checks.length) continue;
    else if (n * v.options.length > MAX_COMBINATIONS) unchecked.set(v, 'many');
    else { varied.push(v); n *= v.options.length; }
  }
  const rows: UnresolvedRow[] = values.map((v) => ({
    value: v, name: ownerLabel(P, v), field: UNRESOLVED_FIELDS[v.field].label,
    options: v.options.map((o) => optionText(P, v, o)), sel: unresolvedSel(P, v), unchecked: unchecked.get(v) ?? null,
  }));
  const reach = [...unchecked.keys()].map((v) => ({ checks: UNRESOLVED_FIELDS[v.field].checks, ids: unresolvedReach(P, v) }));
  const isHidden = (f: Finding) => !!f.sel && reach.some((r) => r.checks.includes(f.check) && r.ids.has(f.sel!.id));
  // the combination `i` as the index of the possibility of each varied value; `step[j]` is what one more of value `j` adds to `i`
  const step = varied.map((_, j) => varied.slice(0, j).reduce((s, v) => s * v.options.length, 1));
  const digits = (i: number) => varied.map((v, j) => Math.floor(i / step[j]!) % v.options.length);
  const runs = Array.from({ length: n }, (_, i) => {
    const at = digits(i);
    return withValues(P, varied, varied.map((v, j) => v.options[at[j]!]!), () => validate(P));
  });
  // a finding is the same from one combination to the next by its Проверка, its object and how many came before it
  const byKey = new Map<string, { f: Finding; fails: Map<number, Finding> }>();
  const hidden: Finding[] = [];
  runs.forEach((run, i) => {
    const seen = new Map<string, number>();
    for (const f of run) {
      if (isHidden(f)) { hidden.push(f); continue; }
      const base = `${f.check}|${f.sel ? `${f.sel.kind}:${f.sel.id}` : f.name}`, k = seen.get(base) ?? 0;
      seen.set(base, k + 1);
      const key = `${base}|${k}`, e = byKey.get(key);
      if (e) e.fails.set(i, f); else byKey.set(key, { f, fails: new Map([[i, f]]) });
    }
  });
  const findings = [...byKey.values()].map(({ f, fails }): Resolved => {
    if (fails.size === n) return { f };
    // the values the outcome turns on: changing only that one changes whether it fails
    const turns = varied.map((v, j) => [...Array(n).keys()].some((i) => {
      const d = digits(i)[j]!;
      return v.options.some((_, o) => fails.has(i) !== fails.has(i + (o - d) * step[j]!));
    }));
    const named = turns.some(Boolean) ? turns : varied.map(() => true);
    const failing = [...fails.keys()].sort((a, b) => a - b);
    const labels = [...new Set(failing.map((i) => {
      const at = digits(i);
      return varied.flatMap((v, j) => (named[j] ? [optionText(P, v, v.options[at[j]!]!)] : [])).join(' с ');
    }))];
    const why = fails.get(failing[0]!)!.detail;
    const detail = `${labels.join('; ')} не ${labels.length > 1 ? 'минават' : 'минава'}${why ? `: ${why}` : ''}`;
    return { f: { ...f, detail }, unresolved: labels };
  });
  return { findings, hidden, rows };
}

/**
 * The panel „Проверки“ (§10 т. 2, 3, 5; §11): the findings in Грешки, Предупреждения and Приети
 * отклонения, without the Предупреждения turned off for the Project, and the Нерешени стойности. A finding
 * that fails only with some possibilities is a Предупреждение, shown even when the Предупреждения are off.
 */
export function checkReport(P: Project): CheckReport {
  const r: CheckReport = { errors: [], warnings: [], accepted: [], unresolved: [], keep: [] };
  const off = new Set(P.settings.disabledWarnings);
  const kept = new Set<AcceptedDeviation>();
  const acceptanceOf = (f: Finding) => (f.sel ? P.accepted.find((a) => a.check === f.check && a.objectId === f.sel!.id) : undefined);
  const { findings, hidden, rows } = resolvedFindings(P);
  r.unresolved = rows;
  // a finding not checked for a Нерешена стойност is not known to pass, so its acceptance stays
  for (const f of hidden) { const a = acceptanceOf(f); if (a) kept.add(a); }
  for (const { f, unresolved } of findings) {
    const check = checkById(f.check);
    if (!check) continue;
    const accepted = acceptanceOf(f);
    if (accepted) kept.add(accepted);
    const row: CheckRow = { ...f, check, ...(unresolved ? { unresolved } : {}) };
    // one that fails with only some possibilities is a Предупреждение, shown even when they are off and even when it was accepted (§11 т. 2)
    if (unresolved) { r.warnings.push(row); continue; }
    // a Предупреждение turned off is not shown at all, accepted or not
    if (check.level === 'warning' && off.has(check.id)) continue;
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

/** Whether `row` can be accepted with `reason`: it has an object, a Грешка has a reason, and it does not turn on a Нерешена стойност (it goes once that is resolved). */
export function canAccept(row: CheckRow, reason: string): boolean {
  return !!row.sel && !row.unresolved && (row.check.level !== 'error' || !!reason.trim());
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

/**
 * I_B ≤ I_n ≤ I_Z of a Верига as the panel and the Пакет show it (§6 т. 6, В2): the three currents over the
 * combinations of the Нерешени стойности that reach it (§11), never the last value of a field, and the
 * verdict from the report `r`, so the Пакет and „Проверки“ always agree.
 */
export interface CircuitProtection {
  /** „0,07 A ≤ 10 A | 16 A ≤ 14,5 A“; I_Z left out for a Верига without Кабели */
  text: string;
  /** passes; fails (В2); fails, accepted; fails with only some possibilities; not checked for a value without possibilities */
  verdict: 'ok' | 'bad' | 'accepted' | 'partial' | 'unchecked';
  /** what breaks it, or which possibilities do, or what is unresolved */
  detail: string;
  derivation: Derivation;
}
export function circuitProtection(P: Project, r: CheckReport, c: Circuit): CircuitProtection {
  const b = breakerById(P, c.breakerId), hasCables = P.cables.some((x) => x.circuitId === c.id);
  const IB = derivedOver(P, c.id, ['power'], () => circuitIB(P, c), amps).text;
  const In = derivedOver(P, c.id, ['In'], () => ({ value: b?.In ?? 0, derivation: protection(P, c).derivation }), amps).text;
  const IZ = hasCables ? derivedOver(P, c.id, ['section'], () => circuitIZ(P, c)!, amps).text : null;
  const all = derivedOver(P, c.id, ['In', 'section', 'power'], () => { const p = protection(P, c); return { value: p.holds, derivation: p.derivation }; }, String);
  const text = `${IB} ≤ ${In}${IZ === null ? '' : ` ≤ ${IZ}`}`;
  const at = (rows: CheckRow[]) => rows.find((x) => x.check.id === 'В2' && x.sel?.id === c.id);
  const bad = at(r.errors), partial = at(r.warnings), accepted = at(r.accepted);
  if (bad) return { text, verdict: 'bad', detail: bad.detail ?? '', derivation: all.derivation };
  if (accepted) return { text, verdict: 'accepted', detail: accepted.detail ?? '', derivation: all.derivation };
  if (partial) return { text, verdict: 'partial', detail: partial.detail ?? '', derivation: all.derivation };
  const blocked = r.unresolved.some((u) => u.unchecked && UNRESOLVED_FIELDS[u.value.field].checks.includes('В2') && unresolvedReach(P, u.value).has(c.id));
  if (blocked) return { text, verdict: 'unchecked', detail: blockingWords(P, c.id, ['In', 'section', 'power']), derivation: all.derivation };
  return { text, verdict: 'ok', detail: '', derivation: all.derivation };
}

/** The verdict of `circuitProtection` in words: „✓“, „✗ I_n 16 A > I_Z 14,5 A“, „⚠ B16 не минава…“, „не може да се провери: нерешено I_n“. */
export function protectionVerdict(p: CircuitProtection): string {
  return p.verdict === 'ok' ? '✓' : p.verdict === 'bad' ? `✗ ${p.detail}` : p.verdict === 'accepted' ? `✗ ${p.detail} (прието отклонение)`
    : p.verdict === 'partial' ? `⚠ ${p.detail}` : `не може да се провери: ${p.detail}`;
}

/** Turns a Предупреждение off for the whole Project, or on again (§10 т. 3): the one list both switches of В8 write. */
export function setWarningOff(P: Project, id: string, off: boolean): void {
  const list = P.settings.disabledWarnings.filter((x) => x !== id);
  P.settings.disabledWarnings = off ? [...list, id] : list;
}
