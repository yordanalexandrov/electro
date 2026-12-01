import type { DeviceType } from '@electro/shared';

export const CEIL_EPS = 0.015;
export const GRID = 0.1; // m, plan snap step
export const ZSTEP = 0.05; // m, height snap step
export const WALL_T = 0.12; // m, default wall thickness
/** „Запас за кабел и гофре“: the default of the Project setting (spec #27, §5.1), until settings exist. */
export const CABLE_RESERVE = 0.1;

export type Place = 'wall' | 'any' | 'ceiling';
export interface DeviceKind { label: string; short: string; z: number | null; place: Place }

export const TYPES: Record<DeviceType, DeviceKind> = {
  panel: { label: 'Табло', short: 'Т', z: 1.5, place: 'wall' },
  box: { label: 'Разклонителна кутия', short: 'РК', z: 2.3, place: 'any' },
  socket: { label: 'Контакт', short: 'К', z: 0.3, place: 'wall' },
  switch: { label: 'Ключ', short: 'Кл', z: 1.1, place: 'wall' },
  light: { label: 'Лампа', short: 'Л', z: null, place: 'ceiling' },
};

export interface CableType { id: string; label: string; color: string }
export const CABLE_TYPES: CableType[] = [
  { id: '3x1.5', label: '3×1,5 мм² · осветление', color: '#d98a2b' },
  { id: '3x2.5', label: '3×2,5 мм² · контакти', color: '#2f7fd9' },
  { id: '3x4', label: '3×4 мм² · бойлер / климатик', color: '#8e44c9' },
  { id: '3x6', label: '3×6 мм² · готварска печка', color: '#c23b5b' },
  { id: '5x2.5', label: '5×2,5 мм² · трифазен', color: '#2a9d7b' },
];

export type ToolId = 'select' | 'wall' | DeviceType | 'cable' | 'pan';
export interface Tool { id: ToolId; label: string; key: string; icon: string }
export const TOOLS: Tool[] = [
  { id: 'select', label: 'Избор', key: 'V', icon: 'M6 4l12 8-6 1-3 6z' },
  { id: 'wall', label: 'Стена', key: 'W', icon: 'M4 19V5h16M4 12h8v7' },
  { id: 'panel', label: 'Табло', key: 'T', icon: 'M6 4h12v16H6zM9 8h6M9 12h6M9 16h3' },
  { id: 'box', label: 'Кутия', key: 'B', icon: 'M12 4l8 8-8 8-8-8zM12 8v8M8 12h8' },
  { id: 'socket', label: 'Контакт', key: 'K', icon: 'M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16M9 12h6M12 4v4' },
  { id: 'switch', label: 'Ключ', key: 'S', icon: 'M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16M12 12l6-7' },
  { id: 'light', label: 'Лампа', key: 'L', icon: 'M12 20a8 8 0 1 1 0-16 8 8 0 0 1 0 16M7 7l10 10M17 7L7 17' },
  { id: 'cable', label: 'Кабел', key: 'C', icon: 'M4 18h5l3-12 3 12h5' },
  { id: 'pan', label: 'Ръка', key: 'H', icon: 'M8 13V6a1.5 1.5 0 0 1 3 0v6m0-7a1.5 1.5 0 0 1 3 0v7m0-5a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-3l-3-5a1.5 1.5 0 0 1 2.6-1.5L8 13' },
];

export const isDeviceTool = (t: ToolId): t is DeviceType => t in TYPES;

// The POC kept its Project under this key. It is no longer written; the key stays
// so that the transfer to the server (`poc.ts`) finds the POC's Project.
export const LS_KEY = 'electro.poc.v3';
export const LS_PREF = 'electro.poc.pref';
