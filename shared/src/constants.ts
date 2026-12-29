import { mm2, type Cable, type DeviceType, type LampKind, type RoomKind, type WallMaterial } from './index.ts';

export const CEIL_EPS = 0.015;
export const GRID = 0.1; // m, plan snap step
export const ZSTEP = 0.05; // m, height snap step
export const WALL_T = 0.12; // m, default wall thickness

export type Place = 'wall' | 'any' | 'ceiling';
export interface DeviceKind { label: string; short: string; z: number | null; place: Place }

/**
 * The kinds of device and their default heights (§7 т. 2), to the centre from the
 * finished floor; null is on the ceiling. A Рамка takes its height from its template
 * (`frames.ts`), and a кутия on a wall goes in the пояс under the ceiling (`TOP_BAND`).
 */
export const TYPES: Record<DeviceType, DeviceKind> = {
  panel: { label: 'Табло', short: 'Т', z: 1.5, place: 'wall' },
  box: { label: 'Разклонителна кутия', short: 'РК', z: null, place: 'any' },
  frame: { label: 'Рамка', short: 'Р', z: 0.3, place: 'wall' },
  light: { label: 'Лампа', short: 'Л', z: null, place: 'ceiling' },
  /** its height comes from the template of its Уред (`appliances.ts`); 110 cm without one */
  outlet: { label: 'Извод за кабел', short: 'И', z: 1.1, place: 'any' },
};
/**
 * The видове лампи, in the order they are offered: how each is called, on a button too, and the setting of the Project with the
 * power a new one gets, W, and W/m of a ЛЕД лента.
 */
export const LAMP_KINDS: Record<LampKind, { label: string; button: string; power: 'lampPower' | 'downlightPower' | 'stripPower'; setting: string }> = {
  pendant: { label: 'Пендел', button: 'Пендел', power: 'lampPower', setting: 'Мощност на лампа' },
  downlight: { label: 'Луна', button: 'Луна', power: 'downlightPower', setting: 'Мощност на луна' },
  profile: { label: 'ЛЕД лента в Профил', button: 'ЛЕД в профил', power: 'stripPower', setting: 'Мощност на ЛЕД лента' },
  niche: { label: 'ЛЕД лента в Ниша', button: 'ЛЕД в ниша', power: 'stripPower', setting: 'Мощност на ЛЕД лента' },
};
/** The IP to choose from for a Рамка, a лампа and a Извод за кабел (§7 т. 2). */
export const IP_CHOICES = ['IP20', 'IP44'] as const;
/**
 * The пояс 20 cm under the ceiling (Н3 чл. 1717), m: where a кутия on a wall goes,
 * and where a Cable drawn along a wall in the Плана runs.
 */
export const TOP_BAND = 0.2;

/** Вид на Стая in words, in the order the select offers them. */
export const ROOM_KINDS: Record<RoomKind, string> = { bathroom: 'баня', kitchen: 'кухня', corridor: 'коридор', living: 'жилищна', other: 'друга' };
/** Материал на стена in words. */
export const WALL_MATERIALS: Record<WallMaterial, string> = { brick: 'тухла', drywall: 'гипсокартон', concrete: 'стоманобетон' };

/** The colour of a сечение, mm², on the Plan „по сечение“ and of a new Cable; grey for one not here. */
export const SECTION_COLOURS: Record<number, string> = {
  1.5: '#d98a2b', 2.5: '#2f7fd9', 4: '#8e44c9', 6: '#c23b5b', 10: '#2a9d7b', 16: '#6b8e23', 25: '#8b5a2b', 35: '#555555',
};
export const sectionColour = (section: number): string => SECTION_COLOURS[section] ?? '#888888';
/** Sets the сечение of a Cable; its colour follows the сечение, unless it was set by hand. */
export function setSection(c: Cable, section: number): void {
  const was = sectionColour(c.section);
  c.section = section;
  if (c.color === was) c.color = sectionColour(section);
}
/** How a Cable reads by what it is: „СВТ 3×2,5 mm²“. */
export const cableTypeLabel = (c: { kind: string; cores: number; section: number }): string => `${c.kind} ${c.cores}×${mm2(c.section)}`;
