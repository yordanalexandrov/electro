// A computed value together with its derivation (ADR 0001, spec #27 §15 т. 3).
// The Обяснение next to a shown value is put together from the derivation, so
// it cannot drift from the computation when a rule changes.

/** Where an input number comes from. */
export interface Source {
  /**
   * `field`: a field of an object in the Project (or its place in the layout);
   * `setting`: a setting of the Project, or its default while it has none;
   * `standard`: a table or clause of a наредба or standard;
   * `rule`: a rule of the app itself, which no наредба or standard asks for;
   * `calc`: another computed value, which has its own derivation.
   */
  kind: 'field' | 'setting' | 'standard' | 'rule' | 'calc';
  /** what a person reads: „Трасето на Кабел Каб1“, „Наредба № 3, чл. 1234“ */
  label: string;
}

/** The kind of a source in words, as the Обяснение writes it before the label. */
export const SOURCE_KINDS: Record<Source['kind'], string> = { field: 'поле', setting: 'настройка', standard: 'стандарт', rule: 'правило на приложението', calc: 'изчислено' };

/** One input number of a computation. */
export interface DerivationInput {
  name: string;
  /** the number as shown, with its unit */
  value: string;
  source: Source;
}

export interface Derivation {
  /** what is computed, as a person names it: „Дължина на Кабел“ */
  what: string;
  /** the rule in words and symbols: „L = Σ (хоризонтално + вертикално) по отсечките на Трасето“ */
  formula: string;
  /** the rule with the current numbers and the result: „L = 1,10 + 2,00 = 3,10 m“ */
  calc: string;
  inputs: DerivationInput[];
  /** the place in the Ръководство that tells more: `article#anchor` */
  guide: string;
}

/** A value shown to the user, with the derivation its Обяснение is made from. */
export interface Derived<T> {
  value: T;
  derivation: Derivation;
}

/** A current the Bulgarian way, up to two decimals and without trailing zeros: „23 A“, „19,5 A“, „0,33 A“. */
export const amps = (v: number): string => num(v).replace(/,?0+$/, '') + ' A';
/** A сечение the Bulgarian way: „2,5 mm²“, „4 mm²“. */
export const mm2 = (v: number): string => num(v).replace(/,?0+$/, '') + ' mm²';

/** A number the Bulgarian way: decimal comma, a space between thousands. */
export function num(v: number, digits = 2): string {
  const [int = '0', frac] = (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const grouped = int.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return sign + grouped + (frac ? ',' + frac : '');
}

/**
 * What an Обяснение adds to the source of a field that is a Нерешена стойност: its possibilities, each
 * as `text` writes it, and its note: „; нерешено: B10 | B16 (според доставчика)“; '' without one.
 */
export function unresolvedWords<T>(u: { options: T[]; note: string } | undefined, text: (v: T) => string): string {
  if (!u) return '';
  return `; нерешено: ${u.options.length ? u.options.map(text).join(' | ') : 'без възможности'}${u.note ? ` (${u.note})` : ''}`;
}

/**
 * A field as it is shown while it may be a Нерешена стойност (§11): its possibilities, „B10 | B16“, or
 * „нерешено“ without any; its value, as `text` writes it, once it is resolved.
 */
export function unresolvedOr<T>(u: { options: T[]; note: string } | undefined, value: T, text: (v: T) => string): string {
  if (!u) return text(value);
  return u.options.length ? u.options.map(text).join(' | ') : 'нерешено';
}
