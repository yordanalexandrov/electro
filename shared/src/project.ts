// Project document, schema v3 (the POC format). Plan coordinates in metres:
// x right, y down, z = height from the floor.

export const SCHEMA_VERSION = 3;

export type DeviceType = 'panel' | 'box' | 'socket' | 'switch' | 'light';

export interface Wall {
  id: string;
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  th: number;
}

export interface Door {
  id: string;
  wallId: string;
  /** centre along the wall, 0..1 */
  t: number;
  w: number;
  h: number;
}

export interface Room {
  area?: number;
  pts: [number, number][];
}

export interface Furniture {
  name: string;
  x: number;
  y: number;
  w: number;
  d: number;
  h: number;
  a?: number;
}

export interface Device {
  id: string;
  type: DeviceType;
  name: string;
  /** null for ceiling-mounted devices */
  wallId: string | null;
  t?: number;
  side?: number;
  x?: number;
  y?: number;
  /** null means on the ceiling */
  z: number | null;
}

export type CablePoint =
  | { kind: 'device'; deviceId: string }
  | { kind: 'wall'; wallId: string; t: number; z: number; side?: number }
  | { kind: 'ceiling'; x: number; y: number };

export interface Cable {
  id: string;
  name: string;
  type: string;
  color: string;
  points: CablePoint[];
}

export interface Project {
  v: number;
  name: string;
  /** ceiling height, m */
  H: number;
  walls: Wall[];
  doors: Door[];
  rooms: Room[];
  furniture: Furniture[];
  devices: Device[];
  cables: Cable[];
  seq: Record<string, number>;
}

export function emptyProject(): Project {
  return { v: SCHEMA_VERSION, name: 'Нов проект', H: 2.6, walls: [], doors: [], rooms: [], furniture: [], devices: [], cables: [], seq: {} };
}
