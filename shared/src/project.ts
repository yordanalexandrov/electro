// Project document, schema v5. Plan coordinates in metres:
// x right, y down, z = height from the floor.
//
// The layout (разпределение) is what comes from Sweet Home 3D: walls, doors,
// Стаи and furniture (ADR 0002). The ceiling height `H` goes with it too,
// because it comes from the level in Sweet Home 3D. The devices and cables of
// Част Електро, the name and `seq` sit next to it and refer to it (ADR 0003).
//
// The zod schema is the source of the TS types. It is structural only: types,
// required fields, unique ids and references to existing objects. The
// normative Проверки live elsewhere and never block a save (spec #27, §4.1).
import { z } from 'zod';
import { checkById } from './checks.ts';

export const SCHEMA_VERSION = 5;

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

export const LayoutSchema = z.object({
  /** ceiling height, m */
  H: z.number().default(2.6),
  walls: z.array(WallSchema),
  doors: z.array(DoorSchema).default([]),
  rooms: z.array(RoomSchema).default([]),
  furniture: z.array(FurnitureSchema).default([]),
});
export type Layout = z.infer<typeof LayoutSchema>;

/**
 * Where a Вариант came from: the Project it was duplicated from, with that
 * Project's name and the time, so the link still reads as text after the
 * source is deleted (spec #27, §4.4 т. 5). For information only.
 */
export const OriginSchema = z.object({
  projectId: z.string(),
  name: z.string(),
  /** ISO time of the duplication */
  at: z.string(),
  /** the Версия it was made from; absent when made from the current state */
  versionId: z.string().optional(),
  /** how that Версия was named when the Вариант was made (its name, or its time), so it still reads after the Версия is gone */
  versionName: z.string().optional(),
});
export type Origin = z.infer<typeof OriginSchema>;

/**
 * Прието отклонение (spec #27, §10 т. 2): a Грешка or Предупреждение the user
 * has accepted for one object. A Грешка needs a reason. It lasts while the
 * Проверка still fails for the object; the app drops it once it passes.
 */
export const AcceptedDeviationSchema = z.object({
  /** the id of the Проверка in the catalog: „Л15“ */
  check: z.string(),
  /** the id of the object the Проверка fails for */
  objectId: z.string(),
  reason: z.string().default(''),
});
export type AcceptedDeviation = z.infer<typeof AcceptedDeviationSchema>;

/** Настройки на Проекта (spec #27, §5.1). Every one has a default and an Обяснение. */
export const ProjectSettingsSchema = z.object({
  /** Предупреждения turned off for the whole Project, by the id of the Проверка (§10 т. 3) */
  disabledWarnings: z.array(z.string()).default([]),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

export const ProjectSchema = z.object({
  v: z.literal(SCHEMA_VERSION),
  name: z.string().default('Нов проект'),
  /** set only on a Вариант */
  origin: OriginSchema.optional(),
  layout: LayoutSchema,
  devices: z.array(DeviceSchema).default([]),
  cables: z.array(CableSchema).default([]),
  seq: z.record(z.string(), z.number()).default({}),
  settings: ProjectSettingsSchema.default(() => ({ disabledWarnings: [] })),
  accepted: z.array(AcceptedDeviationSchema).default([]),
}).superRefine((p, ctx) => {
  // ids are local to the document and unique across all of its collections
  const owner = new Map<string, string>();
  const collections = [
    [['layout', 'walls'], p.layout.walls],
    [['layout', 'doors'], p.layout.doors],
    [['devices'], p.devices],
    [['cables'], p.cables],
  ] as const;
  for (const [path, items] of collections) {
    items.forEach((o, i) => {
      const prev = owner.get(o.id);
      if (prev) ctx.addIssue({ code: 'custom', path: [...path, i, 'id'], message: `„${o.id}“ вече е зает от ${prev}.` });
      else owner.set(o.id, `${path.join('.')}[${i}]`);
    });
  }
  // references point to objects that exist
  const walls = new Set(p.layout.walls.map((w) => w.id));
  const devices = new Set(p.devices.map((d) => d.id));
  const requireRef = (ids: Set<string>, what: string, id: string, path: (string | number)[]) => {
    if (!ids.has(id)) ctx.addIssue({ code: 'custom', path, message: `Няма ${what} „${id}“.` });
  };
  p.layout.doors.forEach((o, i) => requireRef(walls, 'стена', o.wallId, ['layout', 'doors', i, 'wallId']));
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
  // a Грешка is accepted only with a reason (§10 т. 2). An id that is not in the
  // catalog, or a Грешка among the turned-off Предупреждения, is not an error of
  // the document: the app leaves them out, so a renamed Проверка never stops a Project.
  p.accepted.forEach((a, i) => {
    if (checkById(a.check)?.level === 'error' && !a.reason.trim()) ctx.addIssue({ code: 'custom', path: ['accepted', i, 'reason'], message: 'Прието отклонение на Грешка иска причина.' });
  });
});
export type Project = z.infer<typeof ProjectSchema>;

/** The empty Project: every field at the schema's default. */
export function emptyProject(): Project {
  return ProjectSchema.parse({ v: SCHEMA_VERSION, layout: { walls: [] } });
}
