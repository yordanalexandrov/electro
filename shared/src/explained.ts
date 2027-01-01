// The computed values of one object as the panel shows them, each with its Обяснение (ADR 0001): what it is
// called, how it reads while a Нерешена стойност reaches it (§11), and the derivation. The panel „Свойства“
// and the MCP tool `get_objects` both take them from here, so they always say the same.
import { amps, mm2, num, type Cable, type Circuit, type Derivation, type Derived, type Device, type Hole, type LightingGroup, type Project, type Strip } from './index.ts';
import { effectiveSegments } from './cavityChecks.ts';
import { CIRCUIT_KINDS, circuitIB, circuitInBathroom, circuitKind, circuitLabel, circuitName, deviceCircuits, panelIB } from './circuits.ts';
import { isStrip } from './geometry.ts';
import { controlOf } from './lighting.ts';
import { holeFill, pct } from './obstacles.ts';
import { cableIZ, circuitIZ, minSection } from './rating.ts';
import { cableShown } from './shown.ts';
import { driverText, stripDriver, stripLength, stripPower } from './strips.ts';
import { derivedOver, MAX_COMBINATIONS, UNRESOLVED_FIELDS } from './unresolved.ts';
import { circuitProtection, protectionVerdict, type CheckReport, type UnresolvedRow } from './validate.ts';

export interface Explained {
  /** the name of the row: „I_B“, „Дължина“ */
  label: string;
  /** the value as shown, with its unit: „9,81 A“, or its possibilities „0,07 A | 0,11 A“ */
  text: string;
  /** the text is one number with its unit, set in the digits of the panel */
  numeric?: boolean;
  derivation: Derivation;
}

const number = (label: string, v: Derived<number>, unit: string): Explained => ({ label, text: `${num(v.value)} ${unit}`, numeric: true, derivation: v.derivation });

export function cableExplained(P: Project, c: Cable): { iz: Explained; minSection: Explained; length: Explained; withReserve: Explained } {
  const laid = effectiveSegments(P, c), L = cableShown(P, c);
  return {
    // the сечение is what I_Z turns on, and the мощност, through the Вид of the Верига, the минимално сечение
    iz: { label: 'I_Z', ...derivedOver(P, c.id, ['section'], () => cableIZ(c, laid), amps) },
    minSection: { label: 'Мин. сечение', ...derivedOver(P, c.id, ['power'], () => minSection(P, c), mm2) },
    length: number('Дължина', L.length, 'м'),
    withReserve: number('Със запас', L.withReserve, 'м'),
  };
}

/** `name` is null for a Верига with a name of its own, `iz` for one without Кабели; the verdict of `protection` is the one of the report `r`. */
export function circuitExplained(P: Project, r: CheckReport, c: Circuit): { name: Explained | null; kind: Explained; ib: Explained; iz: Explained | null; protection: Explained } {
  const name = circuitName(P, c), p = circuitProtection(P, r, c);
  const kind = derivedOver(P, c.id, ['power'], () => circuitKind(P, c), (k) => (k ? CIRCUIT_KINDS[k] : 'без консуматори'));
  return {
    name: c.name.trim() ? null : { label: 'По подразбиране', text: name.value, derivation: name.derivation },
    kind: { label: 'Вид', text: kind.text + (circuitInBathroom(P, c) ? ' · баня' : ''), derivation: kind.derivation },
    ib: { label: 'I_B', ...derivedOver(P, c.id, ['power'], () => circuitIB(P, c), amps) },
    iz: circuitIZ(P, c) && { label: 'I_Z', ...derivedOver(P, c.id, ['section'], () => circuitIZ(P, c)!, amps) },
    protection: { label: 'I_B ≤ I_n ≤ I_Z', text: `${p.text} ${protectionVerdict(p)}`, derivation: p.derivation },
  };
}

/** The I_B of a Табло: what its Вериги draw together. */
export const panelExplained = (P: Project, panelId: string): Explained => number('I_B', panelIB(P, panelId), 'A');

/** The Верига of a device, from its Кабели. */
export function deviceExplained(P: Project, d: Device): Explained {
  const v = deviceCircuits(P, d);
  return { label: 'Верига', text: v.value.length ? v.value.map((c) => circuitLabel(P, c)).join(', ') : 'без Верига', derivation: v.derivation };
}

/** The length, the мощност and the Драйвер of a ЛЕД лента. */
export function stripExplained(P: Project, s: Strip): { length: Explained; power: Explained; driver: Explained } {
  const p = stripPower(P, s), driver = stripDriver(P, s);
  return { length: number('Дължина', stripLength(P, s), 'м'), power: { label: 'Мощност', text: `${num(p.value, 0)} W`, numeric: true, derivation: p.derivation }, driver: { label: 'Драйвер 24 V', text: driverText(driver.value), numeric: true, derivation: driver.derivation } };
}

/** Вид на управлението of an Осветителна група. */
export function groupExplained(P: Project, g: LightingGroup): Explained {
  const c = controlOf(P, g);
  return { label: 'Управление', text: c.value.label, derivation: c.derivation };
}

/** Запълване на Отвор against its limit (К7): „45 % (> 40 %, К7)“. */
export function holeExplained(P: Project, o: Hole): Explained {
  const { value: v, derivation } = holeFill(P, o), limit = pct(P.settings.holeFill);
  return { label: 'Запълване', text: pct(v) + (v > P.settings.holeFill + 1e-9 ? ` (> ${limit}, К7)` : ` (до ${limit})`), derivation };
}

/** Every computed value of the object `id`, in the order of the panel; none for a kind that has only what was entered. */
export function explainedValues(P: Project, r: CheckReport, id: string): Explained[] {
  const cable = P.cables.find((x) => x.id === id);
  if (cable) return Object.values(cableExplained(P, cable));
  const circuit = P.circuits.find((x) => x.id === id);
  if (circuit) return Object.values(circuitExplained(P, r, circuit)).filter((x) => x !== null);
  const d = P.devices.find((x) => x.id === id);
  if (d) return [...(d.type === 'panel' ? [panelExplained(P, d.id)] : []), ...(isStrip(d) ? Object.values(stripExplained(P, d)) : []), deviceExplained(P, d)];
  const group = P.groups.find((x) => x.id === id);
  if (group) return [groupExplained(P, group)];
  const hole = P.holes.find((x) => x.id === id);
  return hole ? [holeExplained(P, hole)] : [];
}

/** A row of „Нерешени“ (§11 т. 3, 4): how it reads, „нерешено I_n: B10 | B16“, and what the Проверки do with it. */
export function unresolvedExplained(u: UnresolvedRow): { head: string; why: string } {
  return {
    head: u.unchecked ? `не може да се провери: нерешено ${u.field}` : `нерешено ${u.field}: ${u.options.join(' | ')}`,
    why: u.unchecked === 'empty' ? 'Стойността няма възможности, затова Проверките, които четат полето, не се пускат за обектите, до които тя стига.'
      : u.unchecked === 'many' ? `Комбинациите на възможностите в Проекта са повече от ${MAX_COMBINATIONS}, затова тази стойност не се проверява с всичките си възможности: Проверките, които четат полето, не се пускат за обектите, до които тя стига.`
        : UNRESOLVED_FIELDS[u.value.field].checks.length ? 'Проверките минават през всички възможности: ако никоя не минава, излиза обичайната Грешка или Предупреждение; ако минават само някои, е Предупреждение с имената на неминаващите.'
          : 'Засега никоя Проверка не чете това поле, затова възможностите му не се обхождат.',
  };
}
