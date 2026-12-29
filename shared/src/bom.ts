// Количествена сметка (spec #27, §12 т. 1–7): the Позиции and their quantities, computed from the Project
// and not kept. Each Позиция has a stable `ключ` from its вид and parameters (`cable:СВТ:3x2.5`), and the
// same Позиции add up. Every quantity carries its derivation (ADR 0001): the objects it comes from, each
// with its own numbers, and the settings it reads. Pure functions of the Project.
import { BREAKER_FIELDS, BREAKER_KINDS_BG, type BreakerKind, enclosureText, mm2, num, type Breaker, type Cable, type CablePoint, type CableSegment, type Derivation, type DerivationInput, type Derived, type Device, type Frame, type Module, type Project, type Unresolved } from './index.ts';
import { liningAt } from './cavity.ts';
import { boxInCavity, effectiveSegments } from './cavityChecks.ts';
import { circuitById, circuitLabel, deviceCircuits, powerText } from './circuits.ts';
import { cableLength, devById, deviceRoom, isStrip, ptPos, roomAt, roomName, segmentRuns, wallById } from './geometry.ts';
import { enclosureOf, placesIn } from './front.ts';
import { deviceLabel, freeSlots } from './frames.ts';
import { applianceEndpoint } from './appliances.ts';
import type { Selection } from './validate.ts';
import { groupKeys, groupMembers } from './lighting.ts';
import { lampWatts, perMetre, stripDriver, stripLength, stripMount } from './strips.ts';
import { unresolvedWordsOf } from './unresolved.ts';

/** The place in the Ръководство for the Количествена сметка. */
const GUIDE = 'kolichestvena-smetka';

export type BomUnit = 'м' | 'бр.';
/**
 * The kind of a Позиция: it sets its place in the сметка, the settings its Обяснение reads and its place in the
 * Ръководство. The `key` stays only for identity and summing.
 */
export type BomKind = 'cable' | 'conduit' | 'box-flush' | 'box-junction' | 'box-cover' | 'frame' | 'module-socket' | 'module-switch'
  | 'module-lan' | 'module-blank' | 'strip' | 'profile' | 'driver' | `breaker-${BreakerKind}` | 'enclosure' | 'kit';
/** The breakdown of the сметка (§12 т. 9): по Стаи (the default), по Вериги or обща. */
export type BomBy = 'room' | 'circuit' | 'total';
/** The breakdowns in the order the panel and the print offer them, по Стаи first. */
export const BOM_BYS: readonly { id: BomBy; label: string }[] = [
  { id: 'room', label: 'по Стаи' },
  { id: 'circuit', label: 'по Вериги' },
  { id: 'total', label: 'обща' },
];

/**
 * One piece of a Позиция: what one object adds to it, in one Стая and one Верига (null for none). It is
 * not rounded beyond what the rule rounds each object to (a Кабел up to 0,1 m); `input` is how it reads
 * in the Обяснение of the Позиция. This is the row of the CSV (§12 т. 10).
 */
export interface BomItem {
  kind: BomKind;
  key: string;
  name: string;
  unit: BomUnit;
  qty: number;
  room: string | null;
  circuit: string | null;
  /** the Табло a piece with no Верига belongs to: its главен прекъсвач, a ДТЗ above, its Корпус and комплект */
  panel?: string;
  /** the objects it comes from, lit by a click on its row */
  ids: string[];
  /**
   * it depends on a Нерешена стойност (§11 т. 4, §12 т. 8): then it is a Позиция of its own „за уточняване“,
   * named with every possibility („Кабел СВТ 3×2,5 / 3×4 mm²“), its ключ ending in `:нерешено`
   */
  unresolved: boolean;
  /** the Нерешени стойности it depends on, in words („Кабел Каб1: сечение 2,5 mm² | 4 mm²“); '' for none */
  unresolvedWords: string;
  /** where its Нерешена стойност is resolved: the Кабел or the Апарат (§12 т. 9) */
  fix?: Selection;
  input: DerivationInput;
  /** where it is, in words, for one with no place on the drawing: the Обяснение says it, and the name does not, so equal ones sum */
  where?: string;
}

/** A row of the panel: a Позиция with its quantity, rounded as the rule says, and its derivation. */
export interface BomLine {
  kind: BomKind;
  key: string;
  name: string;
  unit: BomUnit;
  qty: Derived<number>;
  ids: string[];
  unresolved: boolean;
  /** the Нерешени стойности it depends on, in words, each once; '' for none */
  unresolvedWords: string;
  /** a click on the yellow row selects this object, where the Нерешена стойност is resolved */
  fix: Selection | null;
}
/** The Позиции of one Стая, one Верига or of all: `id` null is „без Стая“, „без Верига“ or „общо“. */
export interface BomGroup { id: string | null; title: string; lines: BomLine[] }

/** The order of the kinds of Позиция in the сметка. */
const ORDER: readonly BomKind[] = ['cable', 'conduit', 'box-flush', 'box-junction', 'box-cover', 'frame', 'module-socket', 'module-switch', 'module-lan', 'module-blank',
  'strip', 'profile', 'driver',
  'breaker-main', 'breaker-rcd', 'breaker-rcbo', 'breaker-mcb', 'breaker-spd', 'enclosure', 'kit'];
const rank = (kind: BomKind) => ORDER.indexOf(kind);

/** A length the Bulgarian way, with no trailing zeros: „6,5 м“, „0,15 м“, „7 м“. */
const metres = (v: number) => trim(v) + ' м';
const trim = (v: number, digits = 3) => num(v, digits).replace(/,?0+$/, '');
/** Up to 0,1 m, as each Кабел is rounded (§12 т. 2); a hair under a step stays on it. */
const upToTenth = (v: number) => Math.ceil(v * 10 - 1e-6) / 10;
const upToWhole = (v: number) => Math.ceil(v - 1e-6);

// ——— Нерешено (§12 т. 8) ———

/** A value a field may take: „?“ for a Нерешена стойност with no possibilities. */
type Maybe<T> = T | '?';
/** The values a field may take: its possibilities while it is a Нерешена стойност („?“ without any), else its value. */
const valuesOf = <T>(u: Unresolved<T> | undefined, v: T): Maybe<T>[] => (!u ? [v] : u.options.length ? u.options : ['?']);
/** Every combination of one value from each list. */
const product = <T>(lists: T[][]): T[][] => lists.reduce<T[][]>((acc, l) => acc.flatMap((a) => l.map((x) => [...a, x])), [[]]);

/** The end of the ключ of a Позиция „за уточняване“: it never sums with the one that is resolved. */
const UNRESOLVED_KEY = ':нерешено';
/** Where a name splits into words: at a space, and at a comma before one („B16, 1P+N“), not in „2,5“. */
const NAME_WORDS = /(\s+|,(?=\s))/;
/**
 * Texts that differ in a part as one (§12 т. 8): what is the same in each stays once, and what differs is
 * between „ / “, „Кабел СВТ 3×2,5 mm²“ and „Кабел СВТ 3×4 mm²“ are „Кабел СВТ 3×2,5 / 3×4 mm²“. `sep` (with a
 * capturing group) splits them into the parts compared, and `or` is between the parts that differ.
 */
function alternatives(texts: string[], sep: RegExp, or = ' / '): string {
  const all = [...new Set(texts)].sort((a, b) => a.localeCompare(b, 'bg', { numeric: true }));
  if (all.length === 1) return all[0]!;
  const parts = all.map((t) => t.split(sep)), first = parts[0]!;
  let pre = 0, suf = 0;
  while (parts.every((p) => pre < p.length && p[pre] === first[pre])) pre++;
  while (parts.every((p) => suf < p.length - pre && p[p.length - 1 - suf] === first[first.length - 1 - suf])) suf++;
  return first.slice(0, pre).join('') + parts.map((p) => p.slice(pre, p.length - suf).join('')).join(or) + first.slice(first.length - suf).join('');
}
/** A Позиция as it is resolved, or with every possibility „за уточняване“ while more than one or none is known. */
interface Position { key: string; name: string; unresolved: boolean }
function positionOver(ps: { key: string; name: string }[], unresolved: boolean): Position {
  if (!unresolved) return { ...ps[0]!, unresolved };
  return { key: alternatives(ps.map((p) => p.key), /(:)/, '/') + UNRESOLVED_KEY, name: alternatives(ps.map((p) => p.name), NAME_WORDS), unresolved };
}

/** The Стая of a device, by its id; null outside every Стая. */
const roomOfDevice = (P: Project, d: Device | undefined) => (d ? deviceRoom(P, d)?.id ?? null : null);
/** The Верига of a device for the сметка: the first of its Кабели; null for none. */
const circuitOfDevice = (P: Project, d: Device) => deviceCircuits(P, d).value[0]?.id ?? null;

// ——— Кабел (§12 т. 2) ———

/** The reserve at an end of a Кабел (§5.1): the Табло its own, every other end, a free point too, the Резерв на край. */
function endReserve(P: Project, p: CablePoint): { value: number; label: string } {
  const d = p.kind === 'device' ? devById(P, p.deviceId) : undefined;
  if (!d) return { value: P.settings.endReserve, label: 'свободен край' };
  return d.type === 'panel' ? { value: P.settings.panelReserve, label: `Табло ${d.name}` } : { value: P.settings.endReserve, label: `${DEVICE_WORD[d.type]} ${d.name}` };
}
const DEVICE_WORD: Record<Device['type'], string> = { panel: 'Табло', box: 'кутия', frame: 'Рамка', light: 'Лампа', outlet: 'Извод за кабел' };

/**
 * The end a Кабел is counted at (§12 т. 2): where it ends, its last point, unless that is a Табло and the
 * first is not, as for a Кабел drawn from the device to the Табло.
 */
function countedEnd(P: Project, c: Cable): CablePoint {
  const isPanel = (p: CablePoint) => p.kind === 'device' && devById(P, p.deviceId)?.type === 'panel';
  const first = c.points[0]!, last = c.points[c.points.length - 1]!;
  return isPanel(last) && !isPanel(first) ? first : last;
}
/** The Стая a Кабел is counted in: that of the device or the point it is counted at. */
function cableRoom(P: Project, c: Cable): string | null {
  const end = countedEnd(P, c);
  if (end.kind === 'device') return roomOfDevice(P, devById(P, end.deviceId));
  const q = ptPos(P, end);
  return roomAt(P, q.x, q.y)?.id ?? null;
}
const unresolvedCable = (c: Cable) => !!(c.unresolved?.section || c.unresolved?.cores);
/** The Позиция of a Кабел by its вид, Жила and сечение: „Кабел СВТ 3×2,5 mm²“, or every possibility of them. */
function cablePosition(c: Cable): Position {
  const one = (cores: Maybe<number>, section: Maybe<number>) => ({ key: `cable:${c.kind}:${cores}x${section}`, name: `Кабел ${c.kind} ${cores}×${section === '?' ? '? mm²' : mm2(section)}` });
  return positionOver(product<Maybe<number>>([valuesOf(c.unresolved?.cores, c.cores), valuesOf(c.unresolved?.section, c.section)]).map(([k, s]) => one(k!, s!)), unresolvedCable(c));
}

function cableItems(P: Project): BomItem[] {
  const k = 1 + P.settings.margin;
  return P.cables.map((c) => {
    const L = cableLength(P, c).value;
    const ends = [c.points[0]!, c.points[c.points.length - 1]!].map((p) => endReserve(P, p));
    const withEnds = L + ends.reduce((n, r) => n + r.value, 0), withMargin = withEnds * k, qty = upToTenth(withMargin);
    const label = `L = ${metres(L)} по Трасето${ends.map((r) => ` + ${metres(r.value)} (${r.label})`).join('')} = ${metres(withEnds)}; × ${trim(k)} = ${metres(withMargin)}; нагоре до 0,1 м → ${metres(qty)}`;
    const { key, name, unresolved } = cablePosition(c);
    return {
      kind: 'cable', key, name, unit: 'м' as const, qty, room: cableRoom(P, c), circuit: c.circuitId, ids: [c.id],
      unresolved, unresolvedWords: unresolved ? unresolvedWordsOf(P, 'cable', c.id) : '', fix: { kind: 'cable', id: c.id },
      input: { name: c.name, value: metres(qty), source: { kind: 'calc', label } },
    };
  });
}

// ——— Гофре (§12 т. 3) ———

/**
 * The diameter of a гофре from the Кабели in it (§12 т. 3), mm: Ø16 for one Кабел up to 3×1,5, Ø20 for one up
 * to 3×2,5, Ø25 for 3×4 and 3×6 or for two Кабела. Past what the rule names: Ø25 for one with 4 or 5 Жила up to
 * 2,5 mm², and Ø32 for any other one, or for three Кабела and more.
 */
function autoDia(cables: Cable[]): { dia: number; why: string } {
  if (cables.length >= 3) return { dia: 32, why: `${cables.length} Кабела в тръбата` };
  if (cables.length === 2) return { dia: 25, why: '2 Кабела в тръбата' };
  const c = cables[0]!, what = `един Кабел ${c.cores}×${mm2(c.section)}`;
  const dia = c.cores <= 3 ? (c.section <= 1.5 ? 16 : c.section <= 2.5 ? 20 : c.section <= 6 ? 25 : 32) : c.section <= 2.5 ? 25 : 32;
  return { dia, why: what };
}
/**
 * The diameters a тръба may take while the Кабел in it has a Нерешена стойност, each once: „?“ for one with no
 * possibilities. Two Кабела and more take theirs whatever their сечение.
 */
function diaOptions(cables: Cable[]): Maybe<number>[] {
  if (cables.length !== 1 || !unresolvedCable(cables[0]!)) return [autoDia(cables).dia];
  const c = cables[0]!;
  const dias = product<Maybe<number>>([valuesOf(c.unresolved?.cores, c.cores), valuesOf(c.unresolved?.section, c.section)])
    .map(([cores, section]) => (cores === '?' || section === '?' ? '?' : autoDia([{ ...c, cores, section }]).dia));
  return [...new Set(dias)];
}
/** A plan point of a Трасе to the cm, so that the Участъци of two Кабели along the same points match. */
const pointKey = (P: Project, p: CablePoint) => { const q = ptPos(P, p); return [q.x, q.y, q.z].map((v) => Math.round(v * 100)).join(','); };

/** A тръба: Участъци of one or more Кабели along the same two points, in тръба. The first Кабел owns it. */
interface Tube { cables: Cable[]; segs: CableSegment[]; owner: Cable; index: number; run: number }

function conduitItems(P: Project): BomItem[] {
  const tubes = new Map<string, Tube>();
  for (const c of P.cables) {
    const segs = effectiveSegments(P, c), runs = segmentRuns(P, c);
    segs.forEach((s, i) => {
      if (!s.conduit) return;
      const key = [pointKey(P, c.points[i]!), pointKey(P, c.points[i + 1]!)].sort().join('|');
      const t = tubes.get(key) ?? { cables: [], segs: [], owner: c, index: i, run: runs[i]! };
      if (!t.cables.includes(c)) t.cables.push(c);
      t.segs.push(s);
      tubes.set(key, t);
    });
  }
  // what each Кабел owns, by Позиция: its Участъци in тръба, with the diameter and the вид of each
  const owned = new Map<string, Position & { c: Cable; runs: { i: number; run: number }[]; notes: Set<string> }>();
  for (const t of tubes.values()) {
    const manual = Math.max(0, ...t.segs.map((s) => s.conduitDia ?? 0));
    const dias = manual ? [manual] : diaOptions(t.cables);
    const fire = t.segs.some((s) => s.place !== 'plaster'), what = fire ? 'негоримо' : 'обикновено';
    // the diameter hangs on a Нерешена стойност only when its possibilities give more than one, or none is known
    const p = positionOver(dias.map((dia) => ({ key: `conduit:${fire ? 'fr' : 'plain'}:${dia}`, name: `Гофре Ø${dia}, ${what}` })), dias.length > 1 || dias[0] === '?');
    const id = t.owner.id + '|' + p.key;
    const o = owned.get(id) ?? { ...p, c: t.owner, runs: [], notes: new Set<string>() };
    o.runs.push({ i: t.index, run: t.run });
    o.notes.add(manual ? `Ø${manual} сменен ръчно` : p.unresolved ? `${dias.map((d) => `Ø${d}`).join(' / ')}: по възможностите на ${t.owner.name}` : `Ø${dias[0]}: ${autoDia(t.cables).why}`);
    if (t.cables.length > 1) o.notes.add(`обща тръба с ${t.cables.filter((c) => c !== t.owner).map((c) => c.name).join(', ')}, броена веднъж`);
    o.notes.add(fire ? 'негоримо: в кухина, открито или в топлоизолация' : 'обикновено: в мазилка');
    owned.set(id, o);
  }
  const k = 1 + P.settings.margin;
  return [...owned.values()].map((o) => {
    const sum = o.runs.reduce((n, r) => n + r.run, 0), withMargin = sum * k, qty = upToTenth(withMargin);
    const label = `в тръба, участъци ${o.runs.map((r) => r.i + 1).join(', ')}: ${o.runs.map((r) => trim(r.run)).join(' + ')} = ${metres(sum)}; × ${trim(k)} = ${metres(withMargin)}; нагоре до 0,1 м → ${metres(qty)}; ${[...o.notes].join('; ')}`;
    return {
      kind: 'conduit', key: o.key, name: o.name, unit: 'м' as const, qty, room: cableRoom(P, o.c), circuit: o.c.circuitId, ids: [o.c.id],
      unresolved: o.unresolved, unresolvedWords: o.unresolved ? unresolvedWordsOf(P, 'cable', o.c.id) : '', fix: { kind: 'cable', id: o.c.id },
      input: { name: o.c.name, value: metres(qty), source: { kind: 'calc', label } },
    };
  });
}

// ——— Кутии, Рамки и Модули (§12 т. 4–5) ———

/** A count of one object: its piece of a Позиция counted in бр. */
function counted(P: Project, d: Device, kind: BomKind, key: string, name: string, qty: number, why: string): BomItem {
  return {
    kind, key, name, unit: 'бр.', qty, room: roomOfDevice(P, d), circuit: circuitOfDevice(P, d), ids: [d.id], unresolved: false, unresolvedWords: '',
    input: { name: d.name, value: `${qty} бр.`, source: { kind: 'field', label: why } },
  };
}

/** A Рамка on a wall of гипсокартон or behind an Обшивка is in a куха стена. */
function hollowWall(P: Project, d: Device): string | null {
  if (!d.wallId || d.t == null) return null;
  const lining = liningAt(P, d.wallId, d.side || 1, d.t);
  if (lining) return `пред стената е Обшивка ${lining.name}`;
  const w = wallById(P, d.wallId);
  return w?.material === 'drywall' ? `стената ${w.name} е от гипсокартон` : null;
}

const JUNCTION = { plaster: 'под мазилка', hollow: 'за кухи стени', ceiling: 'в окачен таван' } as const;
/** The size of a Разклонителна кутия: 100×100 by default (§19 т. 3); a кутия has no size of its own yet. */
const JUNCTION_SIZE = '100x100';

function boxItems(P: Project): BomItem[] {
  const out: BomItem[] = [];
  for (const d of P.devices) {
    if (d.type === 'frame') {
      const hollow = hollowWall(P, d);
      out.push(counted(P, d, 'box-flush', `box:flush:${hollow ? 'hollow' : 'masonry'}`, `Конзолна кутия Ø68, ${hollow ? 'за кухи стени' : 'за зидана стена'}`, d.slots,
        `Рамка ${d.name}: ${d.slots} ${d.slots === 1 ? 'място' : 'места'}, по една кутия на място; ${hollow ?? 'стената е зидана'}`));
    } else if (d.type === 'box') {
      const cv = boxInCavity(P, d), hollow = hollowWall(P, d);
      const kind = cv?.kind === 'ceiling' ? 'ceiling' : cv?.kind === 'lining' || hollow ? 'hollow' : 'plaster';
      const where = cv?.kind === 'ceiling' ? `в Окачен таван ${cv.ceiling.name}` : cv?.kind === 'lining' ? `зад Обшивка ${cv.lining.name}` : hollow ?? (d.wallId ? 'на зидана стена' : 'на тавана');
      out.push(counted(P, d, 'box-junction', `box:junction:${kind}:${JUNCTION_SIZE}`, `Разклонителна кутия 100×100, ${JUNCTION[kind]}`, 1, `Разклонителна кутия ${d.name}: ${where}; размер 100×100 по подразбиране`));
      if (d.access) out.push(counted(P, d, 'box-cover', 'box:cover', 'Ревизионен капак', 1, `Разклонителна кутия ${d.name} е „с ревизионен отвор“`));
    }
  }
  return out;
}

const SOCKETS = { schuko: 'Гнездо шуко с капачета', 'schuko-ip44': 'Гнездо шуко IP44', usb: 'Гнездо USB' } as const;
type KeyRole = 'simple' | 'deviator' | 'cross';
const ROLE: Record<KeyRole, string> = { simple: 'обикновен', deviator: 'девиаторен', cross: 'кръстат' };
/** The order the Клавиши of a двоен ключ are named in, so that equal modules sum whatever the order of their Клавиши. */
const ROLE_ORDER: readonly KeyRole[] = ['deviator', 'cross', 'simple'];

/**
 * What a Клавиш is in its Осветителна група (§7 т. 3): обикновен when the група is switched from one place
 * (a Рамка) or the Клавиш is in none; else девиаторен at the first and the last place of the група and кръстат
 * at those between, in the order of its Клавиши.
 */
function keyRole(P: Project, frameId: string, group: string | null): KeyRole {
  if (!group) return 'simple';
  const places = [...new Set(groupKeys(P, group).map((k) => k.frame.id))];
  if (places.length < 2) return 'simple';
  const i = places.indexOf(frameId);
  return i === 0 || i === places.length - 1 ? 'deviator' : 'cross';
}
/**
 * The computed вид of a ключ (§12 т. 5) as its ключ and name: one Клавиш is обикновен, девиаторен or кръстат.
 * Two Клавиша are named by what they are: сериен when both are обикновен, „двоен девиаторен“ or „двоен кръстат“
 * when both are the same, else „двоен: девиаторен + обикновен“, in the order of ROLE_ORDER.
 */
function switchKind(P: Project, f: Frame, m: Extract<Module, { kind: 'switch' }>): { key: string; name: string; why: string } {
  const roles = m.keys.map((k) => keyRole(P, f.id, k.group));
  const why = m.keys.map((k, i) => `Клавиш ${i + 1}: ${k.group ? `група ${P.groups.find((g) => g.id === k.group)?.name || '?'}, ` : 'без група, '}${ROLE[roles[i]!]}`).join('; ');
  if (roles.length === 1) return { key: roles[0]!, name: `Ключ ${ROLE[roles[0]!]}`, why };
  const [a, b] = [...roles].sort((x, y) => ROLE_ORDER.indexOf(x) - ROLE_ORDER.indexOf(y)) as [KeyRole, KeyRole];
  if (a === 'simple' && b === 'simple') return { key: 'series', name: 'Ключ сериен', why };
  return { key: `double:${a}+${b}`, name: a === b ? `Ключ двоен ${ROLE[a]}` : `Ключ двоен: ${ROLE[a]} + ${ROLE[b]}`, why };
}

/** The Верига of a група: the first of its lamps' and Изводи's; null for none. */
function groupCircuit(P: Project, group: string | null): string | null {
  if (!group) return null;
  for (const m of groupMembers(P, group)) { const c = deviceCircuits(P, m).value[0]; if (c) return c.id; }
  return null;
}
/**
 * The Верига of a Модул by Верига (§12 т. 9): a ключ the one of the група of its first Клавиш that has one; a гнездо
 * the one of the Кабел of the Рамка that feeds no група of its ключове; else, either, the Верига of the Рамка. A LAN
 * розетка is слаботокова and in no Верига.
 */
function moduleCircuit(P: Project, f: Frame, m: Module): string | null {
  if (m.kind === 'lan') return null;
  const switched = f.modules.flatMap((x) => (x.kind === 'switch' ? x.keys.map((k) => groupCircuit(P, k.group)) : []));
  if (m.kind === 'switch') return m.keys.map((k) => groupCircuit(P, k.group)).find((c) => c) ?? circuitOfDevice(P, f);
  return deviceCircuits(P, f).value.find((c) => !switched.includes(c.id))?.id ?? circuitOfDevice(P, f);
}

function frameItems(P: Project): BomItem[] {
  const out: BomItem[] = [];
  for (const d of P.devices) {
    if (d.type !== 'frame') continue;
    const own = (item: BomItem, m: Module): BomItem => ({ ...item, circuit: moduleCircuit(P, d, m) });
    out.push(counted(P, d, 'frame', `frame:${d.slots}`, `Рамка ${d.slots} ${d.slots === 1 ? 'място' : 'места'}`, 1, `Рамка ${d.name}: ${d.slots} ${d.slots === 1 ? 'място' : 'места'}`));
    d.modules.forEach((m, i) => {
      if (m.kind === 'socket') out.push(own(counted(P, d, 'module-socket', `module:socket:${m.socket}`, SOCKETS[m.socket], 1, `Модул ${i + 1} на Рамка ${d.name}: гнездо`), m));
      else if (m.kind === 'lan') out.push(own(counted(P, d, 'module-lan', 'module:lan', 'LAN розетка', 1, `Модул ${i + 1} на Рамка ${d.name}: LAN розетка`), m));
      else { const s = switchKind(P, d, m); out.push(own(counted(P, d, 'module-switch', `module:switch:${s.key}`, s.name, 1, `Модул ${i + 1} на Рамка ${d.name}: ${s.why}`), m)); }
    });
    const free = freeSlots(d);
    if (free > 0) out.push(counted(P, d, 'module-blank', 'module:blank', 'Заглушка', free, `Рамка ${d.name}: ${free} ${free === 1 ? 'празно място' : 'празни места'}`));
  }
  return out;
}

// ——— ЛЕД ленти (#192) ———

const PROFILE_MOUNT: Record<ReturnType<typeof stripMount>, string> = { recessed: 'вграден', surface: 'открит' };

/**
 * What a ЛЕД лента adds: its metres by W/m, those of its Профил by how it is mounted, and its Драйвер by size. The metres go up as
 * those of a Кабел, with no запас: the line is what is cut.
 */
function stripItems(P: Project): BomItem[] {
  return P.devices.flatMap((d): BomItem[] => {
    if (!isStrip(d)) return [];
    const L = stripLength(P, d).value, qty = upToTenth(L), driver = stripDriver(P, d);
    const common = { room: roomOfDevice(P, d), circuit: circuitOfDevice(P, d), ids: [d.id], unresolved: false, unresolvedWords: '' };
    const run = (kind: BomKind, key: string, name: string): BomItem => ({
      ...common, kind, key, name, unit: 'м', qty,
      input: { name: d.name, value: metres(qty), source: { kind: 'calc', label: `L = ${metres(L)} по линията на лентата, без запас; нагоре до 0,1 м → ${metres(qty)}` } },
    });
    const out = [run('strip', `strip:24V:${d.wattsPerMetre}`, `ЛЕД лента 24 V, ${perMetre(d.wattsPerMetre)}`)];
    if (d.kind === 'profile') { const mount = stripMount(P, d); out.push(run('profile', `profile:${mount}`, `Профил за ЛЕД лента, ${PROFILE_MOUNT[mount]}`)); }
    const { count, watts } = driver.value;
    out.push({
      ...common, kind: 'driver', key: `driver:24V:${watts}`, name: `Драйвер 24 V, ${watts} W`, unit: 'бр.', qty: count,
      input: { name: d.name, value: `${count} бр.`, source: { kind: 'calc', label: driver.derivation.calc } },
      where: d.driverPlace.trim() ? `място: ${d.driverPlace.trim()}` : 'мястото не е описано',
    });
    return out;
  });
}

// ——— Табла (§12 т. 6) ———

/** An Апарат as a Позиция, by its вид and parameters: „ДТЗ 40 A, 30 mA, тип A, 2P“. */
function breakerPosition(b: Breaker): { key: string; name: string } {
  const rcd = `${b.idn} mA, тип ${b.rcdType}${b.rcdDelay === 'S' ? ', S' : ''}`, rcdKey = `${b.idn}:${b.rcdType}${b.rcdDelay === 'S' ? ':S' : ''}`;
  switch (b.kind) {
    case 'main': return { key: `breaker:main:${b.In}:${b.poles}`, name: `Главен прекъсвач ${b.In} A, ${b.poles}` };
    case 'rcd': return { key: `breaker:rcd:${b.In}:${rcdKey}:${b.poles}`, name: `ДТЗ ${b.In} A, ${rcd}, ${b.poles}` };
    case 'rcbo': return { key: `breaker:rcbo:${b.curve}${b.In}:${rcdKey}:${b.poles}`, name: `RCBO ${b.curve}${b.In}, ${rcd}, ${b.poles}` };
    case 'mcb': return { key: `breaker:mcb:${b.curve}${b.In}:${b.poles}`, name: `Автомат ${b.curve}${b.In}, ${b.poles}` };
    case 'spd': return { key: `breaker:spd:${b.poles}`, name: `SPD, ${b.poles}` };
  }
}

/** The Позиция of an Апарат, or every possibility of its нерешени fields: „Автомат B10 / B16, 1P+N“. */
function breakerPositionOver(b: Breaker): Position {
  const fields = BREAKER_FIELDS[b.kind].filter((f) => b.unresolved?.[f]);
  const combos = product<Maybe<number | string>>(fields.map((f) => valuesOf<number | string>(b.unresolved?.[f], b[f])));
  // „?“ for a field with no possibilities stands in its place in the name: „Автомат B?, 1P+N“
  return positionOver(combos.map((vs) => breakerPosition({ ...b, ...Object.fromEntries(fields.map((f, i) => [f, vs[i]])) } as Breaker)), fields.length > 0);
}

function boardItems(P: Project): BomItem[] {
  const out: BomItem[] = [];
  for (const b of P.breakers) {
    const panel = devById(P, b.panelId), { key, name, unresolved } = breakerPositionOver(b);
    const circuit = P.circuits.find((c) => c.breakerId === b.id) ?? null;
    out.push({
      kind: `breaker-${b.kind}`, key, name, unit: 'бр.', qty: 1, room: null, circuit: circuit?.id ?? null, panel: b.panelId, ids: [b.panelId],
      unresolved, unresolvedWords: unresolved ? unresolvedWordsOf(P, 'breaker', b.id) : '', fix: { kind: 'breaker', id: b.id },
      input: { name: b.name || BREAKER_KINDS_BG[b.kind], value: '1 бр.', source: { kind: 'field', label: `Апарат ${b.name || BREAKER_KINDS_BG[b.kind]} в Табло ${panel?.name ?? '?'}` } },
    });
  }
  for (const d of P.devices) {
    if (d.type !== 'panel') continue;
    const e = enclosureOf(P, d), one = { ...e, count: 1 }, n = placesIn(e);
    const how = d.enclosure ? 'избран в свойствата на Таблото' : 'автоматичен: най-малкият, в който Апаратите се събират';
    const item = (kind: BomKind, key: string, name: string, qty: number, label: string): BomItem => ({
      kind, key, name, unit: 'бр.', qty, room: null, circuit: null, panel: d.id, ids: [d.id], unresolved: false, unresolvedWords: '',
      input: { name: `Табло ${d.name}`, value: `${qty} бр.`, source: { kind: 'field', label } },
    });
    out.push(item('enclosure', `enclosure:flush:${e.rows}x${e.modules}`, `Табло за вграждане, ${enclosureText(one)}, ${placesIn(one)} DIN модула`, e.count, `${enclosureText(e)}, ${how}`));
    out.push(item('kit', `kit:${n}`, `Комплект за табло ${n} DIN модула`, 1, `един за Таблото; ${enclosureText(e)} = ${n} DIN модула (N- и PE-шина, гребенна шина, DIN шина)`));
  }
  return out;
}

/** Every piece of every Позиция, unrounded beyond each object (§12 т. 1–6, #192). Уреди, Пендели and Луни are not Позиции (т. 7). */
export function bomItems(P: Project): BomItem[] {
  return [...cableItems(P), ...conduitItems(P), ...boxItems(P), ...frameItems(P), ...stripItems(P), ...boardItems(P)];
}

/** The settings a Позиция reads, as the inputs of its Обяснение. */
function settingInputs(P: Project, kind: BomKind): DerivationInput[] {
  const margin: DerivationInput = { name: 'Запас за кабел и гофре', value: trim(P.settings.margin * 100) + ' %', source: { kind: 'setting', label: 'Запас за кабел и гофре (Настройки на Проекта)' } };
  if (kind === 'conduit') return [margin];
  if (kind !== 'cable') return [];
  return [
    { name: 'Резерв на край при Табло', value: metres(P.settings.panelReserve), source: { kind: 'setting', label: 'Резерв на край: Табло (Настройки на Проекта)' } },
    { name: 'Резерв на край', value: metres(P.settings.endReserve), source: { kind: 'setting', label: 'Резерв на край: всеки край без Табло, и свободен (Настройки на Проекта)' } },
    margin,
  ];
}
/** The place of each kind in the Ръководство. */
const PLACE: Record<BomKind, string> = {
  cable: 'кабел', conduit: 'гофре', 'box-flush': 'кутии', 'box-junction': 'кутии', 'box-cover': 'кутии', frame: 'рамки-и-модули',
  'module-socket': 'рамки-и-модули', 'module-switch': 'рамки-и-модули', 'module-lan': 'рамки-и-модули', 'module-blank': 'рамки-и-модули', strip: 'лед-ленти', profile: 'лед-ленти', driver: 'лед-ленти', 'breaker-main': 'табла',
  'breaker-rcd': 'табла', 'breaker-rcbo': 'табла', 'breaker-mcb': 'табла', 'breaker-spd': 'табла', enclosure: 'табла', kit: 'табла',
};

/** The Нерешени стойности of `items` in words, each once. */
export const unresolvedWordsIn = (items: BomItem[]) => [...new Set(items.map((i) => i.unresolvedWords).filter(Boolean))].join('; ');

/** A Позиция made of `items`, all of one ключ: a length summed and up to a whole metre (§12 т. 2), a count summed. */
function lineOf(P: Project, items: BomItem[]): BomLine {
  const first = items[0]!, sum = items.reduce((n, i) => n + i.qty, 0);
  const metre = first.unit === 'м', value = metre ? upToWhole(sum) : sum;
  const parts = items.map((i) => (metre ? trim(i.qty) : String(i.qty))).join(' + ');
  const derivation: Derivation = {
    what: 'Количество: ' + first.name,
    formula: metre ? 'Q = ⌈Σ Lк⌉: сборът от дължините по обектите, нагоре до цял метър' : 'Q = Σ бройките по обектите',
    calc: metre ? `⌈${parts}⌉ = ${num(value, 0)} м` : `Q = ${parts} = ${num(value, 0)} бр.`,
    inputs: [...items.map((i) => (i.where ? { ...i.input, value: `${i.input.value}, ${i.where}` } : i.input)), ...settingInputs(P, first.kind)],
    guide: `${GUIDE}#${PLACE[first.kind]}`,
  };
  return {
    kind: first.kind, key: first.key, name: first.name, unit: first.unit, qty: { value, derivation },
    ids: [...new Set(items.flatMap((i) => i.ids))], unresolved: items.some((i) => i.unresolved),
    unresolvedWords: unresolvedWordsIn(items),
    fix: items.find((i) => i.unresolved && i.fix)?.fix ?? null,
  };
}

/** „Откъде идва количеството“ of a Позиция in one line, as the print has it: the calculation, then each input with its value. */
export const quantitySource = (l: BomLine) => `${l.qty.derivation.calc}: ${l.qty.derivation.inputs.map((i) => `${i.name} ${i.value}`).join('; ')}`;

/** The order of the сметка: by kind, „за уточняване“ after the resolved of its kind, then by ключ. */
export const byPosition = (a: Pick<BomLine, 'kind' | 'key' | 'unresolved'>, b: Pick<BomLine, 'kind' | 'key' | 'unresolved'>) =>
  rank(a.kind) - rank(b.kind) || Number(a.unresolved) - Number(b.unresolved) || a.key.localeCompare(b.key, 'en', { numeric: true });
/** The Позиции of `items` by ключ, in the order of the сметка. */
function linesOf(P: Project, items: BomItem[]): BomLine[] {
  const by = new Map<string, BomItem[]>();
  for (const i of items) by.set(i.key, [...(by.get(i.key) ?? []), i]);
  return [...by.values()].map((g) => lineOf(P, g))
    .sort(byPosition);
}

/**
 * The сметка by `by` (§12 т. 9): по Стаи, in the order of the layout and then „Без Стая“ (the Апарати and the
 * Табла are there, §12 т. 10); по Вериги, in their order, then one group „Табло …“ for each Табло with what of it
 * has no Верига (its главен прекъсвач, a ДТЗ above the Вериги, its Корпус and комплект) and „Без Верига“; or обща.
 */
/** The start of the id of the group of a Табло по Вериги. */
const PANEL = 'panel:';
/** What of a Табло has no Верига, по Вериги and in the CSV: „Табло Т1“. */
export const panelTitle = (P: Project, panelId: string) => `Табло ${devById(P, panelId)?.name ?? '?'}`;
export function bom(P: Project, by: BomBy = 'room'): BomGroup[] {
  const items = bomItems(P);
  if (by === 'total') return [{ id: null, title: 'Общо', lines: linesOf(P, items) }];
  const panels = P.devices.filter((d) => d.type === 'panel');
  const order = by === 'room' ? P.layout.rooms.map((r) => r.id) : [...P.circuits.map((c) => c.id), ...panels.map((d) => PANEL + d.id)];
  const title = (id: string | null) => {
    if (by === 'room') { const r = P.layout.rooms.find((x) => x.id === id); return r ? roomName(P, r) : 'Без Стая'; }
    if (id?.startsWith(PANEL)) return panelTitle(P, id.slice(PANEL.length));
    const c = circuitById(P, id); return c ? circuitLabel(P, c) : 'Без Верига';
  };
  const of = (i: BomItem) => (by === 'room' ? i.room : i.circuit ?? (i.panel ? PANEL + i.panel : null));
  return [...order, null]
    .map((id) => ({ id, title: title(id), lines: linesOf(P, items.filter((i) => of(i) === id)) }))
    .filter((g) => g.lines.length);
}

/** A row of the list „Консуматори“ (§12 т. 7): a lamp, by its вид, or a Уред, its Стая, its мощност and its Верига. */
export interface ConsumerRow { name: string; room: string; power: string; circuit: string; unresolved: boolean; ids: string[] }

/** The lamps and the Уреди of the Project, for information at the end of the сметка: only the ЛЕД ленти are Позиции too. */
export function bomConsumers(P: Project): ConsumerRow[] {
  const where = (d: Device | undefined) => {
    const r = d && deviceRoom(P, d), cs = d ? deviceCircuits(P, d).value : [];
    return { room: r ? roomName(P, r) : '—', circuit: cs.length ? cs.map((c) => circuitLabel(P, c)).join(', ') : '—' };
  };
  const lamps = P.devices.flatMap((d): ConsumerRow[] => (d.type === 'light' ? [{ name: `${deviceLabel(d)} ${d.name}`, ...where(d), power: `${num(lampWatts(P, d), 0)} W`, unresolved: false, ids: [d.id] }] : []));
  const appliances = P.appliances.map((a): ConsumerRow => {
    const d = devById(P, applianceEndpoint(P, a.id)?.deviceId);
    return { name: a.name, ...where(d), power: powerText(a), unresolved: !!a.unresolved?.power, ids: d ? [d.id] : [] };
  });
  return [...lamps, ...appliances];
}
