// Project document, schema v3 (the POC format). Plan coordinates in metres:
// x right, y down, z = height from the floor.
//
// The zod schema is the source of the TS types. It is structural only: types,
// required fields, unique ids and references to existing objects. The
// normative Проверки live elsewhere and never block a save (spec #27, §4.1).
import { z } from 'zod';

export const SCHEMA_VERSION = 3;

export const DeviceTypeSchema = z.enum(['panel', 'box', 'socket', 'switch', 'light']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

export const WallSchema = z.object({
  id: z.string(),
  name: z.string(),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  th: z.number(),
});
export type Wall = z.infer<typeof WallSchema>;

export const DoorSchema = z.object({
  id: z.string(),
  wallId: z.string(),
  /** centre along the wall, 0..1 */
  t: z.number(),
  w: z.number(),
  h: z.number(),
});
export type Door = z.infer<typeof DoorSchema>;

export const RoomSchema = z.object({
  area: z.number().optional(),
  pts: z.array(z.tuple([z.number(), z.number()])),
});
export type Room = z.infer<typeof RoomSchema>;

export const FurnitureSchema = z.object({
  name: z.string(),
  x: z.number(),
  y: z.number(),
  w: z.number(),
  d: z.number(),
  h: z.number(),
  a: z.number().optional(),
});
export type Furniture = z.infer<typeof FurnitureSchema>;

export const DeviceSchema = z.object({
  id: z.string(),
  type: DeviceTypeSchema,
  name: z.string(),
  /** null for ceiling-mounted devices */
  wallId: z.string().nullable(),
  t: z.number().optional(),
  side: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  /** null means on the ceiling */
  z: z.number().nullable(),
});
export type Device = z.infer<typeof DeviceSchema>;

export const CablePointSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), deviceId: z.string() }),
  z.object({ kind: z.literal('wall'), wallId: z.string(), t: z.number(), z: z.number(), side: z.number().optional() }),
  z.object({ kind: z.literal('ceiling'), x: z.number(), y: z.number() }),
]);
export type CablePoint = z.infer<typeof CablePointSchema>;

export const CableSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  color: z.string(),
  points: z.array(CablePointSchema).min(2, 'Кабелът трябва да има поне 2 точки.'),
});
export type Cable = z.infer<typeof CableSchema>;

export const ProjectSchema = z.object({
  v: z.literal(SCHEMA_VERSION),
  name: z.string().default('Нов проект'),
  /** ceiling height, m */
  H: z.number().default(2.6),
  walls: z.array(WallSchema),
  doors: z.array(DoorSchema).default([]),
  rooms: z.array(RoomSchema).default([]),
  furniture: z.array(FurnitureSchema).default([]),
  devices: z.array(DeviceSchema).default([]),
  cables: z.array(CableSchema).default([]),
  seq: z.record(z.string(), z.number()).default({}),
}).superRefine((p, ctx) => {
  // ids are local to the document and unique across all of its collections
  const owner = new Map<string, string>();
  for (const key of ['walls', 'doors', 'devices', 'cables'] as const) {
    p[key].forEach((o, i) => {
      const prev = owner.get(o.id);
      if (prev) ctx.addIssue({ code: 'custom', path: [key, i, 'id'], message: `„${o.id}“ вече е зает от ${prev}.` });
      else owner.set(o.id, `${key}[${i}]`);
    });
  }
  // references point to objects that exist
  const walls = new Set(p.walls.map((w) => w.id));
  const devices = new Set(p.devices.map((d) => d.id));
  const requireRef = (ids: Set<string>, what: string, id: string, path: (string | number)[]) => {
    if (!ids.has(id)) ctx.addIssue({ code: 'custom', path, message: `Няма ${what} „${id}“.` });
  };
  p.doors.forEach((o, i) => requireRef(walls, 'стена', o.wallId, ['doors', i, 'wallId']));
  p.devices.forEach((d, i) => { if (d.wallId !== null) requireRef(walls, 'стена', d.wallId, ['devices', i, 'wallId']); });
  p.cables.forEach((c, i) => c.points.forEach((pt, j) => {
    if (pt.kind === 'wall') requireRef(walls, 'стена', pt.wallId, ['cables', i, 'points', j, 'wallId']);
    else if (pt.kind === 'device') requireRef(devices, 'елемент', pt.deviceId, ['cables', i, 'points', j, 'deviceId']);
  }));
  // a device on a wall sits at `t` along it; one on the ceiling at (x, y)
  p.devices.forEach((d, i) => {
    const needed = d.wallId !== null ? (['t'] as const) : (['x', 'y'] as const);
    for (const k of needed) {
      if (d[k] === undefined) ctx.addIssue({ code: 'custom', path: ['devices', i, k], message: 'Липсва задължително поле.' });
    }
  });
});
export type Project = z.infer<typeof ProjectSchema>;

/** The empty Project: every field at the schema's default. */
export function emptyProject(): Project {
  return ProjectSchema.parse({ v: SCHEMA_VERSION, walls: [] });
}
