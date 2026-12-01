// Участъци от Кабел и I_Z (spec #27, §5.2, §6 т. 6): where each Участък is laid, the
// Начин на полагане, I_Z by the worst Участък, I_Z of a Верига, the condition
// I_B ≤ I_n ≤ I_Z and the минимално сечение. Each shown value comes with its derivation (ADR 0001).
import {
  IZ_SOURCE, izFromTable, LAYING_PLACES, layingMethod, loadedConductors, METHOD_SOURCE, num,
  type Cable, type CablePoint, type CableSegment, type Circuit, type Derived, type DerivationInput, type LayingMethod, type Project,
} from '@electro/shared';
import { breakerById, circuitById, circuitIB, circuitKind } from './circuits.ts';

const GUIDE = 'tabla-i-verigi';
/** A Участък nobody has set: „в мазилка“, in a тръба (§5.2). */
const DEFAULT_SEGMENT: CableSegment = { place: 'plaster', conduit: true };

/** The Участъци of the Cable, one between every two points: a missing one is the default, those past the last point are left out. */
export function cableSegments(c: Cable): CableSegment[] {
  return Array.from({ length: Math.max(0, c.points.length - 1) }, (_, i) => c.segments[i] ?? { ...DEFAULT_SEGMENT });
}

/** Changes the Участък `i` of the Cable, filling the ones before it. */
export function setSegment(c: Cable, i: number, patch: Partial<CableSegment>): void {
  const segs = cableSegments(c);
  if (!segs[i]) return;
  segs[i] = { ...segs[i], ...patch };
  c.segments = segs;
}

/** Turns the Cable over: its points and its Участъци. */
export function reversePoints(c: Cable): void {
  c.segments = cableSegments(c).reverse();
  c.points.reverse();
}

/**
 * Keeps only the points of the Cable that `keep` says. When an inner point goes, the Участък before it
 * runs on to the next point; when an end goes, so does its Участък.
 */
export function dropPoints(c: Cable, keep: (p: CablePoint) => boolean): void {
  const segs = cableSegments(c), points: CablePoint[] = [], out: CableSegment[] = [];
  // the Участък that started at the last kept point
  let from: CableSegment | undefined;
  c.points.forEach((p, i) => {
    if (!keep(p)) return;
    if (points.length) out.push(from ?? { ...DEFAULT_SEGMENT });
    points.push(p);
    from = segs[i];
  });
  c.points = points; c.segments = out;
}

/** A Участък in words: „в мазилка или в стена, в тръба“. */
const segmentWords = (s: CableSegment) => `${LAYING_PLACES[s.place]}, ${s.conduit ? 'в тръба' : 'без тръба'}`;
const amps = (v: number) => num(v, 1).replace(/,0$/, '') + ' A';

/**
 * I_Z на Кабел (§5.2): by the worst Участък. Each Участък gets its Начин на полагане from where it
 * is and whether it is in a тръба; the table of IEC 60364-5-52 gives I_Z for the сечение and the loaded conductors.
 */
export function cableIZ(c: Cable): Derived<number> {
  const loaded = loadedConductors(c.cores);
  // the Участъци by what they are, in the order they first come
  const groups = new Map<string, { seg: CableSegment; method: LayingMethod; at: number[] }>();
  cableSegments(c).forEach((s, i) => {
    const key = `${s.place} ${s.conduit}`, g = groups.get(key);
    if (g) g.at.push(i + 1); else groups.set(key, { seg: s, method: layingMethod(s.place, s.conduit), at: [i + 1] });
  });
  const methods = [...new Set([...groups.values()].map((g) => g.method))];
  const iz = new Map(methods.map((m) => [m, izFromTable(c.section, loaded, m)]));
  const value = Math.min(...iz.values());
  const terms = methods.map((m) => `${m} → ${amps(iz.get(m)!)}`);
  return {
    value,
    derivation: {
      what: 'I_Z на Кабел ' + c.name,
      formula: 'I_Z = най-малкото по Участъците от таблицата (сечение, натоварени проводника, начин на полагане)',
      calc: `I_Z = ${terms.length > 1 ? `min(${terms.join('; ')})` : terms[0]} = ${num(value)} A`,
      inputs: [
        { name: 'Сечение', value: num(c.section, 1).replace(/,0$/, '') + ' mm²', source: { kind: 'field', label: `Сечението на Кабел ${c.name}` } },
        { name: 'Натоварени проводника', value: String(loaded), source: { kind: 'field', label: `${c.cores} Жила: ${loaded === 2 ? 'фаза и нула на еднофазна Верига' : 'три фази на трифазна Верига'}` } },
        ...[...groups.values()].map((g): DerivationInput => ({
          name: (g.at.length > 1 ? 'Участъци ' : 'Участък ') + g.at.join(', '),
          value: `${segmentWords(g.seg)} → ${g.method}`,
          source: { kind: 'field', label: `Къде е положен и дали е в тръба; начинът по ${METHOD_SOURCE}` },
        })),
        { name: 'Таблица', value: `${num(c.section, 1).replace(/,0$/, '')} mm², ${loaded} проводника: ${methods.map((m) => `${m} ${amps(iz.get(m)!)}`).join(', ')}`, source: { kind: 'standard', label: IZ_SOURCE } },
      ],
      guide: GUIDE + '#i_z',
    },
  };
}

/** The Cables of the Верига. */
const circuitCables = (P: Project, circ: Circuit) => P.cables.filter((c) => c.circuitId === circ.id);

/** I_Z на Верига: the least I_Z of its Cables; null for a Верига without Cables. */
export function circuitIZ(P: Project, circ: Circuit): Derived<number> | null {
  const list = circuitCables(P, circ).map((c) => ({ c, iz: cableIZ(c) }));
  if (!list.length) return null;
  const value = Math.min(...list.map((x) => x.iz.value));
  const terms = list.map((x) => `${x.c.name} ${num(x.iz.value)} A`);
  return {
    value,
    derivation: {
      what: 'I_Z на Верига ' + (breakerById(P, circ.breakerId)?.name || circ.id),
      formula: 'I_Z на Веригата = най-малкото I_Z на Кабелите ѝ',
      calc: `I_Z = ${terms.length > 1 ? `min(${terms.join('; ')})` : terms[0]} = ${num(value)} A`,
      inputs: list.map((x): DerivationInput => ({ name: x.c.name, value: num(x.iz.value) + ' A', source: { kind: 'calc', label: 'I_Z на Кабел ' + x.c.name } })),
      guide: GUIDE + '#i_z',
    },
  };
}

/** The condition I_B ≤ I_n ≤ I_Z of a Верига (§6 т. 6, В2), with what breaks it; I_Z null without Cables. */
export interface Protection { IB: number; In: number; IZ: number | null; holds: boolean; detail: string }
export function protection(P: Project, circ: Circuit): Protection {
  const IB = circuitIB(P, circ).value, In = breakerById(P, circ.breakerId)?.In ?? 0, IZ = circuitIZ(P, circ)?.value ?? null;
  const broken = [
    IB > In ? `I_B ${amps(IB)} > I_n ${amps(In)}` : '',
    IZ !== null && In > IZ ? `I_n ${amps(In)} > I_Z ${amps(IZ)}` : '',
  ].filter(Boolean);
  return { IB, In, IZ, holds: !broken.length, detail: broken.join('; ') };
}

/** Минимално сечение (В1): 2,5 mm² on a контактна Верига, 1,5 mm² else (Н1 табл. П5.2, Н3 табл. 69). */
export function minSection(P: Project, c: Cable): Derived<number> {
  const circ = circuitById(P, c.circuitId), kind = circ ? circuitKind(P, circ).value : null;
  const value = kind === 'socket' ? 2.5 : 1.5;
  return {
    value,
    derivation: {
      what: 'Минимално сечение на Кабел ' + c.name,
      formula: 'контактна Верига → 2,5 mm²; иначе 1,5 mm²',
      calc: `${kind === 'socket' ? 'контактна' : kind === 'lighting' ? 'осветителна' : circ ? 'без консуматори' : 'без Верига'} → ${num(value, 1)} mm²`,
      inputs: [
        { name: 'Вид на Верига', value: kind === 'socket' ? 'контактна' : kind === 'lighting' ? 'осветителна' : '—', source: { kind: 'calc', label: circ ? 'Вид на Веригата на Кабела' : 'Кабелът е без Верига' } },
        { name: 'Минимум', value: '1,5 mm²; 2,5 mm² за контакти', source: { kind: 'standard', label: 'Наредба № 1/2010, табл. П5.2; Наредба № 3/2004, табл. 69' } },
      ],
      guide: GUIDE + '#минимално-сечение',
    },
  };
}

/**
 * The hint for a Cable wrapped in the изолация (§5.2): only for a Cable with a Участък in it. IEC has no
 * factor for it; BS 7671 (рег. 523.9) gives 0,5 × I_Z at method C for 0,5 m and more wrapped.
 */
export function wrappedHint(c: Cable): string | null {
  if (!cableSegments(c).some((s) => s.place === 'insulation')) return null;
  const c0 = izFromTable(c.section, loadedConductors(c.cores), 'C');
  return `Ако Кабелът е изцяло обвит в изолацията на поне 0,5 m, BS 7671 (рег. 523.9) дава 0,5 × I_Z при метод C = 0,5 × ${amps(c0)} = ${amps(c0 / 2)}. Това е само подсказка: Проверката В2 ползва I_Z по IEC.`;
}
