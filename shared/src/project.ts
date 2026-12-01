// Project document, schema v6. Plan coordinates in metres:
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

export const SCHEMA_VERSION = 6;

/** Табло, Разклонителна кутия, Рамка, Лампа */
export const DeviceTypeSchema = z.enum(['panel', 'box', 'frame', 'light']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

/** Материал на стена (spec #27, §5): тухла, гипсокартон или стоманобетон. Тухла по подразбиране. */
export const WallMaterialSchema = z.enum(['brick', 'drywall', 'concrete']);
export type WallMaterial = z.infer<typeof WallMaterialSchema>;

export const WallSchema = z.object({
  id: z.string(),
  name: z.string(),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  th: z.number(),
  material: WallMaterialSchema.default('brick'),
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

/** Вид на Стая (spec #27, §5): баня, кухня, коридор, жилищна или друга. */
export const RoomKindSchema = z.enum(['bathroom', 'kitchen', 'corridor', 'living', 'other']);
export type RoomKind = z.infer<typeof RoomKindSchema>;

/**
 * Стая. The polygon comes with the layout; the name and the Вид are the app's
 * own (ADR 0002). A Стая without a Вид (null) counts as „жилищна“ and gives Л7.
 */
export const RoomSchema = z.object({
  id: z.string(),
  name: z.string().default(''),
  kind: RoomKindSchema.nullable().default(null),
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

/** Клавиш of a ключ: it switches one Осветителна група, or none yet. */
export const KeySchema = z.object({
  group: z.string().nullable().default(null),
});
export type Key = z.infer<typeof KeySchema>;

/** Вид на гнездо: шуко с капачета, шуко IP44 или USB. */
export const SocketKindSchema = z.enum(['schuko', 'schuko-ip44', 'usb']);
export type SocketKind = z.infer<typeof SocketKindSchema>;

/** How many places a Рамка can have. */
export const FRAME_SLOTS_MAX = 5;

/** Модул in a Рамка: a гнездо or a ключ with 1 or 2 Клавиша. `size` is the places it takes. */
export const ModuleSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('socket'), size: z.int().min(1).default(1), socket: SocketKindSchema.default('schuko') }),
  z.object({ kind: z.literal('switch'), size: z.int().min(1).default(1), keys: z.array(KeySchema).min(1).max(2) }),
]);
export type Module = z.infer<typeof ModuleSchema>;

/** Where a device is: on a wall at `t` along it, or on the ceiling at (x, y). */
const PlacedSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** null for ceiling-mounted devices */
  wallId: z.string().nullable(),
  t: z.number().optional(),
  side: z.number().optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  /** null means on the ceiling; else the height of the centre from the finished floor */
  z: z.number().nullable(),
});

export const DeviceSchema = z.discriminatedUnion('type', [
  PlacedSchema.extend({ type: z.literal('panel') }),
  PlacedSchema.extend({ type: z.literal('box') }),
  /** Рамка: the point of mounting, with places (1–5) for its Модули. Cables reach the Рамка, not the Модули. */
  PlacedSchema.extend({
    type: z.literal('frame'),
    slots: z.int().min(1).max(FRAME_SLOTS_MAX),
    ip: z.string(),
    /** хоризонтална или вертикална */
    orient: z.enum(['h', 'v']).default('h'),
    modules: z.array(ModuleSchema),
  }),
  /** Лампа, with its power in W */
  PlacedSchema.extend({ type: z.literal('light'), power: z.number().nonnegative() }),
]);
export type Device = z.infer<typeof DeviceSchema>;
export type Frame = Extract<Device, { type: 'frame' }>;

export const CablePointSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), deviceId: z.string() }),
  z.object({ kind: z.literal('wall'), wallId: z.string(), t: z.number(), z: z.number(), side: z.number().optional() }),
  z.object({ kind: z.literal('ceiling'), x: z.number(), y: z.number() }),
  /** in the floor screed (spec #27, §9 т. 3): along the walls, 150 mm from them */
  z.object({ kind: z.literal('floor'), x: z.number(), y: z.number() }),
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

/**
 * Профил на поясите (spec #27, §5.1, §9 т. 3): the belts of Наредба № 3, чл. 1717
 * (`n3`, the default) or the installation zones of DIN 18015-3 (`din`). It sets
 * both the lines a Cable on a wall snaps to and the Проверка of the Трасе.
 */
export const BeltProfileSchema = z.enum(['n3', 'din']);
export type BeltProfile = z.infer<typeof BeltProfileSchema>;

/** Настройки на Проекта (spec #27, §5.1). Every one has a default and an Обяснение. */
export const ProjectSettingsSchema = z.object({
  /** Предупреждения turned off for the whole Project, by the id of the Проверка (§10 т. 3) */
  disabledWarnings: z.array(z.string()).default([]),
  beltProfile: BeltProfileSchema.default('n3'),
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
  settings: ProjectSettingsSchema.default(() => ({ disabledWarnings: [], beltProfile: 'n3' as const })),
  accepted: z.array(AcceptedDeviationSchema).default([]),
}).superRefine((p, ctx) => {
  // ids are local to the document and unique across all of its collections
  const owner = new Map<string, string>();
  const collections = [
    [['layout', 'walls'], p.layout.walls],
    [['layout', 'doors'], p.layout.doors],
    [['layout', 'rooms'], p.layout.rooms],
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
    if (d.type === 'frame') {
      const used = d.modules.reduce((n, m) => n + m.size, 0);
      if (used > d.slots) ctx.addIssue({ code: 'custom', path: ['devices', i, 'modules'], message: `Модулите заемат ${used} места, а Рамката има ${d.slots}.` });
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
