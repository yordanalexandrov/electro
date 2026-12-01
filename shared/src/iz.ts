// Допустим ток I_Z на многожилен Кабел (spec #27, §5.2): the reference methods of
// IEC 60364-5-52 and the table of the current-carrying capacity. A Участък from
// where it is laid and whether it is in a тръба gives a method; the method, the
// сечение and the number of loaded conductors give I_Z.

/** Where a Участък от Кабел is laid (§5.2). */
export type LayingPlace = 'plaster' | 'surface' | 'cavity' | 'insulation';
/** The places in words, in the order the select offers them. */
export const LAYING_PLACES: Record<LayingPlace, string> = {
  plaster: 'в мазилка или в стена',
  surface: 'открито по стена или таван',
  cavity: 'в кухина, над изолацията или без изолация',
  insulation: 'в кухина, в изолацията',
};

/** Начин на полагане: a reference method of IEC 60364-5-52 that the app uses for a многожилен Кабел. */
export type LayingMethod = 'A1' | 'A2' | 'B2' | 'C';

/**
 * Начин на полагане of a многожилен Кабел (§5.2), by where it is and whether it is in a тръба.
 * A многожилен Кабел in a тръба is B2, not B1: B1 is for single conductors (IEC 60364-5-52,
 * table B.52.3, items 5 and 60). In the изолация of a кухина it is A2 in a тръба and A1 without
 * (items 2 and 3); above it, or in a кухина without one, B2 either way (items 42 and 47).
 */
export function layingMethod(place: LayingPlace, conduit: boolean): LayingMethod {
  if (place === 'insulation') return conduit ? 'A2' : 'A1';
  if (place === 'cavity') return 'B2';
  return conduit ? 'B2' : 'C';
}

/** Where the numbers of the table come from, as the Обяснение names it. */
export const IZ_SOURCE = 'IEC 60364-5-52, табл. B.52.2 и B.52.4 (PVC, Cu, 30 °C)';
/** The clause of the method of a Участък, as the Обяснение names it. */
export const METHOD_SOURCE = 'IEC 60364-5-52, табл. B.52.3 (начини на полагане)';

/** The сечения of the table, mm². A Кабел has one of them. */
export const SECTIONS = [1.5, 2.5, 4, 6, 10, 16, 25, 35] as const;
export const isSection = (v: number): boolean => (SECTIONS as readonly number[]).includes(v);

/** Loaded conductors: 2 for a single-phase Верига, 3 for a three-phase one. */
export type Loaded = 2 | 3;
/** The loaded conductors of a Кабел with `cores` Жила: L and N up to 3 Жила, L1–L3 from 4. */
export const loadedConductors = (cores: number): Loaded => (cores >= 4 ? 3 : 2);

/** I_Z, A, by loaded conductors and method, in the order of `SECTIONS`. PVC, copper, 30 °C. */
const TABLE: Record<Loaded, Record<LayingMethod, readonly number[]>> = {
  // IEC 60364-5-52, table B.52.2: two loaded conductors
  2: {
    A1: [14.5, 19.5, 26, 34, 46, 61, 80, 99],
    A2: [14, 18.5, 25, 32, 43, 57, 75, 92],
    B2: [16.5, 23, 30, 38, 52, 69, 90, 111],
    C: [19.5, 27, 36, 46, 63, 85, 112, 138],
  },
  // IEC 60364-5-52, table B.52.4: three loaded conductors
  3: {
    A1: [13.5, 18, 24, 31, 42, 56, 73, 89],
    A2: [13, 17.5, 23, 29, 39, 52, 68, 83],
    B2: [15, 20, 27, 34, 46, 62, 80, 99],
    C: [17.5, 24, 32, 41, 57, 76, 96, 119],
  },
};

/** I_Z from the table, A; NaN for a сечение the table does not have. */
export function izFromTable(section: number, loaded: Loaded, method: LayingMethod): number {
  const i = (SECTIONS as readonly number[]).indexOf(section);
  return i < 0 ? NaN : TABLE[loaded][method][i]!;
}
