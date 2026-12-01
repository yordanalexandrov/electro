// Вериги (spec #27, §6 т. 3–5): what is computed of a Верига and not kept: its
// devices, its Вид, its Kс and I_B, the ДТЗ above it, the Верига of a device, and
// the Верига a new Cable takes. Each shown value comes with its derivation (ADR 0001).
import { BREAKER_KINDS_BG, num, RCD_KINDS, type Breaker, type Circuit, type Derived, type DerivationInput, type Device, type Project, type Source } from '@electro/shared';
import { devById, devPos, roomAt, roomName } from './geometry.ts';

/** Вид на Верига (§6 т. 4): осветителна, контактна или специална. */
export type CircuitKind = 'lighting' | 'socket' | 'special';
export const CIRCUIT_KINDS: Record<CircuitKind, string> = { lighting: 'осветителна', socket: 'контактна', special: 'специална' };

/** The Вид in the default name of a Верига: „Осветление Хол“. */
const KIND_NAMES: Record<CircuitKind, string> = { lighting: 'Осветление', socket: 'Контакти', special: 'Специална' };
/** Kс of a Верига without consumers: its I_B is 0 anyway. */
const KC_NONE = 1;
/** The voltage of a single-phase Верига, V. */
export const VOLTAGE = 230;

const GUIDE = 'tabla-i-verigi';

export const breakerById = (P: Project, id: string | null | undefined): Breaker | undefined => P.breakers.find((b) => b.id === id);
export const circuitById = (P: Project, id: string | null | undefined): Circuit | undefined => P.circuits.find((c) => c.id === id);

/** The номер of a Верига: the name of its Апарат (Q1). */
const circuitNumber = (P: Project, c: Circuit): string => breakerById(P, c.breakerId)?.name || '?';
/** How a Верига reads: its номер and its name, the given one or the one from its Вид and Стаи. */
export function circuitLabel(P: Project, c: Circuit): string {
  return [circuitNumber(P, c), circuitName(P, c).value].filter(Boolean).join(' ');
}
/** How an Апарат reads: its name, its kind and, for a токова защита, I_n with the характеристика. */
export function breakerLabel(b: Breaker): string {
  const rating = b.kind === 'mcb' || b.kind === 'rcbo' ? ` ${b.curve}${b.In}` : b.kind === 'main' ? ` ${b.In} A` : b.kind === 'rcd' ? ` ${b.In} A / ${b.idn} mA ${b.rcdType}` : '';
  return `${b.name ? b.name + ' · ' : ''}${BREAKER_KINDS_BG[b.kind]}${rating}`;
}

/** The devices at the ends of the Cables of the Верига, each once, in the order of the Cables. */
export function circuitDevices(P: Project, c: Circuit): Device[] {
  const out = new Map<string, Device>();
  for (const cab of P.cables) {
    if (cab.circuitId !== c.id) continue;
    for (const p of cab.points) if (p.kind === 'device') { const d = devById(P, p.deviceId); if (d) out.set(d.id, d); }
  }
  return [...out.values()];
}

/** The power a device draws on its Верига (§6 т. 5), W, and where it comes from; null for what is not a consumer. */
type ConsumerKind = 'lamp' | 'socket';
interface Consumption { power: number; source: Source; kind: ConsumerKind }
/** The power a device draws (§6 т. 5): a lamp its own, a гнездо the Мощност на гнездо of the Project; null for what is not a consumer. */
function consumption(P: Project, d: Device): Consumption | null {
  if (d.type === 'light') return { power: d.power, source: { kind: 'field', label: `Мощност на лампа ${d.name}` }, kind: 'lamp' };
  if (d.type === 'frame') {
    const n = d.modules.filter((m) => m.kind === 'socket').length, w = P.settings.socketPower;
    if (n) return { power: n * w, source: { kind: 'setting', label: `${n} × Мощност на гнездо (${num(w, 0)} W)` }, kind: 'socket' };
  }
  return null;
}
/** A consumer: a lamp, or a Рамка with a гнездо. A ключ is not one (§10, Л2). */
export const isConsumer = (d: Device): boolean => d.type === 'light' || (d.type === 'frame' && d.modules.some((m) => m.kind === 'socket'));

/** The consumers of the Верига with their power. */
function consumers(P: Project, c: Circuit): ({ d: Device } & Consumption)[] {
  return circuitDevices(P, c).flatMap((d) => { const k = consumption(P, d); return k ? [{ d, ...k }] : []; });
}

/**
 * Вид на Верига (§6 т. 4), from its consumers: only lamps → осветителна; гнезда, alone or with
 * lamps → контактна (the mixed one is checked as контактна); none → null.
 */
export function circuitKind(P: Project, c: Circuit): Derived<CircuitKind | null> {
  const list = consumers(P, c);
  const lamps = list.some((k) => k.kind === 'lamp'), sockets = list.some((k) => k.kind === 'socket');
  const value: CircuitKind | null = sockets ? 'socket' : lamps ? 'lighting' : null;
  const calc = sockets && lamps ? 'лампи и гнезда заедно → контактна' : sockets ? 'само гнезда → контактна' : lamps ? 'само лампи → осветителна' : 'няма консуматори → без вид';
  return {
    value,
    derivation: {
      what: 'Вид на Верига ' + circuitNumber(P, c),
      formula: 'само лампи → осветителна; гнезда, сами или с лампи → контактна',
      calc,
      inputs: list.map((k) => ({ name: k.d.name, value: k.kind === 'lamp' ? 'лампа' : 'гнездо', source: { kind: 'field', label: `Кабелите на Веригата стигат до ${k.d.name}` } })),
      guide: GUIDE + '#вид-на-верига',
    },
  };
}

/** Kс of the Верига: the one set on it, else the Kс of its Вид from the Настройки на Проекта (§5.1). */
export function circuitKc(P: Project, c: Circuit): { value: number; input: DerivationInput } {
  if (c.kc !== null) return { value: c.kc, input: { name: 'Kс', value: num(c.kc, 1), source: { kind: 'field', label: 'Kс, зададен на Веригата' } } };
  const kind = circuitKind(P, c).value, value = kind ? P.settings.kc[kind] : KC_NONE;
  return { value, input: { name: 'Kс', value: num(value, 1), source: kind ? { kind: 'setting', label: `Kс за ${CIRCUIT_KINDS[kind]} Верига` } : { kind: 'calc', label: 'Верига без консуматори' } } };
}

/**
 * The name of a Верига (§5): the one given to it, else from its Вид and the Стаи of its
 * consumers, the one with the most first: „Осветление Хол“, „Контакти Хол, Кухня“.
 */
export function circuitName(P: Project, c: Circuit): Derived<string> {
  const what = 'Име на Верига ' + circuitNumber(P, c), guide = GUIDE + '#име-на-верига';
  const formula = 'името, дадено на Веригата; иначе Видът и Стаите на консуматорите ѝ, първо с най-много';
  if (c.name.trim()) {
    const value = c.name.trim();
    return { value, derivation: { what, formula, calc: `дадено = ${value}`, inputs: [{ name: 'Име', value, source: { kind: 'field', label: 'Името на Веригата' } }], guide } };
  }
  const kind = circuitKind(P, c).value, count = new Map<string, number>();
  for (const { d } of consumers(P, c)) {
    const p = devPos(P, d), r = roomAt(P, p.x, p.y);
    if (r) { const n = roomName(P, r); count.set(n, (count.get(n) ?? 0) + 1); }
  }
  const rooms = [...count].sort((a, b) => b[1] - a[1]);
  const word = kind ? KIND_NAMES[kind] : 'Верига';
  const value = [word, rooms.map(([n]) => n).join(', ')].filter(Boolean).join(' ');
  const calc = `${kind ? CIRCUIT_KINDS[kind] : 'без вид'} → ${word}${rooms.length ? '; ' + rooms.map(([n, k]) => `${n} (${k})`).join(', ') : ''} = ${value}`;
  return {
    value,
    derivation: {
      what, formula, calc,
      inputs: [
        { name: 'Вид', value: kind ? CIRCUIT_KINDS[kind] : 'без вид', source: { kind: 'calc', label: 'Вид на Верига' } },
        ...rooms.map(([n, k]): DerivationInput => ({ name: n, value: `${k} консуматора`, source: { kind: 'field', label: 'Мястото на консуматорите на Веригата' } })),
      ],
      guide,
    },
  };
}

/** I_B = ΣP × Kс / 230 V (§6 т. 5), A: a lamp its power, a гнездо the Мощност на гнездо. */
export function circuitIB(P: Project, c: Circuit): Derived<number> {
  const list = consumers(P, c), sum = list.reduce((s, k) => s + k.power, 0), kc = circuitKc(P, c);
  const value = sum * kc.value / VOLTAGE;
  return {
    value,
    derivation: {
      what: 'I_B на Верига ' + circuitLabel(P, c),
      formula: 'I_B = ΣP × Kс / 230 V',
      calc: `I_B = ${num(sum, 0)} W × ${num(kc.value, 1)} / ${VOLTAGE} V = ${num(value)} A`,
      inputs: [
        ...list.map((k): DerivationInput => ({ name: k.d.name, value: num(k.power, 0) + ' W', source: k.source })),
        kc.input,
        { name: 'U', value: VOLTAGE + ' V', source: { kind: 'standard', label: 'Еднофазно захранване 230 V (БДС EN 60038)' } },
      ],
      guide: GUIDE + '#i_b',
    },
  };
}

/** The Верига has a consumer in a Стая of Вид баня: a flag, not a Вид (§6 т. 4). */
export function circuitInBathroom(P: Project, c: Circuit): boolean {
  return consumers(P, c).some(({ d }) => { const p = devPos(P, d); return roomAt(P, p.x, p.y)?.kind === 'bathroom'; });
}

/** The ДТЗ (or RCBO) that protects the Верига: its own Апарат or the nearest above it; null for none (§6 т. 1). */
export function rcdOf(P: Project, c: Circuit): Breaker | null {
  for (let b = breakerById(P, c.breakerId); b; b = breakerById(P, b.parentId)) if (RCD_KINDS.includes(b.kind)) return b;
  return null;
}

/** The Табло the Верига starts from: the one of its Апарат. */
export const circuitPanelId = (P: Project, c: Circuit): string | undefined => breakerById(P, c.breakerId)?.panelId;

/** Веригата на устройството (§6 т. 3): the Вериги of its Cables, each once. It is not edited; it changes with the Верига of a Cable. */
export function deviceCircuits(P: Project, d: Device): Derived<Circuit[]> {
  const cables = P.cables.filter((c) => c.points.some((p) => p.kind === 'device' && p.deviceId === d.id));
  const value: Circuit[] = [];
  for (const cab of cables) { const c = circuitById(P, cab.circuitId); if (c && !value.includes(c)) value.push(c); }
  const name = (id: string | null) => { const c = circuitById(P, id); return c ? circuitLabel(P, c) : 'без Верига'; };
  return {
    value,
    derivation: {
      what: 'Верига на ' + d.name,
      formula: 'Веригата на устройството = Веригите на Кабелите му',
      calc: (cables.length ? cables.map((c) => `${c.name} → ${name(c.circuitId)}`).join(', ') : 'няма Кабели') + ' = ' + (value.length ? value.map((c) => circuitLabel(P, c)).join(', ') : 'без Верига'),
      inputs: cables.map((c) => ({ name: c.name, value: name(c.circuitId), source: { kind: 'field', label: 'Веригата на Кабел ' + c.name } })),
      guide: GUIDE + '#верига-на-устройство',
    },
  };
}

/**
 * The Верига a new Cable from the device `deviceId` takes (§6 т. 3): the one of the device;
 * from a кутия with several, or a Табло with several Вериги, the user is asked which.
 */
export function newCableCircuit(P: Project, deviceId: string | null): { circuitId: string | null } | { ask: string[] } {
  const d = devById(P, deviceId);
  if (!d) return { circuitId: null };
  const options = d.type === 'panel'
    ? P.circuits.filter((c) => circuitPanelId(P, c) === d.id)
    : deviceCircuits(P, d).value;
  if (options.length > 1) return { ask: options.map((c) => c.id) };
  return { circuitId: options[0]?.id ?? null };
}

/** The colours of the Вериги, as far apart as the palette allows. */
export const CIRCUIT_PALETTE = ['#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324', '#469990', '#808000', '#000075', '#bfef45'];
/**
 * The colour of a Верига on the Plan, in the Пакет and everywhere else (§13 т. 4): the one kept
 * on it since it was made, else one from its id, so deleting another Верига never changes it.
 */
export function circuitColour(_P: Project, c: Circuit): string {
  if (c.color) return c.color;
  let h = 0; for (const ch of c.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CIRCUIT_PALETTE[h % CIRCUIT_PALETTE.length]!;
}
/** The colour a new Верига gets: the first of the palette no Верига has, else the next round. */
export function freeCircuitColour(P: Project): string {
  const used = P.circuits.map((c) => circuitColour(P, c));
  return CIRCUIT_PALETTE.find((x) => !used.includes(x)) ?? CIRCUIT_PALETTE[used.length % CIRCUIT_PALETTE.length]!;
}
