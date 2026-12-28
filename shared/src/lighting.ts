// Осветителни групи (spec #27, §7 т. 3–4): which lamps (and Изводи for small Уреди) go on together and which Клавиши
// switch them, the Вид на управлението computed from the Клавиши with its derivation
// (ADR 0001), the clicks of „Осветление“ that link a Клавиш with lamps, and the
// Проверки Л3, Л5, Л6 and Л21, and the Кабели Л14 lets through. Pure functions of the Project.
import { SMALL_APPLIANCE_W, type Cable, type Derived, type DerivationInput, type Device, type Frame, type Key, type LightingGroup, type Project } from './index.ts';
import { circuitById, circuitKind, circuitLabel, CIRCUIT_PALETTE, deviceCircuits } from './circuits.ts';
import { devRP, wallById, wallN } from './geometry.ts';
import { freshId } from './ids.ts';
import { applianceById } from './appliances.ts';
import type { Selection } from './validate.ts';

const GUIDE = 'osvetlenie';

/**
 * A member of an Осветителна група (§5): a lamp, or a Извод за кабел, whose directly fed Уред
 * goes on and off with the lamps. The група is kept on the point that is switched.
 */
export type Member = Extract<Device, { type: 'light' | 'outlet' }>;
export const isMember = (d: Device): d is Member => d.type === 'light' || d.type === 'outlet';
/** A Клавиш by where it is: the Рамка, the Модул in it and the Клавиш of the ключ. */
export interface KeyRef { frameId: string; module: number; key: number }
/** A Клавиш with its Рамка, its ключ and its number in the Рамка (1, 2, …). */
export interface KeyAt { ref: KeyRef; frame: Frame; key: Key; number: number; /** the ключ has 2 Клавиша */ twoKey: boolean }

export const groupById = (P: Project, id: string | null | undefined): LightingGroup | undefined => P.groups.find((g) => g.id === id);
export const sameKey = (a: KeyRef | null | undefined, b: KeyRef | null | undefined): boolean =>
  !!a && !!b && a.frameId === b.frameId && a.module === b.module && a.key === b.key;

/** Every Клавиш of every ключ, Рамка by Рамка, numbered from 1 in each Рамка. */
export function allKeys(P: Project): KeyAt[] {
  const out: KeyAt[] = [];
  for (const frame of P.devices) {
    if (frame.type !== 'frame') continue;
    let number = 0;
    frame.modules.forEach((m, module) => {
      if (m.kind !== 'switch') return;
      m.keys.forEach((key, k) => out.push({ ref: { frameId: frame.id, module, key: k }, frame, key, number: ++number, twoKey: m.keys.length > 1 }));
    });
  }
  return out;
}
export const keyAt = (P: Project, ref: KeyRef | null | undefined): KeyAt | undefined => allKeys(P).find((k) => sameKey(k.ref, ref));
export const groupKeys = (P: Project, groupId: string): KeyAt[] => allKeys(P).filter((k) => k.key.group === groupId);
export const groupMembers = (P: Project, groupId: string): Member[] => P.devices.filter((d): d is Member => isMember(d) && d.group === groupId);
/** Has a ключ: the Рамки that come out with their Клавиши in „Осветление“. */
export const hasKeys = (d: Device): d is Frame => d.type === 'frame' && d.modules.some((m) => m.kind === 'switch');

/**
 * May a Кабел go straight between `a` and `b`, with no Табло or кутия at either end (Л14): from a ключ to a lamp that
 * one of its Клавиши switches, or between two lamps of one група. The wires are joined in the конзола behind the ключ
 * or on the terminals of the lamp. A Извод of the група does not count: it has no such terminals.
 */
export function joinsInGroup(P: Project, a: Device, b: Device): boolean {
  const lamp = a.type === 'light' ? a : b, other = lamp === a ? b : a;
  if (lamp.type !== 'light' || lamp.group === null) return false;
  if (other.type === 'light') return other.group === lamp.group;
  return groupKeys(P, lamp.group).some((k) => k.frame.id === other.id);
}

/** What stays in „Осветление“ while the rest fades (§7 т. 4): a member (a lamp, a Извод), a Рамка with a ключ, the Кабели of an осветителна Верига. */
export const lightingDevice = (d: Device): boolean => isMember(d) || hasKeys(d);
export function lightingCable(P: Project, c: Cable): boolean {
  const circuit = circuitById(P, c.circuitId);
  return !!circuit && circuitKind(P, circuit).value === 'lighting';
}

/** How a група reads everywhere: „Група Хол“; a name that starts with the word „Група“ stays as it is; „Група без име“ without one. */
export function groupLabel(g: LightingGroup): string {
  const name = g.name.trim();
  return !name ? 'Група без име' : /^Група(\s|$)/.test(name) ? name : 'Група ' + name;
}

/** The colour of a група in „Осветление“: the one kept on it, else one from its id. */
export function groupColour(g: LightingGroup): string {
  if (g.color) return g.color;
  let h = 0; for (const ch of g.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CIRCUIT_PALETTE[h % CIRCUIT_PALETTE.length]!;
}
function freeGroupColour(P: Project): string {
  const used = P.groups.map(groupColour);
  return CIRCUIT_PALETTE.find((x) => !used.includes(x)) ?? CIRCUIT_PALETTE[used.length % CIRCUIT_PALETTE.length]!;
}

/** A new група, with no lamps and Клавиши yet: „Група 1“, „Група 2“… counted in `seq`, with the first colour no група has. */
export function addGroup(P: Project): LightingGroup {
  const id = freshId(P, 'group', 'g');
  const g = { id, name: 'Група ' + P.seq.group, color: freeGroupColour(P) };
  P.groups.push(g);
  return g;
}

/** What a click on a member did with the active Клавиш. */
export type LinkResult = 'created' | 'added' | 'moved' | 'removed';
/**
 * A click on a lamp or a Извод with the Клавиш `ref` active (§7 т. 4): a member of its група goes
 * out of it, any other goes in it, moving from its own; a Клавиш without a група makes a new one
 * at its first member. Null when there is no such Клавиш or member.
 */
export function linkMember(P: Project, ref: KeyRef, memberId: string): LinkResult | null {
  const k = keyAt(P, ref), lamp = P.devices.find((d): d is Member => isMember(d) && d.id === memberId);
  if (!k || !lamp) return null;
  let out: LinkResult;
  if (k.key.group !== null && groupById(P, k.key.group)) {
    if (lamp.group === k.key.group) { lamp.group = null; out = 'removed'; }
    else { out = lamp.group !== null ? 'moved' : 'added'; lamp.group = k.key.group; }
  } else {
    const g = addGroup(P);
    k.key.group = g.id; lamp.group = g.id; out = 'created';
  }
  pruneGroups(P);
  return out;
}

/** Puts the Клавиш `ref` in a група, out of the one it was in, or in none. The групи left empty are for `pruneGroups`. */
export function setKeyGroup(P: Project, ref: KeyRef, groupId: string | null): void {
  const k = keyAt(P, ref); if (k) k.key.group = groupId;
}
/** Puts a lamp or a Извод in a група, out of the one it was in, or in none. The групи left empty are for `pruneGroups`. */
export function setMemberGroup(P: Project, memberId: string, groupId: string | null): void {
  const d = P.devices.find((x) => x.id === memberId); if (d && isMember(d)) d.group = groupId;
}
export function renameGroup(P: Project, groupId: string, name: string): void {
  const g = groupById(P, groupId); if (g) g.name = name.trim();
}

/** Drops the групи with neither a lamp nor a Клавиш: nothing points at them any more. */
export function pruneGroups(P: Project): void {
  const used = new Set<string>();
  for (const d of P.devices) if (isMember(d) && d.group !== null) used.add(d.group);
  for (const k of allKeys(P)) if (k.key.group !== null) used.add(k.key.group);
  P.groups = P.groups.filter((g) => used.has(g.id));
}

/** Deletes a група: its lamps and Клавиши are left in none. */
export function removeGroup(P: Project, groupId: string): void {
  for (const d of P.devices) if (isMember(d) && d.group === groupId) d.group = null;
  for (const k of allKeys(P)) if (k.key.group === groupId) k.key.group = null;
  P.groups = P.groups.filter((g) => g.id !== groupId);
}

/**
 * Вид на управлението (§7 т. 3): обикновен ключ for one place, сериен when that Клавиш is on a
 * двуклавишен ключ, 2 девиатора for two places and n − 2 кръстати more for n ≥ 3. A place is a
 * Рамка. Both Клавиша of one ключ in the same група count as one Клавиш, so not сериен (they give Л21).
 */
/** The Клавиши of `keys` whose ключ has another of them too: both Клавиша of one ключ in one група. */
function doubledKeys(keys: KeyAt[]): KeyAt[] {
  const per = new Map<string, number>();
  for (const k of keys) { const m = `${k.frame.id}:${k.ref.module}`; per.set(m, (per.get(m) ?? 0) + 1); }
  return keys.filter((k) => (per.get(`${k.frame.id}:${k.ref.module}`) ?? 0) > 1);
}
export interface Control { kind: 'none' | 'simple' | 'series' | 'deviator'; deviators: number; crosses: number; label: string }
export function controlOf(P: Project, g: LightingGroup): Derived<Control> {
  const keys = groupKeys(P, g.id);
  const places = [...new Map(keys.map((k) => [k.frame.id, k.frame])).values()];
  const n = places.length, names = places.map((f) => f.name).join(', ');
  const where = `${n} ${n === 1 ? 'място' : 'места'} (${names})`;
  let value: Control, calc: string;
  if (n === 0) {
    value = { kind: 'none', deviators: 0, crosses: 0, label: 'без управление' };
    calc = 'няма Клавиш → без управление';
  } else if (n === 1) {
    const both = doubledKeys(keys).length > 0, two = keys.some((k) => k.twoKey) && !both;
    value = two ? { kind: 'series', deviators: 0, crosses: 0, label: 'сериен ключ' } : { kind: 'simple', deviators: 0, crosses: 0, label: 'обикновен ключ' };
    calc = `${where}, ${both ? 'двата Клавиша на ключа в групата като един' : two ? 'ключ с 2 Клавиша' : 'ключ с 1 Клавиш'} → ${value.label}`;
  } else {
    const crosses = n - 2;
    const label = '2 девиатора' + (crosses ? `, ${crosses} ${crosses === 1 ? 'кръстат' : 'кръстати'}` : '');
    value = { kind: 'deviator', deviators: 2, crosses, label };
    calc = `${where} → 2 девиатора` + (crosses ? `, ${n} − 2 = ${crosses} ${crosses === 1 ? 'кръстат' : 'кръстати'}` : '');
  }
  return {
    value,
    derivation: {
      what: 'Вид на управлението на ' + groupLabel(g),
      formula: '1 място → обикновен ключ (сериен, ако Клавишът е на двуклавишен ключ); 2 места → 2 девиатора; n ≥ 3 места → 2 девиатора и n − 2 кръстати',
      calc,
      inputs: keys.map((k): DerivationInput => ({
        name: `${k.frame.name} · Клавиш ${k.number}`,
        value: k.twoKey ? 'ключ с 2 Клавиша' : 'ключ с 1 Клавиш',
        source: { kind: 'field', label: `Клавиш ${k.number} на ${k.frame.name} управлява ${groupLabel(g)}` },
      })),
      guide: GUIDE + '#вид-на-управлението',
    },
  };
}

/** The side of the square of a Клавиш on the Plan, px. */
export const KEY_PX = 14;
/** How far out of its Рамка the squares come, and how far apart they are, px. */
const KEY_OUT = 30, KEY_STEP = 18;
/** A Клавиш as the Plan shows it in „Осветление“: a square out of its Рамка, centred on (x, y) in plan metres. */
export interface KeySquare extends KeyAt { x: number; y: number }
/**
 * Where the squares of the Клавиши are at `s` px per metre (§7 т. 4): out of the face of the wall of
 * their Рамка (up for one on the ceiling), side by side along the wall, the same size at any zoom.
 */
export function keySquares(P: Project, s: number): KeySquare[] {
  const keys = allKeys(P), count = new Map<string, number>();
  for (const k of keys) count.set(k.frame.id, (count.get(k.frame.id) ?? 0) + 1);
  return keys.map((k) => {
    const p = devRP(P, k.frame), w = k.frame.wallId ? wallById(P, k.frame.wallId) : undefined;
    const n = w ? wallN(w) : { x: 0, y: 1 }, side = w ? (k.frame.side || 1) : -1;
    const out = { x: n.x * side, y: n.y * side }, along = { x: n.y, y: -n.x };
    const i = k.number - 1 - ((count.get(k.frame.id) ?? 1) - 1) / 2;
    return { ...k, x: p.x + (out.x * KEY_OUT + along.x * i * KEY_STEP) / s, y: p.y + (out.y * KEY_OUT + along.y * i * KEY_STEP) / s };
  });
}
/** The Клавиш whose square is under (x, y) at `s` px per metre, with `slack` px around it. */
export function keyUnder(P: Project, s: number, x: number, y: number, slack = 3): KeySquare | undefined {
  const half = (KEY_PX / 2 + slack) / s;
  return keySquares(P, s).find((k) => Math.abs(k.x - x) <= half && Math.abs(k.y - y) <= half);
}
/** The id of a Клавиш, as the Plan marks it: `рамка:модул:клавиш`. */
export const keyId = (r: KeyRef): string => `${r.frameId}:${r.module}:${r.key}`;

/**
 * The групи whose dashes the Plan draws: every one in „Осветление“; elsewhere those of the
 * selected група, lamp or ключ (§7 т. 4).
 */
export function shownGroups(P: Project, sel: Selection | null, lighting: boolean): Set<string> {
  if (lighting) return new Set(P.groups.map((g) => g.id));
  if (sel?.kind === 'group') return new Set([sel.id]);
  const d = sel?.kind === 'device' ? P.devices.find((x) => x.id === sel.id) : undefined;
  if (d && isMember(d)) return new Set(d.group ? [d.group] : []);
  if (d?.type === 'frame') return new Set(allKeys(P).filter((k) => k.frame.id === d.id && k.key.group).map((k) => k.key.group!));
  return new Set();
}

/** Where a Проверка of the групи fails: on a lamp, or on a група. */
export interface LightingFinding { check: 'Л3' | 'Л5' | 'Л6' | 'Л21'; kind: 'device' | 'group'; id: string; detail?: string }

/**
 * Л3 (a група with elements on different Вериги), Л5 (a lamp or a група without a Клавиш) and
 * Л6 (a Уред over 500 W on a Извод in a група). For Л3 the Вериги of the members and of the ключове count; a
 * двуклавишен ключ on several only when none is the група's, as it may serve two групи on different Вериги (§7 т. 3).
 * A група none of whose lamps or ключове has a Верига is not checked: Л1 already finds its Cables.
 * Л21: both Клавиша of one ключ switch the same група, on the ключ.
 */
export function lightingFindings(P: Project): LightingFinding[] {
  const out: LightingFinding[] = [];
  for (const d of P.devices) {
    if (d.type === 'light' && d.group === null) out.push({ check: 'Л5', kind: 'device', id: d.id });
    // a Извод outside every група is not a problem: its Уред is fed on its own
    const a = d.type === 'outlet' && d.group !== null ? applianceById(P, d.appliance) : undefined;
    if (a && a.power > SMALL_APPLIANCE_W) out.push({ check: 'Л6', kind: 'device', id: d.id, detail: `${a.name}: ${a.power} W > ${SMALL_APPLIANCE_W} W` });
  }
  for (const g of P.groups) {
    const keys = groupKeys(P, g.id);
    if (!keys.length) out.push({ check: 'Л5', kind: 'group', id: g.id });
    for (const f of new Set(doubledKeys(keys).map((k) => k.frame))) out.push({ check: 'Л21', kind: 'device', id: f.id, detail: groupLabel(g) });
    const circuits = new Map<string, string>();
    for (const lamp of groupMembers(P, g.id)) for (const c of deviceCircuits(P, lamp).value) circuits.set(c.id, circuitLabel(P, c));
    // a двуклавишен ключ may be on several Вериги, one per група it serves; any other ключ counts with all of its own
    const frames = [...new Set(keys.map((k) => k.frame))].map((f) => ({ cs: deviceCircuits(P, f).value, two: keys.some((k) => k.frame === f && k.twoKey) }));
    for (const { cs, two } of frames) if (!two || cs.length === 1) for (const c of cs) circuits.set(c.id, circuitLabel(P, c));
    // the двуклавишен one on several fits when one of them is the група's; with none known yet it is not compared
    const stray = frames.filter(({ cs, two }) => two && cs.length > 1 && circuits.size && !cs.some((c) => circuits.has(c.id)));
    for (const { cs } of stray) circuits.set(cs[0]!.id, circuitLabel(P, cs[0]!));
    if (circuits.size > 1) out.push({ check: 'Л3', kind: 'group', id: g.id, detail: [...circuits.values()].join(', ') });
  }
  return out;
}
