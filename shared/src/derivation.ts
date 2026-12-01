// A computed value together with its derivation (ADR 0001, spec #27 §15 т. 3).
// The Обяснение next to a shown value is put together from the derivation, so
// it cannot drift from the computation when a rule changes.

/** Where an input number comes from. */
export interface Source {
  /**
   * `field`: a field of an object in the Project (or its place in the layout);
   * `setting`: a setting of the Project, or its default while it has none;
   * `standard`: a table or clause of a наредба or standard;
   * `calc`: another computed value, which has its own derivation.
   */
  kind: 'field' | 'setting' | 'standard' | 'calc';
  /** what a person reads: „Трасето на Кабел Каб1“, „Наредба № 3, чл. 1234“ */
  label: string;
}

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

/** A number the Bulgarian way: decimal comma, a space between thousands. */
export function num(v: number, digits = 2): string {
  const [int = '0', frac] = (Math.round(v * 10 ** digits) / 10 ** digits).toFixed(digits).split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const grouped = int.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return sign + grouped + (frac ? ',' + frac : '');
}
