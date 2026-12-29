// Вериги (spec #27, §6 т. 3–5): what is computed of a Верига and not kept: its
// devices, its Вид, its Kс and I_B, the ДТЗ above it, the Верига of a device, and
// the Верига a new Cable takes. Each shown value comes with its derivation (ADR 0001).
import { BREAKER_KINDS_BG, num, RCD_KINDS, SMALL_APPLIANCE_W, unresolvedOr, unresolvedWords, type Appliance, type Breaker, type Circuit, type Derived, type DerivationInput, type Device, type Project, type Source } from './index.ts';
import { devById, deviceRooms, devPos, isStrip, roomAt, roomName } from './geometry.ts';
import { deviceEndpoints, endpointAppliance, isLamp } from './appliances.ts';
import { stripPower } from './strips.ts';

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
/** A current in an I_B derivation: „1,63 A“, always with two digits. */
const A = (v: number) => num(v) + ' A';

export const breakerById = (P: Project, id: string | null | undefined): Breaker | undefined => P.breakers.find((b) => b.id === id);
export const circuitById = (P: Project, id: string | null | undefined): Circuit | undefined => P.circuits.find((c) => c.id === id);
/** The Верига that hangs on the Апарат `breakerId`, if any. */
export const circuitOfBreaker = (P: Project, breakerId: string): Circuit | undefined => P.circuits.find((c) => c.breakerId === breakerId);

/** The номер of a Верига: the name of its Апарат (Q1). */
const circuitNumber = (P: Project, c: Circuit): string => breakerById(P, c.breakerId)?.name || '?';
/** How a Верига reads: its номер and its name, the given one or the one from its Вид and Стаи. */
export function circuitLabel(P: Project, c: Circuit): string {
  return [circuitNumber(P, c), circuitName(P, c).value].filter(Boolean).join(' ');
}
/**
 * How an Апарат reads: its name, its kind and, for a токова защита, I_n with the характеристика. A Нерешена
 * стойност reads as its possibilities (§11): „B10 | B16“, „B | C 16“, „40 A / 30 | 100 mA A“.
 */
export function breakerLabel(b: Breaker): string {
  const u = b.unresolved, In = unresolvedOr(u?.In, b.In, String), idn = unresolvedOr(u?.idn, b.idn, String);
  const curved = u?.curve ? ` ${unresolvedOr(u.curve, b.curve, String)} ${In} A` : u?.In ? ` ${unresolvedOr(u.In, b.In, (v) => b.curve + v)}` : ` ${b.curve}${b.In}`;
  const rating = b.kind === 'mcb' || b.kind === 'rcbo' ? curved : b.kind === 'main' ? ` ${In} A` : b.kind === 'rcd' ? ` ${In} A / ${idn} mA ${b.rcdType}${b.rcdDelay === 'S' ? ' S' : ''}` : '';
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

type ConsumerKind = 'lamp' | 'socket' | 'outlet';
/**
 * The power a device draws on its Верига (§6 т. 5), W, with the inputs it is made of, each with its
 * source: a Рамка with a Уред on one гнездо has the Уред and the Мощност на гнездо of the others.
 * `appliances` are its Уреди; `plain` says a Рамка has a гнездо with no Уред or a small one.
 */
interface Consumption { power: number; kind: ConsumerKind; inputs: DerivationInput[]; appliances: Appliance[]; plain: boolean }
const watts = (w: number) => num(w, 0) + ' W';
/** The power of a Уред as a source: a field of the Уред. */
const appliancePower = (a: Appliance): Source => ({ kind: 'field', label: `Мощност на Уред ${a.name}${unresolvedWords(a.unresolved?.power, watts)}` });
/** The power of a Уред as shown: its possibilities while it is a Нерешена стойност (§11). */
export const powerText = (a: Appliance): string => unresolvedOr(a.unresolved?.power, a.power, watts);
const EMPTY_OUTLET: Source = { kind: 'calc', label: 'Изводът няма Уред, затова 0 W' };
/** A Уред over 500 W is a big one: on a Извод or a гнездо it makes the Верига специална (§6 т. 4). */
const isBig = (a: Appliance): boolean => a.power > SMALL_APPLIANCE_W;
/**
 * The power a device draws (§6 т. 5): a lamp its own, a ЛЕД лента by its length; a гнездо the power of its Уред, else the
 * Мощност на гнездо of the Project; a Извод за кабел the power of its Уред, 0 W without one;
 * null for what is not a consumer.
 */
function consumption(P: Project, d: Device): Consumption | null {
  if (d.type === 'light' && isStrip(d)) {
    const p = stripPower(P, d);
    return { power: p.value, kind: 'lamp', inputs: [{ name: d.name, value: watts(p.value), source: { kind: 'calc', label: `${p.derivation.what} ${d.name}, ${p.derivation.calc}` } }], appliances: [], plain: false };
  }
  if (d.type === 'light') return { power: d.power, kind: 'lamp', inputs: [{ name: d.name, value: watts(d.power), source: { kind: 'field', label: `Мощност на лампа ${d.name}` } }], appliances: [], plain: false };
  if (d.type === 'outlet') {
    const a = endpointAppliance(P, { deviceId: d.id });
    return { power: a?.power ?? 0, kind: 'outlet', inputs: [{ name: d.name, value: a ? powerText(a) : watts(0), source: a ? appliancePower(a) : EMPTY_OUTLET }], appliances: a ? [a] : [], plain: false };
  }
  if (d.type === 'frame') {
    const eps = deviceEndpoints(d);
    if (!eps.length) return null;
    const own = eps.flatMap((ep) => { const a = endpointAppliance(P, ep); return a ? [a] : []; });
    const n = eps.length - own.length, w = P.settings.socketPower;
    const inputs: DerivationInput[] = [
      ...own.map((a) => ({ name: `${d.name} · ${a.name}`, value: powerText(a), source: appliancePower(a) })),
      ...(n ? [{ name: d.name, value: watts(n * w), source: { kind: 'setting' as const, label: `${n} × Мощност на гнездо (${watts(w)})` } }] : []),
    ];
    return { power: own.reduce((s, a) => s + a.power, 0) + n * w, kind: 'socket', inputs, appliances: own, plain: n > 0 || own.some((a) => !isBig(a)) };
  }
  return null;
}
/** A consumer: a lamp, a Рамка with a гнездо or a Извод за кабел. A ключ is not one (§10, Л2). */
export const isConsumer = (d: Device): boolean => d.type === 'light' || d.type === 'outlet' || (d.type === 'frame' && d.modules.some((m) => m.kind === 'socket'));

/** The consumers of the Верига with their power. */
export function consumers(P: Project, c: Circuit): ({ d: Device } & Consumption)[] {
  return circuitDevices(P, c).flatMap((d) => { const k = consumption(P, d); return k ? [{ d, ...k }] : []; });
}

/** A consumer as the Обяснение of the Вид names it: what it is, and its Уреди with their power. */
function kindInput(k: { d: Device } & Consumption): DerivationInput {
  const what = k.kind === 'lamp' ? 'лампа' : k.kind === 'outlet' ? 'Извод за кабел' : 'гнездо';
  if (k.appliances.length) {
    const a = k.appliances;
    return { name: k.d.name, value: `${what}, ${a.map((x) => `${x.name} ${powerText(x)}`).join(', ')}`, source: a.length === 1 ? appliancePower(a[0]!) : { kind: 'field', label: 'Мощността на Уредите' } };
  }
  if (k.kind === 'outlet') return { name: k.d.name, value: 'Извод за кабел без Уред', source: EMPTY_OUTLET };
  return { name: k.d.name, value: what, source: { kind: 'field', label: `Кабелите на Веригата стигат до ${k.d.name}` } };
}

/**
 * Вид на Верига (§6 т. 4), from its consumers: a гнездо with no Уред or a small one, with anything else or
 * not → контактна (the mixed one is checked as контактна); a Уред over 500 W on a Извод or a гнездо →
 * специална; lamps or ЛЕД осветление, alone or with small Уреди on Изводи → осветителна; only other Изводи →
 * специална; none → null.
 */
export function circuitKind(P: Project, c: Circuit): Derived<CircuitKind | null> {
  const list = consumers(P, c);
  const bulbs = list.some((k) => k.kind === 'lamp'), lamps = list.some((k) => isLamp(P, k.d)), sockets = list.some((k) => k.kind === 'socket' && k.plain);
  const outlets = list.some((k) => k.kind === 'outlet'), others = list.some((k) => k.kind === 'outlet' && !isLamp(P, k.d)), big = list.some((k) => k.appliances.some(isBig));
  const value: CircuitKind | null = sockets ? 'socket' : big ? 'special' : lamps ? 'lighting' : outlets ? 'special' : null;
  const small = watts(SMALL_APPLIANCE_W);
  const calc = sockets && lamps && !outlets && !big ? 'лампи и гнезда заедно → контактна' : sockets && (lamps || outlets || big) ? 'гнезда с други консуматори → контактна' : sockets ? 'само гнезда → контактна'
    : big ? `Уред над ${small} на Извод или гнездо → специална`
      : lamps && !bulbs && !others ? 'само ЛЕД осветление на Изводи → осветителна' : lamps && outlets ? `${bulbs ? 'лампи' : 'ЛЕД осветление'} и Уреди до ${small} на Изводи за кабел → осветителна` : lamps ? 'само лампи → осветителна'
        : outlets ? 'само Изводи за кабел → специална' : 'няма консуматори → без вид';
  const appliances = list.some((k) => k.appliances.length || k.kind === 'outlet');
  return {
    value,
    derivation: {
      what: 'Вид на Верига ' + circuitNumber(P, c),
      formula: `гнездо без Уред или с Уред до ${small}, само или с други → контактна; Уред над ${small} на Извод или гнездо → специална; лампи или ЛЕД осветление, сами или с Уреди до ${small} на Изводи → осветителна; само други Изводи за кабел → специална`,
      calc,
      inputs: [
        ...list.map(kindInput),
        ...(appliances ? [{ name: 'Малък Уред', value: `до ${small}`, source: { kind: 'standard', label: `Л6: Уред над ${small} в Осветителна група е Предупреждение` } } satisfies DerivationInput] : []),
      ],
      guide: GUIDE + '#вид-на-верига',
    },
  };
}

/** Kс of the Верига: the one set on it, else the Kс of its Вид from the Настройки на Проекта (§5.1). */
export function circuitKc(P: Project, c: Circuit): { value: number; input: DerivationInput } {
  if (c.kc !== null) return { value: c.kc, input: { name: 'Kс', value: num(c.kc, 1), source: { kind: 'field', label: 'Kс, зададен на Веригата' } } };
  const kind = circuitKind(P, c).value, value = kind ? P.settings.kc[kind] : KC_NONE;
  const none = fedPanels(P, c).length ? 'Верига към подтабло, без свои консуматори' : 'Верига без консуматори';
  return { value, input: { name: 'Kс', value: num(value, 1), source: kind ? { kind: 'setting', label: `Kс за ${CIRCUIT_KINDS[kind]} Верига` } : { kind: 'calc', label: none } } };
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

/**
 * I_B = ΣP × Kс / 230 V (§6 т. 5), A: a lamp its power, a гнездо the power of its Уред or the Мощност на гнездо, a Извод за кабел
 * the power of its Уред. A Верига that feeds a подтабло adds its I_B in full, as its Вериги have their Kс already (§6 т. 2):
 * I_B = ΣP × Kс / 230 V + ΣI_B на подтаблата; the Kс of the Верига is for its own consumers only.
 * `seen` are the Табла already counted on the way here, so a cycle in the feeding (Л4) is counted once.
 */
export function circuitIB(P: Project, c: Circuit, seen: ReadonlySet<string> = new Set()): Derived<number> {
  const list = consumers(P, c), sum = list.reduce((s, k) => s + k.power, 0), kc = circuitKc(P, c);
  // its own Табло is counted already: a cycle back to it would count this Верига twice
  const own = circuitPanelId(P, c), next = own === undefined ? seen : new Set(seen).add(own);
  const subs = fedPanels(P, c).filter((d) => !next.has(d.id)).map((d) => ({ d, ib: panelIB(P, d.id, next).value }));
  const subSum = subs.reduce((s, x) => s + x.ib, 0);
  const value = sum * kc.value / VOLTAGE + subSum;
  return {
    value,
    derivation: {
      what: 'I_B на Верига ' + circuitLabel(P, c),
      formula: subs.length ? 'I_B = ΣP × Kс / 230 V + ΣI_B на подтаблата' : 'I_B = ΣP × Kс / 230 V',
      calc: `I_B = ${num(sum, 0)} W × ${num(kc.value, 1)} / ${VOLTAGE} V${subs.map((x) => ' + ' + A(x.ib)).join('')} = ${A(value)}`,
      inputs: [
        ...list.flatMap((k) => k.inputs),
        kc.input,
        { name: 'U', value: VOLTAGE + ' V', source: { kind: 'standard', label: 'Еднофазно захранване 230 V (БДС EN 60038)' } },
        ...subs.map((x): DerivationInput => ({ name: 'Табло ' + x.d.name, value: A(x.ib), source: { kind: 'calc', label: `I_B на подтабло ${x.d.name}, с Kс на Веригите му` } })),
      ],
      guide: GUIDE + '#i_b',
    },
  };
}

/** The Табла fed by the Верига `c`: its подтабла (§6 т. 2). */
export const fedPanels = (P: Project, c: Circuit): Device[] => P.devices.filter((d) => d.type === 'panel' && d.feed === c.id);
/** The захранваща Верига of a Табло; undefined for a Входно Табло. */
export function feedOf(P: Project, panelId: string): Circuit | undefined {
  const d = devById(P, panelId);
  return d?.type === 'panel' ? circuitById(P, d.feed) : undefined;
}
/** The Вериги that start from the Табло. */
export const panelCircuits = (P: Project, panelId: string): Circuit[] => P.circuits.filter((c) => circuitPanelId(P, c) === panelId);

/**
 * I_B на Табло (§6 т. 2, 6): the I_B of its Вериги together. For a подтабло it is what its захранваща
 * Верига carries for it. `seen` are the Табла counted on the way here (a cycle is Л4).
 */
export function panelIB(P: Project, panelId: string, seen: ReadonlySet<string> = new Set()): Derived<number> {
  const next = new Set(seen).add(panelId);
  const list = panelCircuits(P, panelId).map((c) => ({ c, ib: circuitIB(P, c, next).value }));
  const value = list.reduce((s, x) => s + x.ib, 0);
  const name = devById(P, panelId)?.name ?? '?';
  return {
    value,
    derivation: {
      what: 'I_B на Табло ' + name,
      formula: 'I_B на Таблото = ΣI_B на Веригите му',
      calc: `I_B = ${list.length ? list.map((x) => A(x.ib)).join(' + ') : 'няма Вериги'} = ${A(value)}`,
      inputs: list.map((x): DerivationInput => ({ name: circuitNumber(P, x.c), value: A(x.ib), source: { kind: 'calc', label: 'I_B на Верига ' + circuitLabel(P, x.c) } })),
      guide: GUIDE + '#подтабло',
    },
  };
}

/** Whether the Табло `panelId` is `from` or fed from it, up its захранващи Вериги; a cycle (Л4) ends the way up. */
export function isFedFrom(P: Project, panelId: string | undefined, from: string): boolean {
  const seen = new Set<string>();
  for (let at = panelId; at !== undefined && !seen.has(at); at = circuitPanelIdOf(P, feedOf(P, at))) {
    if (at === from) return true;
    seen.add(at);
  }
  return false;
}
const circuitPanelIdOf = (P: Project, c: Circuit | undefined) => (c ? circuitPanelId(P, c) : undefined);

/**
 * The cycle in the feeding through the Табло (Л4): the ids of the Табла from it back to it, e.g. [T1, T2, T1];
 * null when following the захранващи Вериги up from it does not come back to it.
 */
export function feedCycle(P: Project, panelId: string): string[] | null {
  const path = [panelId];
  for (let at = panelId; ;) {
    const feed = feedOf(P, at), next = feed && circuitPanelId(P, feed);
    if (!next) return null;
    if (next === panelId) return [...path, next];
    if (path.includes(next)) return null;
    path.push(next); at = next;
  }
}

/** The Верига has a consumer in a Стая of Вид баня: a flag, not a Вид (§6 т. 4). */
export function circuitInBathroom(P: Project, c: Circuit): boolean {
  return consumers(P, c).some(({ d }) => { if (isStrip(d)) return deviceRooms(P, d).some((r) => r.kind === 'bathroom'); const p = devPos(P, d); return roomAt(P, p.x, p.y)?.kind === 'bathroom'; });
}

/**
 * The ДТЗ and RCBO from the Апарат `breakerId` up, the nearest first (§6 т. 1, 2): it and those above it in
 * its Табло, then those above the захранваща Верига of a подтабло, up to the Входно Табло. A cycle (Л4) ends it.
 */
function rcdChain(P: Project, breakerId: string | null, seen = new Set<string>()): Breaker[] {
  const out: Breaker[] = [];
  for (let start = breakerById(P, breakerId); start && !seen.has(start.panelId);) {
    seen.add(start.panelId);
    for (let b: Breaker | undefined = start; b; b = breakerById(P, b.parentId)) if (RCD_KINDS.includes(b.kind)) out.push(b);
    const feed = feedOf(P, start.panelId);
    start = feed && breakerById(P, feed.breakerId);
  }
  return out;
}
/** The ДТЗ and RCBO that protect the Верига, the nearest first: in its Табло, then above the захранваща Верига of a подтабло. */
export const rcdsAbove = (P: Project, c: Circuit): Breaker[] => rcdChain(P, c.breakerId);
/** The ДТЗ and RCBO above the Апарат `b`, not it: in its Табло, then above the захранваща Верига of a подтабло. */
export function rcdsAboveBreaker(P: Project, b: Breaker): Breaker[] {
  // from the top of its Табло the way goes up its захранваща Верига; a cycle (Л4) must not bring it back below `b`
  if (b.parentId !== null) return rcdChain(P, b.parentId);
  return rcdChain(P, feedOf(P, b.panelId)?.breakerId ?? null, new Set([b.panelId]));
}
/** The nearest ДТЗ above the Апарат in its own Табло, as its Табло shows it; none when it hangs on no ДТЗ there. */
export function rcdInPanel(P: Project, b: Breaker): Breaker | undefined {
  return rcdsAboveBreaker(P, b).find((x) => x.panelId === b.panelId && x.kind === 'rcd');
}
/** An Апарат as a finding names it: Q1, or „Q1 (Табло Т1)“ when it is in another Табло than `panelId`. */
export function breakerRef(P: Project, b: Breaker, panelId: string | undefined): string {
  const name = b.name || b.id;
  return b.panelId === panelId ? name : `${name} (Табло ${devById(P, b.panelId)?.name ?? '?'})`;
}
/** A ДТЗ as the Пакет and the properties read it: its label, with its Табло when that is not `panelId`. */
export function rcdLabel(P: Project, rcd: Breaker, panelId: string | undefined): string {
  return breakerLabel(rcd) + (rcd.panelId === panelId ? '' : `, в Табло ${devById(P, rcd.panelId)?.name ?? '?'}`);
}
/** The ДТЗ (or RCBO) nearest above the Верига, in its Табло or above a подтабло; null for none (§6 т. 1). */
export const rcdOf = (P: Project, c: Circuit): Breaker | null => rcdsAbove(P, c)[0] ?? null;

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
/** The colour of a Cable „по Верига“, the same in the Plan, the Разгъвка and 3D; `none` is for one without a Верига. */
export function cableCircuitColour(P: Project, c: { circuitId: string | null }, none: string): string {
  const circuit = circuitById(P, c.circuitId);
  return circuit ? circuitColour(P, circuit) : none;
}
/** The colour a new Верига gets: the first of the palette no Верига has, else the next round. */
export function freeCircuitColour(P: Project): string {
  const used = P.circuits.map((c) => circuitColour(P, c));
  return CIRCUIT_PALETTE.find((x) => !used.includes(x)) ?? CIRCUIT_PALETTE[used.length % CIRCUIT_PALETTE.length]!;
}
