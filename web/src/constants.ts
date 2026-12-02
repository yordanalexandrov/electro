import { mm2, type Cable, type DeviceType, type RoomKind, type WallMaterial } from '@electro/shared';

export const CEIL_EPS = 0.015;
export const GRID = 0.1; // m, plan snap step
export const ZSTEP = 0.05; // m, height snap step
export const WALL_T = 0.12; // m, default wall thickness
/** „Запас за кабел и гофре“: the default of the Project setting (spec #27, §5.1), until settings exist. */
export const CABLE_RESERVE = 0.1;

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

/** The kinds of Cable the tool „Кабел“ draws: Жила and сечение, with what they are usually for. */
export interface CableType { id: string; label: string; cores: number; section: number }
export const CABLE_TYPES: CableType[] = [
  { id: '3x1.5', label: '3×1,5 mm² · осветление', cores: 3, section: 1.5 },
  { id: '3x2.5', label: '3×2,5 mm² · контакти', cores: 3, section: 2.5 },
  { id: '3x4', label: '3×4 mm² · бойлер / климатик', cores: 3, section: 4 },
  { id: '3x6', label: '3×6 mm² · готварска печка', cores: 3, section: 6 },
  { id: '5x2.5', label: '5×2,5 mm² · трифазен', cores: 5, section: 2.5 },
];
/** The kind of Cable the tool „Кабел“ draws now: the one picked in the bar, the first one else. */
export const cableType = (id: string): CableType => CABLE_TYPES.find((t) => t.id === id) ?? CABLE_TYPES[0]!;

/** The tools of the Конструкция (§8 т. 2): Греда, Колона, Окачен таван, Обшивка, Забранена зона, Отвор and Материал. */
export type StructureTool = 'beam' | 'column' | 'ceiling' | 'lining' | 'zone' | 'hole' | 'material';
export type ToolId = 'select' | 'wall' | DeviceType | 'cable' | 'pan' | StructureTool;
export interface Tool { id: ToolId; label: string; key: string; icon: string }
/** The tools on the rail in „Конструкция“; the keys are their own while it is on. */
export const STRUCTURE_TOOLS: Tool[] = [
  { id: 'select', label: 'Избор', key: 'V', icon: 'M6 4l12 8-6 1-3 6z' },
  { id: 'beam', label: 'Греда', key: 'B', icon: 'M3 8h18v5H3zM3 13l3-5M9 13l3-5M15 13l3-5' },
  { id: 'column', label: 'Колона', key: 'K', icon: 'M8 3h8v18H8zM8 8l8 4M8 14l8 4' },
  { id: 'ceiling', label: 'Окачен таван', key: 'T', icon: 'M3 5h18M5 5v4M19 5v4M3 9h18M8 12l-1 3M12 12v3M16 12l1 3' },
  { id: 'lining', label: 'Обшивка', key: 'L', icon: 'M5 3v18M9 3v18M9 6h3M9 12h3M9 18h3M15 3v18' },
  { id: 'zone', label: 'Забранена зона', key: 'Y', icon: 'M4 4h16v16H4zM4 12l8-8M4 20L20 4M12 20l8-8' },
  { id: 'hole', label: 'Отвор', key: 'D', icon: 'M4 6h16v12H4zM12 9a3 3 0 1 0 0 6 3 3 0 1 0 0-6' },
  { id: 'material', label: 'Материал', key: 'M', icon: 'M4 20h16M6 20V8h4v12M14 20V4h4v16' },
  { id: 'pan', label: 'Ръка', key: 'H', icon: 'M8 13V6a1.5 1.5 0 0 1 3 0v6m0-7a1.5 1.5 0 0 1 3 0v7m0-5a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-3-5a1.5 1.5 0 0 1 2.6-1.5L8 13' },
];
export const isStructureTool = (t: ToolId): t is StructureTool => STRUCTURE_TOOLS.some((o) => o.id === t && t !== 'select' && t !== 'pan');
export const TOOLS: Tool[] = [
  { id: 'select', label: 'Избор', key: 'V', icon: 'M6 4l12 8-6 1-3 6z' },
  { id: 'wall', label: 'Стена', key: 'W', icon: 'M4 19V5h16M4 12h8v7' },
  { id: 'panel', label: 'Табло', key: 'T', icon: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3' },
  { id: 'box', label: 'Кутия', key: 'B', icon: 'M12 4l8 8-8 8-8-8zM12 8v8M8 12h8' },
  { id: 'frame', label: 'Рамка', key: 'R', icon: 'M3 7h18v10H3zM8.5 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M15 15l2-6' },
  { id: 'light', label: 'Лампа', key: 'L', icon: 'M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16M7 7l10 10M17 7L7 17' },
  { id: 'outlet', label: 'Извод', key: 'I', icon: 'M5 6h8v12H5zM13 12h6M17 9l3 3-3 3' },
  { id: 'cable', label: 'Кабел', key: 'C', icon: 'M4 18h5l3-12 3 12h5' },
  { id: 'pan', label: 'Ръка', key: 'H', icon: 'M8 13V6a1.5 1.5 0 0 1 3 0v6m0-7a1.5 1.5 0 0 1 3 0v7m0-5a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-3-5a1.5 1.5 0 0 1 2.6-1.5L8 13' },
];

export const isDeviceTool = (t: ToolId): t is DeviceType => t in TYPES;

// The POC kept its Project under this key. It is no longer written; the key stays
// so that the transfer to the server (`poc.ts`) finds the POC's Project.
export const LS_KEY = 'electro.poc.v3';
export const LS_PREF = 'electro.poc.pref';
