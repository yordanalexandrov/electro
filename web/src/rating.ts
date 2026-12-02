// I_Z (spec #27, §5.2, §6 т. 6): the
// Начин на полагане of each Участък, I_Z by the worst Участък, I_Z of a Верига, the condition
// I_B ≤ I_n ≤ I_Z and the минимално сечение. Each shown value comes with its derivation (ADR 0001).
import {
  amps, checkById, unresolvedOr, unresolvedWords, IZ_SOURCE, izFromTable, LAYING_PLACES, layingMethod, LOADED_CORES, METHOD_SOURCE, mm2,
  type Cable, type CableSegment, type Circuit, type Derivation, type Derived, type DerivationInput, type LayingMethod, type Project,
} from '@electro/shared';
import { breakerById, CIRCUIT_KINDS, circuitById, circuitIB, circuitKind, circuitLabel } from './circuits.ts';
import { cableSegments } from './segments.ts';
import { effectiveSegments } from './cavityChecks.ts';
import { optionText } from './unresolved.ts';

const GUIDE = 'tabla-i-verigi';
/** A Участък in words: „в мазилка или в стена, в тръба“. */
const segmentWords = (s: CableSegment) => `${LAYING_PLACES[s.place]}, ${s.conduit ? 'в тръба' : 'без тръба'}`;

/**
 * I_Z на Кабел (§5.2): by the worst Участък. Each Участък gets its Начин на полагане from where it
 * is and whether it is in a тръба; the table of IEC 60364-5-52 gives I_Z for the сечение and 2 loaded Жила.
 * `segs` are the Участъци as laid: `effectiveSegments`, where a cavity comes from the Конструкция.
 */
export function cableIZ(c: Cable, segs: CableSegment[] = cableSegments(c)): Derived<number> {
  // the Участъци by what they are, in the order they first come
  const groups = new Map<string, { seg: CableSegment; method: LayingMethod; at: number[] }>();
  segs.forEach((s, i) => {
    const key = `${s.place} ${s.conduit}`, g = groups.get(key);
    if (g) g.at.push(i + 1); else groups.set(key, { seg: s, method: layingMethod(s.place, s.conduit), at: [i + 1] });
  });
  const methods = [...new Set([...groups.values()].map((g) => g.method))];
  const iz = new Map(methods.map((m) => [m, izFromTable(c.section, m)]));
  const value = Math.min(...iz.values());
  const terms = methods.map((m) => `${m} → ${amps(iz.get(m)!)}`);
  return {
    value,
    derivation: {
      what: 'I_Z на Кабел ' + c.name,
      formula: 'I_Z = най-малкото по Участъците от таблицата (сечение, натоварени Жила, начин на полагане)',
      calc: `I_Z = ${terms.length > 1 ? `min(${terms.join('; ')})` : terms[0]} = ${amps(value)}`,
      inputs: [
        { name: 'Сечение', value: unresolvedOr(c.unresolved?.section, c.section, mm2), source: { kind: 'field', label: `Сечението на Кабел ${c.name}${unresolvedWords(c.unresolved?.section, mm2)}` } },
        { name: 'Натоварени Жила', value: String(LOADED_CORES), source: { kind: 'standard', label: 'Фаза и нула: Веригите са еднофазни' } },
        ...[...groups.values()].map((g): DerivationInput => ({
          name: (g.at.length > 1 ? 'Участъци ' : 'Участък ') + g.at.join(', '),
          value: `${segmentWords(g.seg)} → ${g.method}`,
          source: { kind: 'field', label: `Къде е положен и дали е в тръба; начинът по ${METHOD_SOURCE}` },
        })),
        { name: 'Таблица', value: `${mm2(c.section)}, ${LOADED_CORES} натоварени Жила: ${methods.map((m) => `${m} ${amps(iz.get(m)!)}`).join(', ')}`, source: { kind: 'standard', label: IZ_SOURCE } },
      ],
      guide: GUIDE + '#i_z',
    },
  };
}

/** The Cables of the Верига. */
const circuitCables = (P: Project, circ: Circuit) => P.cables.filter((c) => c.circuitId === circ.id);

/** I_Z на Верига: the least I_Z of its Cables; null for a Верига without Cables. */
export function circuitIZ(P: Project, circ: Circuit): Derived<number> | null {
  const list = circuitCables(P, circ).map((c) => ({ c, iz: cableIZ(c, effectiveSegments(P, c)) }));
  if (!list.length) return null;
  const value = Math.min(...list.map((x) => x.iz.value));
  const terms = list.map((x) => `${x.c.name} ${amps(x.iz.value)}`);
  return {
    value,
    derivation: {
      what: 'I_Z на Верига ' + circuitLabel(P, circ),
      formula: 'I_Z на Веригата = най-малкото I_Z на Кабелите ѝ',
      calc: `I_Z = ${terms.length > 1 ? `min(${terms.join('; ')})` : terms[0]} = ${amps(value)}`,
      inputs: list.map((x): DerivationInput => ({ name: x.c.name, value: amps(x.iz.value), source: { kind: 'calc', label: 'I_Z на Кабел ' + x.c.name } })),
      guide: GUIDE + '#i_z',
    },
  };
}

/** The condition I_B ≤ I_n ≤ I_Z of a Верига (§6 т. 6, В2), with what breaks it; I_Z null without Cables. */
export interface Protection { IB: number; In: number; IZ: number | null; holds: boolean; detail: string; derivation: Derivation }
export function protection(P: Project, circ: Circuit): Protection {
  const b = breakerById(P, circ.breakerId), iz = circuitIZ(P, circ);
  const IB = circuitIB(P, circ).value, In = b?.In ?? 0, IZ = iz?.value ?? null;
  const broken = [
    IB > In ? `I_B ${amps(IB)} > I_n ${amps(In)}` : '',
    IZ !== null && In > IZ ? `I_n ${amps(In)} > I_Z ${amps(IZ)}` : '',
  ].filter(Boolean);
  const holds = !broken.length;
  return {
    IB, In, IZ, holds, detail: broken.join('; '),
    derivation: {
      what: 'I_B ≤ I_n ≤ I_Z на Верига ' + circuitLabel(P, circ),
      formula: 'I_B ≤ I_n ≤ I_Z; I_2 ≤ 1,45·I_Z следва от I_n ≤ I_Z, защото при автомат I_2 = 1,45·I_n',
      calc: `${amps(IB)} ≤ ${amps(In)}${IZ === null ? '' : ` ≤ ${amps(IZ)}`} → ${holds ? 'изпълнено' : 'не е изпълнено: ' + broken.join('; ')}`,
      inputs: [
        { name: 'I_B', value: amps(IB), source: { kind: 'calc', label: 'I_B на Веригата' } },
        { name: 'I_n', value: b ? unresolvedOr(b.unresolved?.In, In, amps) : amps(In), source: { kind: 'field', label: `I_n на Апарат ${b?.name || '?'}${b ? unresolvedWords(b.unresolved?.In, (v) => optionText(P, { owner: 'breaker', id: b.id, field: 'In' }, v)) : ''}` } },
        { name: 'I_Z', value: IZ === null ? 'няма' : amps(IZ), source: { kind: 'calc', label: IZ === null ? 'Веригата няма Кабели' : 'I_Z на Веригата' } },
        { name: 'Условие', value: 'I_B ≤ I_n ≤ I_Z', source: { kind: 'standard', label: 'Наредба № 1/2010, Прил. 3, т. 3.1' } },
      ],
      guide: GUIDE + '#защита',
    },
  };
}

/** Минимално сечение (В1): 2,5 mm² on a контактна Верига, 1,5 mm² else; the source is the one of В1 in the catalog. */
export function minSection(P: Project, c: Cable): Derived<number> {
  const circ = circuitById(P, c.circuitId), kind = circ ? circuitKind(P, circ).value : null;
  const value = kind === 'socket' ? 2.5 : 1.5;
  const kindWords = kind ? CIRCUIT_KINDS[kind] : circ ? 'без консуматори' : 'без Верига';
  const source = checkById('В1')!.source;
  return {
    value,
    derivation: {
      what: 'Минимално сечение на Кабел ' + c.name,
      formula: 'контактна Верига → 2,5 mm²; иначе 1,5 mm²',
      calc: `${kindWords} → ${mm2(value)}`,
      inputs: [
        { name: 'Вид на Верига', value: kindWords, source: { kind: 'calc', label: circ ? 'Вид на Веригата на Кабела' : 'Кабелът е без Верига' } },
        { name: 'Минимум', value: '1,5 mm²; 2,5 mm² за контакти', source: { kind: 'standard', label: [source.doc, source.clause].filter(Boolean).join(', ') } },
      ],
      guide: GUIDE + '#минимално-сечение',
    },
  };
}

/**
 * The hint for a Cable wrapped in the изолация (§5.2): only for a Cable with a Участък in it. IEC has no
 * factor for it; BS 7671 (рег. 523.9) gives 0,5 × I_Z at method C for 0,5 m and more wrapped.
 */
export function wrappedHint(c: Cable, segs: CableSegment[] = cableSegments(c)): string | null {
  if (!segs.some((s) => s.place === 'insulation')) return null;
  const c0 = izFromTable(c.section, 'C');
  return `Ако Кабелът е изцяло обвит в изолацията на поне 0,5 m, BS 7671 (рег. 523.9) дава 0,5 × I_Z при метод C = 0,5 × ${amps(c0)} = ${amps(c0 / 2)}. Това е само подсказка: Проверката В2 ползва I_Z по IEC.`;
}
