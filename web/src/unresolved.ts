// Нерешени стойности (spec #27, §11): the fields that may be left for later, their possibilities
// and note, how a possibility reads, and resolving one. The field keeps its last value, which the
// app shows and computes with; the Проверки go through the possibilities (validate.ts). Pure
// functions of the Project.
import { BREAKER_FIELDS, isSection, mm2, num, type Derivation, type Derived, type Appliance, type Breaker, type Cable, type Project, type Unresolved } from '@electro/shared';
import { applianceEndpoint } from './appliances.ts';
import { breakerById, circuitById, circuitDevices, deviceCircuits } from './circuits.ts';
import { devById } from './geometry.ts';
import { setSection } from './constants.ts';
import type { Selection } from './validate.ts';

/** At most how many combinations of possibilities the Проверки go through (§11 т. 2). Values past it are not checked. */
export const MAX_COMBINATIONS = 64;

/** A field that may be a Нерешена стойност (§11 т. 1): I_n, характеристика, I_Δn, сечение, брой Жила, мощност. */
export type UnresolvedField = 'In' | 'curve' | 'idn' | 'section' | 'cores' | 'power';
/** What keeps the field: an Апарат, a Кабел or a Уред. */
export type UnresolvedOwner = 'breaker' | 'cable' | 'appliance';
/** One Нерешена стойност: the field `field` of the object `id`. */
export interface UnresolvedRef { owner: UnresolvedOwner; id: string; field: UnresolvedField }
export type UnresolvedValue = UnresolvedRef & Unresolved;
type Value = number | string;

interface FieldDef {
  owner: UnresolvedOwner;
  /** the field in words, as „не може да се провери: нерешено <поле>“ names it */
  label: string;
  /**
   * The Проверки that read the field. Without possibilities they are not run for the objects the
   * value reaches (§11 т. 3); a new Проверка that reads the field goes in here.
   */
  checks: readonly string[];
  /** a possibility as the button and the Проверка name it: „B16“, „2,5 mm²“ */
  text: (v: Value, P: Project, id: string) => string;
  /** a possibility typed in by hand for the object `id`; null for one the field cannot have */
  parse: (s: string, P: Project, id: string) => Value | null;
}

const number = (s: string): number => parseFloat(s.replace(',', '.').replace(/^[^\d.]+/, ''));
const positive = (s: string): number | null => { const v = number(s); return v > 0 ? v : null; };

export const UNRESOLVED_FIELDS: Record<UnresolvedField, FieldDef> = {
  In: {
    owner: 'breaker', label: 'I_n', checks: ['В2', 'В3', 'В10а', 'В10г'],
    // an автомат or an RCBO reads with its характеристика, B16, unless that is unresolved too
    text: (v, P, id) => { const b = breakerById(P, id); return b && (b.kind === 'mcb' || b.kind === 'rcbo') && !b.unresolved?.curve ? `${b.curve}${v}` : `${v} A`; },
    // „B16“ only on an Апарат with характеристика B: the характеристика is a field of its own
    parse: (s, P, id) => { const m = /^\s*([A-Za-z])?/.exec(s)!, b = breakerById(P, id); return !m[1] || (m[1].toUpperCase() === b?.curve && !b.unresolved?.curve) ? positive(s) : null; },
  },
  curve: { owner: 'breaker', label: 'характеристика', checks: [], text: (v) => String(v), parse: (s) => { const v = s.trim().toUpperCase(); return v === 'B' || v === 'C' ? v : null; } },
  idn: { owner: 'breaker', label: 'I_Δn', checks: ['В4', 'В5', 'В7', 'В10б'], text: (v) => `${v} mA`, parse: positive },
  section: {
    owner: 'cable', label: 'сечение', checks: ['В1', 'В2', 'В8', 'В10а', 'К7'], text: (v) => mm2(Number(v)),
    parse: (s) => { const v = number(s); return isSection(v) ? v : null; },
  },
  cores: { owner: 'cable', label: 'брой Жила', checks: ['В10а', 'К7'], text: (v) => `${v} Жила`, parse: (s) => { const v = number(s); return Number.isInteger(v) && v >= 2 && v <= 5 ? v : null; } },
  power: {
    owner: 'appliance', label: 'мощност', checks: ['В1', 'В2', 'В3', 'В5', 'В7', 'В9', 'Л6', 'Л19'], text: (v) => `${num(Number(v), 0)} W`,
    parse: (s) => { const v = number(s); return v >= 0 ? v : null; },
  },
};

/** The fields of an owner, in the order the panel shows them. */
export const FIELDS_OF: Record<UnresolvedOwner, UnresolvedField[]> = { breaker: ['In', 'curve', 'idn'], cable: ['section', 'cores'], appliance: ['power'] };

type Holder = { unresolved?: Partial<Record<UnresolvedField, Unresolved>> } & Record<string, unknown>;
function holder(P: Project, owner: UnresolvedOwner, id: string): Holder | undefined {
  const list: (Breaker | Cable | Appliance)[] = owner === 'breaker' ? P.breakers : owner === 'cable' ? P.cables : P.appliances;
  return list.find((o) => o.id === id) as Holder | undefined;
}

/** Every Нерешена стойност of the Project: the Апарати, then the Кабели, then the Уреди. */
export function unresolvedValues(P: Project): UnresolvedValue[] {
  const out: UnresolvedValue[] = [];
  const add = (owner: UnresolvedOwner, list: { id: string }[]) => {
    for (const o of list) for (const field of owner === 'breaker' ? BREAKER_FIELDS[(o as Breaker).kind] : FIELDS_OF[owner]) {
      const u = (o as Holder).unresolved?.[field];
      if (u) out.push({ owner, id: o.id, field, options: u.options, note: u.note });
    }
  };
  add('breaker', P.breakers); add('cable', P.cables); add('appliance', P.appliances);
  return out;
}

/** The Нерешена стойност of a field, if it is one. */
export function unresolvedOf(P: Project, owner: UnresolvedOwner, id: string, field: UnresolvedField): Unresolved | undefined {
  return holder(P, owner, id)?.unresolved?.[field];
}

/**
 * Makes the field a Нерешена стойност with `u`, or no longer one with null. The possibilities are
 * kept each once, in the order given; the field keeps its value.
 */
export function setUnresolved(P: Project, ref: UnresolvedRef, u: Unresolved | null): void {
  const h = holder(P, ref.owner, ref.id); if (!h) return;
  if (u) { h.unresolved = { ...h.unresolved, [ref.field]: { options: [...new Set(u.options)], note: u.note.trim() } }; return; }
  if (!h.unresolved) return;
  delete h.unresolved[ref.field];
  if (!Object.keys(h.unresolved).length) delete h.unresolved;
}

/** Resolves the value with `v` (§11 т. 4): the field takes it and is no longer unresolved. */
export function resolveValue(P: Project, ref: UnresolvedRef, v: Value): void {
  const h = holder(P, ref.owner, ref.id); if (!h) return;
  // the сечение as the panel sets it: the colour follows it, unless set by hand
  if (ref.field === 'section') setSection(h as unknown as Cable, Number(v)); else h[ref.field] = v;
  setUnresolved(P, ref, null);
}

/** A possibility in words: „B16“, „2,5 mm²“, „3000 W“. */
export const optionText = (P: Project, ref: UnresolvedRef, v: Value): string => UNRESOLVED_FIELDS[ref.field].text(v, P, ref.id);

/** The possibilities typed in by hand, split at „|“, „,“ or „;“ (a decimal comma between digits stays): those the field cannot have are in `bad`. */
export function parseOptions(P: Project, ref: UnresolvedRef, text: string): { options: Value[]; bad: string[] } {
  const out: { options: Value[]; bad: string[] } = { options: [], bad: [] };
  // „1 500 W“ as `optionText` writes it: a space between digits groups thousands, it does not split
  const plain = text.replace(/(\d)[\s\u00a0\u202f](?=\d{3}(?!\d))/g, '$1');
  for (const s of plain.split(/[|;]|,(?!\d)|\s+(?=[A-Za-z]?\d)/).map((x) => x.trim()).filter(Boolean)) {
    const v = UNRESOLVED_FIELDS[ref.field].parse(s, P, ref.id);
    if (v === null) out.bad.push(s); else if (!out.options.includes(v)) out.options.push(v);
  }
  return out;
}

/** The object that keeps the value, as the panel names it: „Апарат Q1“, „Кабел Каб1“, „Уред Бойлер“. */
export function ownerLabel(P: Project, ref: UnresolvedRef): string {
  const h = holder(P, ref.owner, ref.id), name = String(h?.name || ref.id);
  return `${ref.owner === 'breaker' ? 'Апарат' : ref.owner === 'cable' ? 'Кабел' : 'Уред'} ${name}`;
}

/**
 * The Нерешени стойности of one object in words, as the сметка names them (§12 т. 8): „Кабел Каб1: сечение
 * 2,5 mm² | 4 mm² (според пералнята); брой Жила без възможности“; '' when it has none.
 */
export function unresolvedWordsOf(P: Project, owner: UnresolvedOwner, id: string): string {
  const h = holder(P, owner, id);
  if (!h?.unresolved) return '';
  const fields = owner === 'breaker' ? BREAKER_FIELDS[(h as unknown as Breaker).kind] : FIELDS_OF[owner];
  const words = fields.flatMap((field) => {
    const u = h.unresolved![field], ref = { owner, id, field };
    if (!u) return [];
    return [`${UNRESOLVED_FIELDS[field].label} ${u.options.length ? u.options.map((v) => optionText(P, ref, v)).join(' | ') : 'без възможности'}${u.note ? ` (${u.note})` : ''}`];
  });
  return words.length ? `${ownerLabel(P, { owner, id, field: fields[0]! })}: ${words.join('; ')}` : '';
}

/** What a click on the value selects: the Апарат, the Кабел, or the Крайна точка of the Уред (it has no place of its own); null for an unconnected Уред. */
export function unresolvedSel(P: Project, ref: UnresolvedRef): Selection | null {
  if (ref.owner !== 'appliance') return { kind: ref.owner, id: ref.id };
  const ep = applianceEndpoint(P, ref.id);
  return ep ? { kind: 'device', id: ep.deviceId } : null;
}

/**
 * The objects drawn with a yellow dot in 3D, the Plan and the Разгъвка (§11 т. 4): a Кабел with a
 * Нерешена стойност, the Табло of such an Апарат, the Крайна точка of such a Уред.
 */
export function unresolvedDots(P: Project): Set<string> {
  const out = new Set<string>();
  for (const v of unresolvedValues(P)) {
    if (v.owner === 'cable') out.add(v.id);
    else if (v.owner === 'breaker') { const b = breakerById(P, v.id); if (b) out.add(b.panelId); }
    else { const ep = applianceEndpoint(P, v.id); if (ep) out.add(ep.deviceId); }
  }
  return out;
}

/**
 * The objects whose Проверки the value reaches: an Апарат its Вериги; a Кабел itself and its Верига;
 * a Уред its Крайна точка, the Вериги of it with their devices (В9 on each counts the Уред) and their Кабели
 * (the Вид of a Верига changes their minimum).
 */
export function unresolvedReach(P: Project, ref: UnresolvedRef): Set<string> {
  const out = new Set<string>([ref.id]);
  if (ref.owner === 'breaker') { for (const c of P.circuits) if (c.breakerId === ref.id) out.add(c.id); }
  else if (ref.owner === 'cable') { const c = P.cables.find((x) => x.id === ref.id); if (c?.circuitId) out.add(c.circuitId); }
  else {
    const ep = applianceEndpoint(P, ref.id), d = ep && devById(P, ep.deviceId);
    if (d) {
      out.add(d.id);
      // В9 on another device of the Верига counts the power of this Уред too
      for (const c of deviceCircuits(P, d).value) {
        out.add(c.id);
        for (const x of circuitDevices(P, c)) out.add(x.id);
        for (const cab of P.cables) if (circuitById(P, cab.circuitId) === c) out.add(cab.id);
      }
    }
  }
  return out;
}

/** Runs `fn` with the values `refs[i]` set to `values[i]`, then puts the fields back as they were. */
export function withValues<T>(P: Project, refs: readonly UnresolvedRef[], values: readonly Value[], fn: () => T): T {
  const was = refs.map((r) => holder(P, r.owner, r.id)?.[r.field]);
  refs.forEach((r, i) => { const h = holder(P, r.owner, r.id); if (h) h[r.field] = values[i]; });
  try { return fn(); }
  finally { refs.forEach((r, i) => { const h = holder(P, r.owner, r.id); if (h) h[r.field] = was[i]; }); }
}

/** One combination of the possibilities: what it reads as, „B16 с 1,5 mm²“, and what `fn` gave with it. */
export interface Run<T> { label: string; value: T }
/**
 * `fn` over every combination of the possibilities of the Нерешени стойности of `fields` that reach the
 * object `id` (§11 т. 2); one run with no label when none does. null when one of them has no possibilities,
 * or the combinations are more than `MAX_COMBINATIONS`: then nothing can be computed for it.
 */
export function overCombinations<T>(P: Project, id: string, fields: readonly UnresolvedField[], fn: () => T): Run<T>[] | null {
  const vals = unresolvedValues(P).filter((v) => fields.includes(v.field) && unresolvedReach(P, v).has(id));
  if (vals.some((v) => !v.options.length)) return null;
  const n = vals.reduce((s, v) => s * v.options.length, 1);
  if (n > MAX_COMBINATIONS) return null;
  return Array.from({ length: n }, (_, i) => {
    const at = vals.map((v) => { const d = i % v.options.length; i = Math.floor(i / v.options.length); return v.options[d]!; });
    return { label: vals.map((v, j) => optionText(P, v, at[j]!)).join(' с '), value: withValues(P, vals, at, fn) };
  });
}

/** The Нерешени стойности of `fields` that reach `id` and have no possibilities, as „нерешено I_n“. */
export function blockingWords(P: Project, id: string, fields: readonly UnresolvedField[]): string {
  const labels = unresolvedValues(P).filter((v) => fields.includes(v.field) && unresolvedReach(P, v).has(id)).map((v) => UNRESOLVED_FIELDS[v.field].label);
  return 'нерешено ' + [...new Set(labels)].join(', ');
}

/**
 * A computed value with its derivation while Нерешени стойности of `fields` reach `id` (§11): the results of
 * every combination, „0,07 A | 0,11 A“, never the last value of the field. The calc has a line per
 * combination, and an input that differs between them shows each. Without possibilities it is „нерешено“.
 */
export function derivedOver<T>(P: Project, id: string, fields: readonly UnresolvedField[], fn: () => Derived<T>, text: (v: T) => string): { text: string; derivation: Derivation } {
  const runs = overCombinations(P, id, fields, fn);
  if (!runs) {
    const base = fn(), why = blockingWords(P, id, fields);
    return { text: why, derivation: { ...base.derivation, calc: `не може да се изчисли: ${why}` } };
  }
  const first = runs[0]!.value.derivation;
  if (runs.length === 1) return { text: text(runs[0]!.value.value), derivation: first };
  const distinct = (xs: string[]) => [...new Set(xs)].join(' | ');
  return {
    text: distinct(runs.map((r) => text(r.value.value))),
    derivation: {
      ...first,
      calc: runs.map((r) => `${r.label}: ${r.value.derivation.calc}`).join('; '),
      inputs: first.inputs.map((inp, k) => ({ ...inp, value: distinct(runs.map((r) => r.value.derivation.inputs[k]?.value ?? inp.value)) })),
    },
  };
}
