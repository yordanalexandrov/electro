// Допустим ток I_Z на многожилен Кабел (spec #27, §5.2): the reference methods of
// IEC 60364-5-52 and the table of the current-carrying capacity. A Участък from
// where it is laid and whether it is in a тръба gives a method; the method, the
// сечение give I_Z. The Вериги are single-phase (spec #27, §2), so a Кабел always has 2
// loaded Жила, phase and neutral (§5.2).

import type { LayingPlace } from './project.ts';

/** Where a Участък от Кабел is laid (§5.2), in words. */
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
export const IZ_SOURCE = 'IEC 60364-5-52, табл. B.52.2 (PVC, Cu, 2 натоварени Жила, 30 °C)';
/** The clause of the method of a Участък, as the Обяснение names it. */
export const METHOD_SOURCE = 'IEC 60364-5-52, табл. B.52.3 (начини на полагане)';

/** The сечения of the table, mm². A Кабел has one of them. */
export const SECTIONS = [1.5, 2.5, 4, 6, 10, 16, 25, 35] as const;
export const isSection = (v: number): boolean => (SECTIONS as readonly number[]).includes(v);

/** Loaded Жила: phase and neutral of a single-phase Верига. */
export const LOADED_CORES = 2;

/** I_Z, A, by method, in the order of `SECTIONS`: IEC 60364-5-52, table B.52.2 (PVC, Cu, 2 loaded Жила, 30 °C). */
const TABLE: Record<LayingMethod, readonly number[]> = {
  A1: [14.5, 19.5, 26, 34, 46, 61, 80, 99],
  A2: [14, 18.5, 25, 32, 43, 57, 75, 92],
  B2: [16.5, 23, 30, 38, 52, 69, 90, 111],
  C: [19.5, 27, 36, 46, 63, 85, 112, 138],
};

/** I_Z from the table, A; NaN for a сечение the table does not have. */
export function izFromTable(section: number, method: LayingMethod): number {
  const i = (SECTIONS as readonly number[]).indexOf(section);
  return i < 0 ? NaN : TABLE[method][i]!;
}

/**
 * The outer diameter of a многожилен Кабел, mm, by Жила (2–5) and сечение, in the order of `SECTIONS`:
 * the usual values for NYM-J and СВТ in the makers' catalogues, rounded to 0,5 mm. The app uses it for
 * the outer section of a Кабел through an Отвор (К7).
 */
const OUTER_DIA: Record<2 | 3 | 4 | 5, readonly number[]> = {
  2: [8, 9, 11, 12, 14, 17, 20, 22],
  3: [8.5, 9.5, 11.5, 12.5, 15, 18, 22, 24.5],
  4: [9, 10.5, 12.5, 14, 17, 20, 24, 27],
  5: [10, 11.5, 13.5, 15, 18.5, 22, 27, 30],
};
/** Where the outer diameters come from, as the Обяснение names it. */
export const OUTER_DIA_SOURCE = 'ориентировъчно, по каталозите на производителите за NYM-J и СВТ';
/** The outer diameter of a Кабел, mm; NaN for Жила or a сечение the table does not have. */
export function outerDia(cores: number, section: number): number {
  const row = OUTER_DIA[cores as 2 | 3 | 4 | 5], i = (SECTIONS as readonly number[]).indexOf(section);
  return row && i >= 0 ? row[i]! : NaN;
}

/** The source of the коефициент за групиране. */
export const GROUPING_SOURCE = 'IEC 60364-5-52, табл. B.52.17, ред 1 (снопове във въздуха, по повърхност, вградени или в тръба)';
/** The коефициент за групиране by the number of Вериги side by side: IEC 60364-5-52, table B.52.17, item 1. */
const GROUPING: readonly (readonly [number, number])[] = [[1, 1], [2, 0.8], [3, 0.7], [4, 0.65], [5, 0.6], [6, 0.57], [7, 0.54], [8, 0.52], [9, 0.5], [12, 0.45], [16, 0.41], [20, 0.38]];
/** The коефициент за групиране of `n` Вериги in one трасе; between two rows of the table, the one for more Вериги. */
export function groupingFactor(n: number): number {
  return (GROUPING.find(([k]) => k >= n) ?? GROUPING[GROUPING.length - 1]!)[1];
}
