// Project document, schema v27. Plan coordinates in metres:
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
import { isSection, SECTIONS } from './iz.ts';

export const SCHEMA_VERSION = 27;

/**
 * Нерешена стойност (spec #27, §11 т. 1): a value of an object left for later on purpose. It keeps a
 * list of possibilities, which may be empty, and a note why it is unresolved („B10 или B16“, „според
 * пералнята“). Only the fields of a closed list can be one: I_n, характеристика and I_Δn of an Апарат,
 * сечение and брой Жила of a Кабел, мощност of a Уред. The field itself keeps its last value, which
 * the app shows and computes with until the value is resolved; the Проверки go through the possibilities.
 */
const unresolved = <T extends z.ZodType>(value: T) => z.object({
  options: z.array(value).default([]),
  note: z.string().default(''),
});
/** A Нерешена стойност of a field whose values are `T`. */
export interface Unresolved<T = number | string> { options: T[]; note: string }

/** Табло, Разклонителна кутия, Рамка, Лампа, Извод за кабел */
export const DeviceTypeSchema = z.enum(['panel', 'box', 'frame', 'light', 'outlet']);
export type DeviceType = z.infer<typeof DeviceTypeSchema>;

/** Вид на Лампа at one point (#188): Пендел, which hangs under the ceiling, or Луна, set in an Окачен таван. */
export const PointLampKindSchema = z.enum(['pendant', 'downlight']);
export type PointLampKind = z.infer<typeof PointLampKindSchema>;
/** Вид на Лампа (#188): one at a point, or a ЛЕД лента in a Профил or in a Ниша, which is a line (ADR 0006). */
export const LampKindSchema = z.enum([...PointLampKindSchema.options, 'profile', 'niche']);
export type LampKind = z.infer<typeof LampKindSchema>;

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
  /** the `id` of the wall in Sweet Home 3D, kept for the Повторен внос (§14 т. 10) */
  sh3dId: z.string().optional(),
});
export type Wall = z.infer<typeof WallSchema>;

/** Врата или прозорец: Sweet Home 3D has one element for both (§14 т. 5). */
export const OpeningKindSchema = z.enum(['door', 'window']);
export type OpeningKind = z.infer<typeof OpeningKindSchema>;

/** A door or a window in a wall: the opening from `z` up to `z + h`. */
export const DoorSchema = z.object({
  id: z.string(),
  wallId: z.string(),
  /** centre along the wall, 0..1 */
  t: z.number(),
  w: z.number(),
  h: z.number(),
  kind: OpeningKindSchema.default('door'),
  /** the bottom of the opening from the floor: 0 for a door, the sill for a window */
  z: z.number().default(0),
  sh3dId: z.string().optional(),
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
  /** „допълнително изравняване на потенциалите“ (spec #27, §5): a баня without it gives Б6 */
  bonding: z.boolean().default(false),
  area: z.number().optional(),
  pts: z.array(z.tuple([z.number(), z.number()])),
  sh3dId: z.string().optional(),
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
  sh3dId: z.string().optional(),
});
export type Furniture = z.infer<typeof FurnitureSchema>;

/**
 * A мебел as a Уред or a refused предложение remembers it (§14 т. 16): its `id` in Sweet Home 3D when the
 * file has one, else its name and where it was, in plan metres.
 */
export const FurnitureRefSchema = z.object({
  name: z.string(),
  x: z.number(),
  y: z.number(),
  sh3dId: z.string().optional(),
});
export type FurnitureRef = z.infer<typeof FurnitureRefSchema>;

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

/** Модул in a Рамка: a гнездо, a ключ with 1 or 2 Клавиша or a LAN розетка. `size` is the places it takes. */
export const ModuleSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('socket'), size: z.int().min(1).default(1), socket: SocketKindSchema.default('schuko'),
    /** the Уред on its own контакт plugged in here (§7 т. 5); absent for none */
    appliance: z.string().optional(),
  }),
  z.object({ kind: z.literal('switch'), size: z.int().min(1).default(1), keys: z.array(KeySchema).min(1).max(2) }),
  /** LAN розетка: слаботокова, so not a контакт 230 V, not a consumer and without a Уред */
  z.object({ kind: z.literal('lan'), size: z.int().min(1).default(1) }),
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

/**
 * Корпус на Табло (spec #27, §5, §6 т. 7): `count` Корпуси side by side, each with `rows` DIN редове of
 * `modules` DIN модули. „2 Корпуса 3×12“ is { count: 2, rows: 3, modules: 12 }.
 */
export const EnclosureSchema = z.object({
  count: z.int().min(1),
  rows: z.int().min(1),
  modules: z.int().min(1),
});
export type Enclosure = z.infer<typeof EnclosureSchema>;
/**
 * The usual sizes of a Корпус, rows × DIN модула на ред, as the catalogues of the makers have them. A Табло
 * without a chosen Корпус takes the smallest that is enough from these, one or two side by side, and Л8
 * offers the smallest that are enough.
 */
export const ENCLOSURE_SIZES: readonly (readonly [rows: number, modules: number])[] = [
  [1, 4], [1, 6], [1, 8], [1, 12], [2, 12], [3, 12], [4, 12], [5, 12], [1, 18], [2, 18], [3, 18], [4, 18],
];
/** „Корпус 3×12“, „2 Корпуса 3×12“: as the view, the properties and the Количествена сметка name it. */
export const enclosureText = (e: Enclosure): string => `${e.count > 1 ? `${e.count} Корпуса` : 'Корпус'} ${e.rows}×${e.modules}`;

export const DeviceSchema = z.discriminatedUnion('type', [
  /**
   * Табло (§5, §6 т. 2): a подтабло has the Верига of another Табло that feeds it (`feed`); a Входно Табло
   * has none, and its захранващ кабел is a field, without a Трасе: its length, m, and its сечение, mm²,
   * absent until entered. Its Корпус (§6 т. 7), absent until one is chosen, is then the
   * smallest usual one its Апарати fit in (shared/src/front.ts). `front` are the
   * ръчни места на Апаратите в Изгледа отпред: the DIN редове, from the top and from the first Корпус,
   * each with its Апарати from left to right; absent, the подредба comes from the tree.
   */
  PlacedSchema.extend({
    type: z.literal('panel'),
    enclosure: EnclosureSchema.optional(),
    front: z.array(z.array(z.string())).optional(),
    feed: z.string().optional(),
    supplyLength: z.number().nonnegative().optional(),
    supplySection: z.number().refine(isSection, { message: `Сечението е едно от ${SECTIONS.join('; ').replace(/\./g, ',')} mm².` }).optional(),
  }),
  /** Разклонителна кутия; one in an Окачен таван or an Обшивка needs „с ревизионен отвор“ (К5), absent is without */
  PlacedSchema.extend({ type: z.literal('box'), access: z.boolean().optional() }),
  /** Рамка: the point of mounting, with places (1–5) for its Модули. Cables reach the Рамка, not the Модули. */
  PlacedSchema.extend({
    type: z.literal('frame'),
    slots: z.int().min(1).max(FRAME_SLOTS_MAX),
    ip: z.string(),
    /** хоризонтална или вертикална */
    orient: z.enum(['h', 'v']).default('h'),
    modules: z.array(ModuleSchema),
  }),
  z.discriminatedUnion('kind', [
  /** Лампа, with its вид, its power in W, its IP (IP20, IP44 in a баня, §7 т. 2) and the Осветителна група it is in, or none yet (§7 т. 3) */
  PlacedSchema.extend({ type: z.literal('light'), kind: PointLampKindSchema, power: z.number().nonnegative(), ip: z.string().default('IP20'), group: z.string().nullable().default(null) }),
  /**
   * ЛЕД лента в Профил (#191, ADR 0006): a Лампа that is a line on the ceiling. Its length and its power are never kept:
   * they come from `line` and `wattsPerMetre` (shared/src/strips.ts), and its place is its захранен край. Read its line with `stripLine`.
   */
  PlacedSchema.extend({
    type: z.literal('light'), kind: z.literal('profile'), wallId: z.null(), z: z.null(),
    t: z.undefined().optional(), side: z.undefined().optional(), x: z.undefined().optional(), y: z.undefined().optional(),
    /** the points, from the first drawn to the last, m */
    line: z.array(z.tuple([z.number(), z.number()])).min(2, { message: 'Лентата трябва да има поне 2 точки.' }),
    /** мощност на метър, W/m */
    wattsPerMetre: z.number().nonnegative(),
    /** захраненият край: the first point of the line, or the last */
    fed: z.enum(['start', 'end']).default('start'),
    /** „Място на драйвера“ in words, as the Драйвер has no place on the drawing (ADR 0006); '' while nobody has said it */
    driverPlace: z.string().default(''),
    ip: z.string().default('IP20'), group: z.string().nullable().default(null),
  }),
  /**
   * ЛЕД лента в Ниша (#194, ADR 0006): a Лампа that is a line along a край of an Окачен таван by a wall, hidden in the процеп between
   * them. Its place is never kept: it comes from the таван (shared/src/niche.ts). Read its line with `stripLine`.
   */
  PlacedSchema.extend({
    type: z.literal('light'), kind: z.literal('niche'), wallId: z.null(), z: z.null(),
    t: z.undefined().optional(), side: z.undefined().optional(), x: z.undefined().optional(), y: z.undefined().optional(),
    ceilingId: z.string(),
    /** the край: from corner `edge` of the таван to the next one */
    edge: z.int().nonnegative(),
    /** how many ъгли the таван had when the край was chosen: with another number it may no longer be the same край (Л23) */
    corners: z.int().min(3),
    /** where along the край the лента begins and ends, as a share of it */
    from: z.number().min(0).max(1), to: z.number().min(0).max(1),
    /** the процеп between the wall and the board, m */
    gap: z.number().positive().default(0.1),
    /** мощност на метър, W/m */
    wattsPerMetre: z.number().nonnegative(),
    /** захраненият край на лентата: at `from`, or at `to` */
    fed: z.enum(['start', 'end']).default('start'),
    /** „Място на драйвера“ in words */
    driverPlace: z.string().default('в нишата, до захранения край'),
    ip: z.string().default('IP20'), group: z.string().nullable().default(null),
  }),
  ]),
  /**
   * Извод за кабел (§5, §7 т. 5): the Крайна точка on a wall or the ceiling a Cable feeds a Уред
   * from directly. Its height and IP come from the template of its Уред; absent `appliance` is none.
   * Its Уред may be in an Осветителна група with the lamps (§5): the група is kept here, on the point switched.
   */
  PlacedSchema.extend({ type: z.literal('outlet'), ip: z.string().default('IP20'), appliance: z.string().optional(), group: z.string().nullable().default(null) }),
]);
export type Device = z.infer<typeof DeviceSchema>;
export type Frame = Extract<Device, { type: 'frame' }>;
export type Lamp = Extract<Device, { type: 'light' }>;
/** ЛЕД лента: a Лампа that is a line, with its power by the metre. */
export type Strip = Exclude<Lamp, { kind: PointLampKind }>;
export type ProfileStrip = Extract<Lamp, { kind: 'profile' }>;
export type NicheStrip = Extract<Lamp, { kind: 'niche' }>;
/** A Лампа at one point, with a power of its own: Пендел or Луна. */
export type PointLamp = Extract<Lamp, { kind: PointLampKind }>;
export type Outlet = Extract<Device, { type: 'outlet' }>;

/** Шаблон на Уред (§7 т. 5): котлон, фурна, бойлер, климатик, пералня, съдомиялна, подово отопление, ЛЕД осветление, вентилатор. */
export const ApplianceTemplateSchema = z.enum(['hob', 'oven', 'boiler', 'ac', 'washer', 'dishwasher', 'floorHeating', 'led', 'fan']);
export type ApplianceTemplate = z.infer<typeof ApplianceTemplateSchema>;

/** How a Уред is fed (§7 т. 5): директно, from a Извод за кабел, or on its own контакт, from a гнездо. */
export type Connection = 'direct' | 'socket';
/** The connection of each template, from the table of §7 т. 5. */
export const APPLIANCE_CONNECTION: Record<ApplianceTemplate, Connection> = {
  hob: 'direct', oven: 'direct', boiler: 'direct', ac: 'direct', washer: 'socket', dishwasher: 'socket', floorHeating: 'direct',
  led: 'direct', fan: 'direct',
};

/**
 * Уред (spec #27, §5, §7 т. 5; ADR 0003): made from a template, with no place of its own. It is
 * connected with a Крайна точка: a Извод за кабел or a гнездо names it (`appliance`), so a deleted
 * Крайна точка leaves it unconnected. For Електро it carries its power, which goes into I_B.
 */
export const ApplianceSchema = z.object({
  id: z.string(),
  name: z.string(),
  template: ApplianceTemplateSchema,
  /** мощност, W; 0 is not entered yet (Л19) */
  power: z.number().nonnegative(),
  /** the мощност as a Нерешена стойност (§11) */
  unresolved: z.object({ power: unresolved(z.number().nonnegative()).optional() }).optional(),
  /** the мебел of Sweet Home 3D it was made from, by an accepted предложение (§14 т. 16) */
  furniture: FurnitureRefSchema.optional(),
});
export type Appliance = z.infer<typeof ApplianceSchema>;

export const CablePointSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), deviceId: z.string() }),
  z.object({ kind: z.literal('wall'), wallId: z.string(), t: z.number(), z: z.number(), side: z.number().optional() }),
  z.object({ kind: z.literal('ceiling'), x: z.number(), y: z.number() }),
  /** in the floor screed (spec #27, §9 т. 3): along the walls, 150 mm from them */
  z.object({ kind: z.literal('floor'), x: z.number(), y: z.number() }),
  /** in an Отвор (§5.2, §9 т. 5): the point is where the Отвор is and follows it */
  z.object({ kind: z.literal('hole'), holeId: z.string() }),
]);
export type CablePoint = z.infer<typeof CablePointSchema>;

/** Where a Участък от Кабел is laid (§5.2); the words are in `LAYING_PLACES`. */
export const LayingPlaceSchema = z.enum(['plaster', 'surface', 'cavity', 'insulation']);
export type LayingPlace = z.infer<typeof LayingPlaceSchema>;

/**
 * Участък от Кабел (spec #27, §5.2): the part of the Трасе between two of its points. It
 * knows where it is laid and whether it is in a тръба; the Начин на полагане and I_Z come from them.
 */
export const CableSegmentSchema = z.object({
  place: LayingPlaceSchema.default('plaster'),
  /** в тръба (гофре): yes by default */
  conduit: z.boolean().default(true),
  /** the diameter of the гофре, mm, set by hand; optional */
  conduitDia: z.number().positive().optional(),
  /**
   * Пробив (§5.2): by the id of the Греда, Колона or стоманобетонна стена the участък goes straight
   * through, the diameter of the hole drilled there outside an Отвор, mm (К1, К2). One for each, so a
   * участък may go round one Греда and through another. Absent: none marked.
   */
  drill: z.record(z.string(), z.number().positive()).optional(),
});
export type CableSegment = z.infer<typeof CableSegmentSchema>;

/** Вид на Кабел, by default: СВТ, многожилен, PVC, Cu. */
export const CABLE_KIND = 'СВТ';

/** Сечение на Жило, mm²: one of the table of I_Z. */
const SectionSchema = z.number().refine(isSection, { message: `Сечението е едно от ${SECTIONS.join('; ').replace(/\./g, ',')} mm².` });
/** Брой Жила of a многожилен Кабел: 2 to 5. */
const CoresSchema = z.int().min(2).max(5);

export const CableSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** вид: СВТ, NYM… */
  kind: z.string().default(CABLE_KIND),
  /** брой Жила: многожилен, 2 to 5 */
  cores: CoresSchema,
  /** сечение на Жило, mm², one of the table of I_Z */
  section: SectionSchema,
  /**
   * the Участъци: `segments[i]` is between `points[i]` and `points[i + 1]`. One that is
   * missing is „в мазилка“ in a тръба, and those past the last point mean nothing (`cableSegments`).
   */
  segments: z.array(CableSegmentSchema).default([]),
  /** the outer diameter, mm, set by hand; absent, it comes from the table by Жила and сечение (`outerDia`) */
  outerDia: z.number().positive().optional(),
  color: z.string(),
  /** the Верига the Cable is on; null until it is put on one (spec #27, §5.3) */
  circuitId: z.string().nullable().default(null),
  points: z.array(CablePointSchema).min(2, 'Кабелът трябва да има поне 2 точки.'),
  /** the сечение and the брой Жила as Нерешени стойности (§11) */
  unresolved: z.object({ section: unresolved(SectionSchema).optional(), cores: unresolved(CoresSchema).optional() }).optional(),
});
export type Cable = z.infer<typeof CableSchema>;

/** Вид на Апарат (spec #27, §5): главен прекъсвач, автомат, ДТЗ, RCBO или SPD. */
export const BreakerKindSchema = z.enum(['main', 'mcb', 'rcd', 'rcbo', 'spd']);
export type BreakerKind = z.infer<typeof BreakerKindSchema>;
/** The Апарати a Верига hangs on: those with токова защита (§6 т. 1). */
export const OVERCURRENT_KINDS: readonly BreakerKind[] = ['mcb', 'rcbo'];
/** The Апарати under which other Апарати go: главен прекъсвач and ДТЗ. */
export const PARENT_KINDS: readonly BreakerKind[] = ['main', 'rcd'];
/** The Апарати with a ДТЗ in them: a Верига under one is protected by a ДТЗ (§6 т. 1). */
export const RCD_KINDS: readonly BreakerKind[] = ['rcd', 'rcbo'];

/** The width of an Апарат of `kind` by default, in DIN модули: an автомат 1, the rest 2 (§5). */
export const breakerWidth = (kind: BreakerKind): number => (kind === 'mcb' ? 1 : 2);

/** Характеристика на автомат: B или C. */
const CurveSchema = z.enum(['B', 'C']);

/**
 * Апарат in a Табло (spec #27, §5, §6 т. 1). The Апарати of a Табло make a tree:
 * `parentId` is the Апарат it is under, null at the top. Every field is kept for
 * every kind; the panel shows the ones that kind has.
 */
export const BreakerSchema = z.object({
  id: z.string(),
  /** the Табло (a device of type `panel`) */
  panelId: z.string(),
  parentId: z.string().nullable().default(null),
  kind: BreakerKindSchema,
  name: z.string().default(''),
  /** I_n, A */
  In: z.number().positive().default(16),
  /** характеристика B или C */
  curve: CurveSchema.default('B'),
  /** I_Δn, mA */
  idn: z.number().positive().default(30),
  /** тип на ДТЗ: AC или A */
  rcdType: z.enum(['AC', 'A']).default('A'),
  /** закъснение на ДТЗ: absent is обикновена, `S` селективна (В10б); only a ДТЗ or RCBO reads it */
  rcdDelay: z.enum(['S']).optional(),
  poles: z.enum(['1P', '1P+N', '2P']).default('1P+N'),
  /** ширина в DIN модули; по подразбиране автомат 1, останалите 2 */
  width: z.int().min(1).optional(),
  /** I_n, характеристика and I_Δn as Нерешени стойности (§11) */
  unresolved: z.object({
    In: unresolved(z.number().positive()).optional(),
    curve: unresolved(CurveSchema).optional(),
    idn: unresolved(z.number().positive()).optional(),
  }).optional(),
}).transform(({ unresolved, ...b }) => {
  // a Нерешена стойност of a field the kind does not have is dropped: the panel could not reach it
  const u = breakerUnresolved(b.kind, unresolved);
  return { ...b, width: b.width ?? breakerWidth(b.kind), ...(u ? { unresolved: u } : {}) };
});
export type Breaker = z.infer<typeof BreakerSchema>;
/**
 * The fields of an Апарат of `kind` that the panel shows, and so the ones that may be a Нерешена стойност
 * (§11 т. 1): I_n for all but the SPD, the характеристика on an автомат or RCBO, I_Δn on a ДТЗ or RCBO.
 */
export const BREAKER_FIELDS: Record<BreakerKind, readonly ('In' | 'curve' | 'idn')[]> = {
  main: ['In'], mcb: ['In', 'curve'], rcd: ['In', 'idn'], rcbo: ['In', 'curve', 'idn'], spd: [],
};
/** The Нерешени стойности of an Апарат without those of fields its `kind` does not have; none left is none. */
export function breakerUnresolved<U extends Partial<Record<'In' | 'curve' | 'idn', unknown>>>(kind: BreakerKind, u: U | undefined): U | undefined {
  if (!u) return undefined;
  const out = Object.fromEntries(Object.entries(u).filter(([f, v]) => v !== undefined && (BREAKER_FIELDS[kind] as readonly string[]).includes(f))) as U;
  return Object.keys(out).length ? out : undefined;
}
/** Вид на Апарат in words. */
export const BREAKER_KINDS_BG: Record<BreakerKind, string> = { main: 'главен прекъсвач', mcb: 'автомат', rcd: 'ДТЗ', rcbo: 'RCBO', spd: 'SPD' };

/**
 * Верига (spec #27, §5, §6): hangs on one Апарат with токова защита. Its Вид, its
 * devices and its I_B are computed; Kс is the default of its Вид while `kc` is null.
 */
export const CircuitSchema = z.object({
  id: z.string(),
  breakerId: z.string(),
  name: z.string().default(''),
  kc: z.number().min(0).max(1).nullable().default(null),
  /** its colour on the Plan and in the Пакет, kept so it stays when another Верига goes; absent, it comes from the id */
  color: z.string().optional(),
});
export type Circuit = z.infer<typeof CircuitSchema>;

/**
 * Осветителна група (spec #27, §5, §7 т. 3): the lamps that go on and off together. Its lamps
 * and its Клавиши point at it; the Вид на управлението is computed from the Клавиши, not kept.
 */
export const LightingGroupSchema = z.object({
  id: z.string(),
  name: z.string().default(''),
  /** its colour in „Осветление“, kept so it stays when another група goes; absent, it comes from the id */
  color: z.string().optional(),
});
export type LightingGroup = z.infer<typeof LightingGroupSchema>;

// Конструкция (spec #27, §8): common to every Част, drawn by hand only; the import from
// Sweet Home 3D does not know Греди and Колони. The objects stand on their own and do not
// follow a wall.

/** Греда: a concrete beam hanging under the ceiling, along its axis (x1, y1) → (x2, y2) in the plan. */
export const BeamSchema = z.object({
  id: z.string(),
  name: z.string(),
  x1: z.number(),
  y1: z.number(),
  x2: z.number(),
  y2: z.number(),
  /** width, m */
  w: z.number().positive().default(0.25),
  /** изместване: the beam beside its axis, m, to the left of x1 → x2 (the side of the wall normal) */
  off: z.number().default(0),
  /** height under the ceiling, m */
  depth: z.number().positive().default(0.35),
});
export type Beam = z.infer<typeof BeamSchema>;

/** Колона: a rectangle in the plan, from the floor to the ceiling, centred on (x, y), `w` along angle `a`, `d` across. */
export const ColumnSchema = z.object({
  id: z.string(),
  name: z.string(),
  x: z.number(),
  y: z.number(),
  w: z.number().positive().default(0.3),
  d: z.number().positive().default(0.3),
  /** turn in the plan, rad */
  a: z.number().default(0),
});
export type Column = z.infer<typeof ColumnSchema>;

/** What an Отвор is in: a Греда, a Колона or a стоманобетонна стена. */
export const HoleHostSchema = z.enum(['beam', 'column', 'wall']);
export type HoleHost = z.infer<typeof HoleHostSchema>;

/**
 * Отвор: a hole with a diameter through a Греда (across its axis), a Колона (across its depth)
 * or a стоманобетонна стена. `t` is the place along the host, 0..1: along the axis of the
 * Греда, the width of the Колона, the wall. The разрешен one is not drilled yet and needs a reason.
 * Not a врата or прозорец: those are the `Door`s of the layout, of an `OpeningKind`.
 */
export const HoleSchema = z.object({
  id: z.string(),
  name: z.string(),
  host: HoleHostSchema,
  hostId: z.string(),
  t: z.number(),
  /** height of the centre from the floor, m */
  z: z.number(),
  /** diameter, m */
  dia: z.number().positive().default(0.05),
  status: z.enum(['existing', 'permitted']).default('existing'),
  reason: z.string().default(''),
});
export type Hole = z.infer<typeof HoleSchema>;

/** A face of a wall: 1 on the side of its normal (`wallN`), −1 on the other. */
export const WallSideSchema = z.union([z.literal(1), z.literal(-1)]);
export type WallSide = z.infer<typeof WallSideSchema>;

/**
 * Окачен таван: gypsum board under the slab over a polygon of the plan, at height `h` from the
 * floor. The cavity up to the slab is one for all of them; a Стая may have several (§8 т. 5).
 */
export const CeilingSchema = z.object({
  id: z.string(),
  name: z.string(),
  pts: z.array(z.tuple([z.number(), z.number()])).min(3, 'Окаченият таван има поне 3 ъгъла.'),
  /** the height of the gypsum board from the floor, m */
  h: z.number().positive(),
  /** топлоизолация in the cavity */
  insulation: z.boolean().default(false),
});
export type Ceiling = z.infer<typeof CeilingSchema>;

/**
 * Предстенна обшивка: gypsum board in front of face `side` of a wall, from `t1` to `t2` along it
 * (0..1) and from the floor to the ceiling, with a cavity `depth` deep behind it.
 */
export const LiningSchema = z.object({
  id: z.string(),
  name: z.string(),
  wallId: z.string(),
  side: WallSideSchema,
  t1: z.number().min(0).max(1),
  t2: z.number().min(0).max(1),
  /** the depth of the cavity, m */
  depth: z.number().positive().default(0.05),
  insulation: z.boolean().default(false),
});
export type Lining = z.infer<typeof LiningSchema>;

/**
 * Забранена зона: a rectangle with a reason where nothing is cut, drilled or mounted (§5):
 * on face `side` of a wall, `t1`..`t2` along it and `z1`..`z2` high, or on the ceiling or the floor
 * from (x1, y1) to (x2, y2) in the plan, square to its axes.
 */
const ZoneBase = { id: z.string(), name: z.string(), reason: z.string().default('') };
export const ForbiddenZoneSchema = z.discriminatedUnion('on', [
  z.object({ ...ZoneBase, on: z.literal('wall'), wallId: z.string(), side: WallSideSchema, t1: z.number().min(0).max(1), t2: z.number().min(0).max(1), z1: z.number(), z2: z.number() }),
  z.object({ ...ZoneBase, on: z.enum(['ceiling', 'floor']), x1: z.number(), y1: z.number(), x2: z.number(), y2: z.number() }),
]);
export type ForbiddenZone = z.infer<typeof ForbiddenZoneSchema>;
export type WallForbiddenZone = Extract<ForbiddenZone, { on: 'wall' }>;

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
 * The file of Sweet Home 3D the layout came from (§14 т. 7): its name, the
 * `home@version` it was written with, the level taken and the origin of the
 * coordinates, in cm of the file, that became (0, 0) here.
 */
export const Sh3dSourceSchema = z.object({
  file: z.string(),
  version: z.number().nullable(),
  /** the `id` of the level; null for a file without levels */
  level: z.string().nullable(),
  origin: z.tuple([z.number(), z.number()]),
});
export type Sh3dSource = z.infer<typeof Sh3dSourceSchema>;

/** An object a row of the Доклад leads to: one a Повторен внос moved or left Откачен, a wall, a Стая or an Окачен таван. */
export const ReportObjectSchema = z.object({
  kind: z.enum(['device', 'cable', 'hole', 'lining', 'zone', 'wall', 'room', 'ceiling']),
  id: z.string(),
});
export type ReportObject = z.infer<typeof ReportObjectSchema>;

/**
 * A line of the Доклад от вноса (§14 т. 13, 14, 18), marked when the user has reviewed it:
 * - `unattached`: a door or a window no wall took (§14 т. 5), with where it was, in plan metres, so it is not lost;
 * - `detached`: an Откачен обект, whose wall the Повторен внос took away (§14 т. 14, Л11);
 * - `moved`: an object on a wall the Повторен внос moved, `by` metres in the plan (over 5 cm, §14 т. 13);
 *   `end` when it fell off the new wall and went to its end.
 */
export const ReportRowSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('unattached'),
    what: OpeningKindSchema,
    name: z.string(),
    x: z.number(),
    y: z.number(),
    w: z.number(),
    sh3dId: z.string().optional(),
    reviewed: z.boolean().default(false),
  }),
  z.object({ kind: z.literal('detached'), object: ReportObjectSchema, name: z.string(), reviewed: z.boolean().default(false) }),
  z.object({ kind: z.literal('moved'), object: ReportObjectSchema, name: z.string(), by: z.number(), end: z.boolean().default(false), reviewed: z.boolean().default(false) }),
  /** a Рамка or a кутия in the opening of a door or a window after the import (§14 т. 15, Л12) */
  z.object({ kind: z.literal('inOpening'), object: ReportObjectSchema, name: z.string(), reviewed: z.boolean().default(false) }),
  /** the ceiling went from `from` to `to`, m: the devices on it follow, those on the walls keep their height (§14 т. 15) */
  z.object({ kind: z.literal('height'), from: z.number(), to: z.number(), reviewed: z.boolean().default(false) }),
  /** an Окачен таван in no Стая of the new layout (§14 т. 15) */
  z.object({ kind: z.literal('ceilingOut'), object: ReportObjectSchema, name: z.string(), reviewed: z.boolean().default(false) }),
  /** walls merged into one with another Материал than `kept`, the one of the longest (§14 т. 11) */
  z.object({ kind: z.literal('material'), object: ReportObjectSchema, name: z.string(), kept: WallMaterialSchema, other: z.array(WallMaterialSchema), reviewed: z.boolean().default(false) }),
  /**
   * предложение за Уред from a мебел with a known name (§14 т. 16): `template` null for one with no template of
   * §7 т. 5 (хладилник), which gets a гнездо only. `answer` once accepted or refused; an accepted one leads to the
   * Крайна точка made (`object`).
   */
  z.object({
    kind: z.literal('appliance'), furniture: FurnitureRefSchema, template: ApplianceTemplateSchema.nullable(),
    answer: z.enum(['accepted', 'declined']).nullable().default(null), object: ReportObjectSchema.optional(), reviewed: z.boolean().default(false),
  }),
  /** предложение за Вид of a new Стая (§14 т. 17) */
  z.object({
    kind: z.literal('roomKind'), object: ReportObjectSchema, name: z.string(), suggest: RoomKindSchema,
    answer: z.enum(['accepted', 'declined']).nullable().default(null), reviewed: z.boolean().default(false),
  }),
  /** the мебел a Уред was made from moved `by` m, or is gone (`by` null): the Уред stays where it is (§14 т. 16); `object` is its Крайна точка, if any */
  z.object({ kind: z.literal('furniture'), object: ReportObjectSchema.optional(), name: z.string(), by: z.number().nullable(), reviewed: z.boolean().default(false) }),
]);
export type ReportRow = z.infer<typeof ReportRowSchema>;

/** What an import from Sweet Home 3D brought, as counted in its preview (§14 т. 8). */
export const ImportCountsSchema = z.object({
  walls: z.number(),
  /** walls in the file with `arcExtent`, each brought in as several straight ones */
  arcWalls: z.number(),
  doors: z.number(),
  windows: z.number(),
  rooms: z.number(),
  furniture: z.number(),
  /** doors and windows no wall took: they are rows of the Доклад */
  unattached: z.number(),
  /**
   * what a Повторен внос changed (§14 т. 8): the walls added, moved and taken away, the devices and the
   * Кабели on the walls that moved or went, and the Откачени обекти; absent for a first import
   */
  changes: z.object({
    added: z.number(),
    moved: z.number(),
    removed: z.number(),
    /** the walls of the layout before the import that a wall of the file took (moved or not) */
    kept: z.number(),
    devices: z.number(),
    cables: z.number(),
    detached: z.number(),
    /**
     * the file or the one before is older than Sweet Home 3D 6.4 (`home@version` < 6400), which has no stable ids:
     * everything was matched by geometry, and the preview and the Доклад say so (§14 т. 10)
     */
    oldFile: z.boolean().optional(),
  }).optional(),
});
export type ImportCounts = z.infer<typeof ImportCountsSchema>;

/** Доклад от вноса: what the last import brought, kept until the next one (§14 т. 18). */
export const ImportReportSchema = z.object({
  /** ISO time of the import */
  at: z.string(),
  file: z.string(),
  counts: ImportCountsSchema,
  rows: z.array(ReportRowSchema),
  /** the Автоматична Версия made before a Повторен внос: „Отмени вноса“ restores it (§14 т. 9) */
  undo: z.string().optional(),
});
export type ImportReport = z.infer<typeof ImportReportSchema>;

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

/**
 * The default of Праг Р5, m. No norm gives the distance of a контакт from a мивка or
 * котлон (research #8), so it is the usual practice of 60 cm, and a setting (#9).
 */
export const WET_DISTANCE = 0.6;

/** The default of Запълване на Отвор (К7, §5.1): the outer sections of the Кабели through it, as a share of its area. */
export const HOLE_FILL = 0.4;

/** The default of Свободни места в Корпуса (Л9, §5.1): 20 % of the places for the Вериги to come. */
export const SPARE_SHARE = 0.2;

/**
 * The defaults of the reserves of the Количествена сметка (§5.1, §12 т. 2–3): Резерв на край, m, at every end
 * of a Кабел but a Табло (a free point too) and at a Табло, and the Запас за кабел и гофре, a share.
 */
export const END_RESERVE = 0.3;
export const PANEL_RESERVE = 0.5;
export const CABLE_MARGIN = 0.1;
/** Настройки на Проекта (spec #27, §5.1). Every one has a default and an Обяснение. */
export const ProjectSettingsSchema = z.object({
  /** Предупреждения turned off for the whole Project, by the id of the Проверка (§10 т. 3) */
  disabledWarnings: z.array(z.string()).default([]),
  beltProfile: BeltProfileSchema.default('n3'),
  /** Мощност на лампа, W: the power a new Пендел gets */
  lampPower: z.number().nonnegative().default(15),
  /** Мощност на луна, W: the power a new Луна gets */
  downlightPower: z.number().nonnegative().default(7),
  /** Мощност на ЛЕД лента, W/m: the power by the metre a new ЛЕД лента gets */
  stripPower: z.number().nonnegative().default(10),
  /** Мощност на гнездо, W: what a гнездо adds to the I_B of its Верига */
  socketPower: z.number().nonnegative().default(300),
  /** Kс by Вид на Верига, while a Верига has none of its own */
  kc: z.object({
    lighting: z.number().min(0).max(1).default(1),
    socket: z.number().min(0).max(1).default(0.6),
    special: z.number().min(0).max(1).default(1),
  }).default(() => ({ lighting: 1, socket: 0.6, special: 1 })),
  /** Профил „Достъпна среда“ (Р6): контакти и ключове на 40–120 cm. Off by default. */
  accessible: z.boolean().default(false),
  /** Праг Р5: how near a мивка or котлон a контакт gives a Предупреждение, m */
  wetDistance: z.number().positive().default(WET_DISTANCE),
  /** Запълване на Отвор (К7): over this share of its area taken by the Кабели through it, an Отвор is too full */
  holeFill: z.number().positive().max(1).default(HOLE_FILL),
  /** Свободни места в Корпуса (Л9): under this share of the places of the Корпус free, a Табло has too little reserve */
  spareShare: z.number().min(0).max(1).default(SPARE_SHARE),
  /** Резерв на край, m: what a Кабел gets on top at an end at a Рамка or a кутия (§12 т. 2) */
  endReserve: z.number().min(0).default(END_RESERVE),
  /** Резерв на край, m: what a Кабел gets on top at an end at a Табло (§12 т. 2) */
  panelReserve: z.number().min(0).default(PANEL_RESERVE),
  /** Запас за кабел и гофре: the share a Кабел and a гофре get on top of their length (§12 т. 2–3) */
  margin: z.number().min(0).max(1).default(CABLE_MARGIN),
});
export type ProjectSettings = z.infer<typeof ProjectSettingsSchema>;

/** The settings of a new Project, every one at its default. */
export const defaultSettings = (): ProjectSettings => ProjectSettingsSchema.parse({});

export const ProjectSchema = z.object({
  v: z.literal(SCHEMA_VERSION),
  name: z.string().default('Нов проект'),
  /** set only on a Вариант */
  origin: OriginSchema.optional(),
  layout: LayoutSchema,
  devices: z.array(DeviceSchema).default([]),
  cables: z.array(CableSchema).default([]),
  /** Апаратите of every Табло */
  breakers: z.array(BreakerSchema).default([]),
  circuits: z.array(CircuitSchema).default([]),
  /** Осветителни групи */
  groups: z.array(LightingGroupSchema).default([]),
  seq: z.record(z.string(), z.number()).default({}),
  settings: ProjectSettingsSchema.default(defaultSettings),
  accepted: z.array(AcceptedDeviationSchema).default([]),
  /** set on a Свързан Проект: its layout comes from Sweet Home 3D and changes only with a Повторен внос (ADR 0002) */
  sh3d: Sh3dSourceSchema.optional(),
  report: ImportReportSchema.optional(),
  beams: z.array(BeamSchema).default([]),
  columns: z.array(ColumnSchema).default([]),
  holes: z.array(HoleSchema).default([]),
  /** Уредите: connected from the Крайни точки that name them */
  appliances: z.array(ApplianceSchema).default([]),
  ceilings: z.array(CeilingSchema).default([]),
  linings: z.array(LiningSchema).default([]),
  zones: z.array(ForbiddenZoneSchema).default([]),
  /**
   * The walls a Повторен внос took away while objects were on them (§14 т. 14): not part of the layout and
   * not drawn, kept only so that their Откачени обекти stay where they were (Л11). One goes as soon as
   * nothing is on it any more.
   */
  goneWalls: z.array(WallSchema).default([]),
  /** the мебели whose предложение за Уред was refused: not offered again (§14 т. 16) */
  declined: z.array(FurnitureRefSchema).optional(),
}).superRefine((p, ctx) => {
  // ids are local to the document and unique across all of its collections
  const owner = new Map<string, string>();
  const collections = [
    [['layout', 'walls'], p.layout.walls],
    [['layout', 'doors'], p.layout.doors],
    [['layout', 'rooms'], p.layout.rooms],
    [['devices'], p.devices],
    [['cables'], p.cables],
    [['breakers'], p.breakers],
    [['circuits'], p.circuits],
    [['groups'], p.groups],
    [['beams'], p.beams],
    [['columns'], p.columns],
    [['holes'], p.holes],
    [['appliances'], p.appliances],
    [['ceilings'], p.ceilings],
    [['linings'], p.linings],
    [['zones'], p.zones],
    [['goneWalls'], p.goneWalls],
  ] as const;
  for (const [path, items] of collections) {
    items.forEach((o, i) => {
      const prev = owner.get(o.id);
      if (prev) ctx.addIssue({ code: 'custom', path: [...path, i, 'id'], message: `„${o.id}“ вече е зает от ${prev}.` });
      else owner.set(o.id, `${path.join('.')}[${i}]`);
    });
  }
  // references point to objects that exist; a door is in a wall of the layout, the rest may be Откачен on a gone one
  const layoutWalls = new Set(p.layout.walls.map((w) => w.id));
  const walls = new Set([...layoutWalls, ...p.goneWalls.map((w) => w.id)]);
  const devices = new Set(p.devices.map((d) => d.id));
  const requireRef = (ids: Set<string>, what: string, id: string, path: (string | number)[]) => {
    if (!ids.has(id)) ctx.addIssue({ code: 'custom', path, message: `Няма ${what} „${id}“.` });
  };
  p.layout.doors.forEach((o, i) => requireRef(layoutWalls, 'стена', o.wallId, ['layout', 'doors', i, 'wallId']));
  p.devices.forEach((d, i) => { if (d.wallId !== null) requireRef(walls, 'стена', d.wallId, ['devices', i, 'wallId']); });
  const holes = new Set(p.holes.map((o) => o.id));
  p.cables.forEach((c, i) => c.points.forEach((pt, j) => {
    if (pt.kind === 'wall') requireRef(walls, 'стена', pt.wallId, ['cables', i, 'points', j, 'wallId']);
    else if (pt.kind === 'device') requireRef(devices, 'елемент', pt.deviceId, ['cables', i, 'points', j, 'deviceId']);
    else if (pt.kind === 'hole') requireRef(holes, 'Отвор', pt.holeId, ['cables', i, 'points', j, 'holeId']);
  }));
  // the Апарати of a Табло make a tree, and a Верига hangs on an автомат or an RCBO (§6 т. 1)
  const breakers = new Map(p.breakers.map((b) => [b.id, b]));
  p.breakers.forEach((b, i) => {
    const panel = p.devices.find((d) => d.id === b.panelId);
    if (panel?.type !== 'panel') ctx.addIssue({ code: 'custom', path: ['breakers', i, 'panelId'], message: `Няма Табло „${b.panelId}“.` });
    if (b.parentId === null) return;
    const parent = breakers.get(b.parentId);
    if (!parent || parent.panelId !== b.panelId) ctx.addIssue({ code: 'custom', path: ['breakers', i, 'parentId'], message: `Няма Апарат „${b.parentId}“ в същото Табло.` });
    else if (!PARENT_KINDS.includes(parent.kind)) ctx.addIssue({ code: 'custom', path: ['breakers', i, 'parentId'], message: `Апарат стои само под главен прекъсвач или ДТЗ, а „${parent.name || parent.id}“ е ${BREAKER_KINDS_BG[parent.kind]}.` });
  });
  for (const [i, b] of p.breakers.entries()) {
    const seen = new Set<string>();
    for (let at: string | null = b.id; at !== null; at = breakers.get(at)?.parentId ?? null) {
      if (seen.has(at)) { ctx.addIssue({ code: 'custom', path: ['breakers', i, 'parentId'], message: 'Апаратите образуват цикъл.' }); break; }
      seen.add(at);
    }
  }
  p.circuits.forEach((c, i) => {
    const b = breakers.get(c.breakerId);
    if (!b) ctx.addIssue({ code: 'custom', path: ['circuits', i, 'breakerId'], message: `Няма Апарат „${c.breakerId}“.` });
    else if (!OVERCURRENT_KINDS.includes(b.kind)) ctx.addIssue({ code: 'custom', path: ['circuits', i, 'breakerId'], message: `Верига виси само на автомат или RCBO, а „${b.name || b.id}“ е ${BREAKER_KINDS_BG[b.kind]}.` });
  });
  const circuits = new Set(p.circuits.map((c) => c.id));
  p.cables.forEach((c, i) => { if (c.circuitId !== null) requireRef(circuits, 'Верига', c.circuitId, ['cables', i, 'circuitId']); });
  // a подтабло is fed by a Верига that exists; a cycle in the feeding is Л4, not an error of the document (§6 т. 2)
  p.devices.forEach((d, i) => { if (d.type === 'panel' && d.feed !== undefined) requireRef(circuits, 'Верига', d.feed, ['devices', i, 'feed']); });
  // the ръчни места of a Табло are its own Апарати, each once (§6 т. 7)
  p.devices.forEach((d, i) => {
    if (d.type !== 'panel' || !d.front) return;
    const placed = new Set<string>();
    d.front.forEach((row, r) => row.forEach((id, j) => {
      const path = ['devices', i, 'front', r, j];
      if (breakers.get(id)?.panelId !== d.id) ctx.addIssue({ code: 'custom', path, message: `Няма Апарат „${id}“ в Таблото.` });
      else if (placed.has(id)) ctx.addIssue({ code: 'custom', path, message: `Апарат „${id}“ е на две места.` });
      placed.add(id);
    }));
  });
  // a lamp and a Клавиш are in an Осветителна група of the document, or in none (§7 т. 3)
  const groups = new Set(p.groups.map((g) => g.id));
  p.devices.forEach((d, i) => {
    if (d.type === 'light' && d.group !== null) requireRef(groups, 'Осветителна група', d.group, ['devices', i, 'group']);
    if (d.type === 'frame') d.modules.forEach((m, j) => {
      if (m.kind === 'switch') m.keys.forEach((k, n) => { if (k.group !== null) requireRef(groups, 'Осветителна група', k.group, ['devices', i, 'modules', j, 'keys', n, 'group']); });
    });
  });
  // an Отвор is only in a Греда, a Колона or a стоманобетонна стена, and a разрешен one has a reason (§5)
  const beams = new Set(p.beams.map((b) => b.id)), columns = new Set(p.columns.map((c) => c.id));
  p.holes.forEach((o, i) => {
    const at = ['holes', i, 'hostId'];
    if (o.host === 'beam') requireRef(beams, 'Греда', o.hostId, at);
    else if (o.host === 'column') requireRef(columns, 'Колона', o.hostId, at);
    else {
      const w = p.layout.walls.find((x) => x.id === o.hostId) ?? p.goneWalls.find((x) => x.id === o.hostId);
      if (!w) requireRef(walls, 'стена', o.hostId, at);
      else if (w.material !== 'concrete') ctx.addIssue({ code: 'custom', path: at, message: 'Отвор има само в Греда, Колона или стоманобетонна стена.' });
    }
    if (o.status === 'permitted' && !o.reason.trim()) ctx.addIssue({ code: 'custom', path: ['holes', i, 'reason'], message: 'Разрешеният Отвор иска причина.' });
  });
  // an Обшивка and a Забранена зона on a wall stand on one that exists, and none is empty
  const empty = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  p.linings.forEach((o, i) => {
    requireRef(walls, 'стена', o.wallId, ['linings', i, 'wallId']);
    if (o.t2 <= o.t1) empty(['linings', i, 't2'], 'Обшивката свършва преди началото си.');
  });
  p.zones.forEach((o, i) => {
    if (o.on === 'wall') {
      requireRef(walls, 'стена', o.wallId, ['zones', i, 'wallId']);
      if (o.t2 <= o.t1) empty(['zones', i, 't2'], 'Забранената зона свършва преди началото си.');
      if (o.z2 <= o.z1) empty(['zones', i, 'z2'], 'Забранената зона няма височина.');
    } else {
      if (o.x1 === o.x2) empty(['zones', i, 'x2'], 'Забранената зона няма ширина.');
      if (o.y1 === o.y2) empty(['zones', i, 'y2'], 'Забранената зона няма дълбочина.');
    }
  });
  // a device on a wall sits at `t` along it; one on the ceiling at (x, y), along its line, or along a край of an Окачен таван
  p.devices.forEach((d, i) => {
    if ('line' in d) return;
    if ('ceilingId' in d) {
      requireRef(new Set(p.ceilings.map((c) => c.id)), 'Окачен таван', d.ceilingId, ['devices', i, 'ceilingId']);
      if (d.edge >= d.corners) empty(['devices', i, 'edge'], 'Окаченият таван няма такъв край.');
      if (d.to <= d.from) empty(['devices', i, 'to'], 'Лентата в Нишата свършва преди началото си.');
      return;
    }
    const needed = d.wallId !== null ? (['t'] as const) : (['x', 'y'] as const);
    for (const k of needed) {
      if (d[k] === undefined) ctx.addIssue({ code: 'custom', path: ['devices', i, k], message: 'Липсва задължително поле.' });
    }
    if (d.type === 'frame') {
      const used = d.modules.reduce((n, m) => n + m.size, 0);
      if (used > d.slots) ctx.addIssue({ code: 'custom', path: ['devices', i, 'modules'], message: `Модулите заемат ${used} места, а Рамката има ${d.slots}.` });
    }
  });
  // a Крайна точка names a Уред that exists, and a Уред is connected with one Крайна точка of Електро (§7 т. 5)
  const appliances = new Map(p.appliances.map((a) => [a.id, a]));
  const connected = new Map<string, string>();
  const connect = (id: string | undefined, by: string, kind: Connection, path: (string | number)[]) => {
    if (id === undefined) return;
    const a = appliances.get(id);
    if (!a) { ctx.addIssue({ code: 'custom', path, message: `Няма Уред „${id}“.` }); return; }
    if (APPLIANCE_CONNECTION[a.template] !== kind) {
      ctx.addIssue({ code: 'custom', path, message: kind === 'socket' ? `Уредът „${a.name}“ се захранва директно, от Извод за кабел, а не от гнездо.` : `Уредът „${a.name}“ е на собствен контакт, в гнездо, а не на Извод за кабел.` });
      return;
    }
    const prev = connected.get(id);
    if (prev) ctx.addIssue({ code: 'custom', path, message: `Уредът „${a.name}“ вече е свързан с ${prev}.` });
    else connected.set(id, by);
  };
  p.devices.forEach((d, i) => {
    if (d.type === 'outlet') connect(d.appliance, d.name, 'direct', ['devices', i, 'appliance']);
    if (d.type === 'frame') d.modules.forEach((m, j) => { if (m.kind === 'socket') connect(m.appliance, d.name, 'socket', ['devices', i, 'modules', j, 'appliance']); });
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
