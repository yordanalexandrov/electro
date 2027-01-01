import type { z } from 'zod';
import { isSection } from './iz.ts';
import { ProjectSchema, SCHEMA_VERSION, type Project } from './project.ts';

/** One structural problem in a Project document, e.g. `walls[1].th`: „очаква се число“. */
export interface ProjectError {
  path: string;
  message: string;
}

export type ReadResult = { ok: true; project: Project } | { ok: false; errors: ProjectError[] };

type Doc = Record<string, unknown>;

/** One step of the chain: a pure function from a vN document to a vN+1 document. */
export type Migration = (doc: Doc) => Doc;

/** The chain, keyed by the version a step reads: `{ 3: v3→v4, 4: v4→v5, … }`. */
export type Migrations = Readonly<Record<number, Migration>>;

/** The schema the POC wrote, and the oldest one the chain reads. */
const POC_VERSION = 3;

export const MIGRATIONS: Migrations = {
  // v3 → v4: the layout moves under `layout`; the rest stays where it was.
  // A document without `v` that already has a layout is v4 written by hand.
  3: (d) => {
    if ('layout' in d) return d;
    const { H, walls, doors, rooms, furniture, ...rest } = d;
    return { ...rest, layout: definedOnly({ H, walls, doors, rooms, furniture }) };
  },
  // v4 → v5: Приети отклонения and the Настройки на Проекта with the изключени Предупреждения.
  4: (d) => ({ ...d, accepted: d.accepted ?? [], settings: d.settings ?? { disabledWarnings: [] } }),
  // v5 → v6 (spec #27, §5.3): `socket` and `switch` become Рамки, lamps get 15 W, walls are
  // brick, and the Стаи get an id, a name and no Вид, which counts as „жилищна“ and gives Л7.
  // The Cables stay without a Верига.
  5: (d) => {
    const layout = isDoc(d.layout) ? d.layout : {};
    const taken = new Set(allIds(d));
    const freshId = (base: string) => { let id = base; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; taken.add(id); return id; };
    return {
      ...d,
      layout: {
        ...layout,
        walls: mapDocs(layout.walls, (w) => ({ ...w, material: w.material ?? 'brick' })),
        rooms: mapDocs(layout.rooms, (r, i) => ({ ...r, id: r.id ?? freshId(`r${i + 1}`), name: r.name ?? '', kind: r.kind ?? null })),
      },
      devices: mapDocs(d.devices, toV6Device),
    };
  },
  // v6 → v7 (spec #27, §6): Табла get Апарати and Вериги, none yet; the Cables stay without a Верига.
  6: (d) => ({ ...d, breakers: d.breakers ?? [], circuits: d.circuits ?? [], cables: mapDocs(d.cables, (c) => ({ ...c, circuitId: c.circuitId ?? null })) }),
  // v7 → v8 (#63): doors get a kind and the height of their bottom, both filled by the schema,
  // and the layout may keep the ids of Sweet Home 3D. Nothing to move.
  7: (d) => d,
  // v8 → v9 (spec #27, §5, §7 т. 2): the Стаи get the flag „допълнително изравняване на
  // потенциалите“, off, and the lamps an IP, IP20. Neither looks at the Вид на Стая: a баня
  // without the flag gives Б6, and a lamp under IPX4 in its zones gives Б2.
  8: (d) => {
    const layout = isDoc(d.layout) ? d.layout : {};
    return {
      ...d,
      layout: { ...layout, rooms: mapDocs(layout.rooms, (r) => ({ ...r, bonding: r.bonding ?? false })) },
      devices: mapDocs(d.devices, (dev) => (dev.type === 'light' ? { ...dev, ip: dev.ip ?? 'IP20' } : dev)),
    };
  },
  // v9 → v10 (spec #27, §8): the Конструкция, with no Греди, Колони and Отвори yet.
  9: (d) => ({ ...d, beams: d.beams ?? [], columns: d.columns ?? [], holes: d.holes ?? [] }),
  // v10 → v11 (spec #27, §5.2): the type of a Cable („3x2.5“) becomes its вид, Жила and сечение,
  // and every Участък is „в мазилка“ in a тръба, as the defaults say. A type the schema would refuse
  // (a сечение not in the table of I_Z, or Жила outside 2–5) is 3×2,5, so the Project still opens.
  10: (d) => ({ ...d, cables: mapDocs(d.cables, toV11Cable) }),
  // v11 → v12 (spec #27, §7 т. 5): Уреди, none yet, and the Извод за кабел as a device. The гнезда
  // stay without a Уред.
  11: (d) => ({ ...d, appliances: d.appliances ?? [] }),
  // v12 → v13 (spec #27, §7 т. 3): Осветителни групи, none yet. The lamps and the Изводи get no група
  // from the schema, and a Клавиш loses whatever it had, as there were no групи for it to point at.
  12: (d) => ({ ...d, groups: d.groups ?? [], devices: mapDocs(d.devices, toV13Device) }),
  // v13 → v14 (spec #27, §5, §8): no Окачени тавани, Обшивки and Забранени зони yet. The кутии
  // stay without „с ревизионен отвор“, which is optional.
  13: (d) => ({ ...d, ceilings: d.ceilings ?? [], linings: d.linings ?? [], zones: d.zones ?? [] }),
  // v14 → v15 (spec #27, §11): Апарати, Кабели and Уреди may keep Нерешени стойности, none yet. The
  // field is optional, so nothing moves; the version goes up so an older app does not drop them.
  14: (d) => d,
  // v15 → v16 (spec #27, §5, §6 т. 2): a Табло may be a подтабло, fed by a Верига of another, and a
  // Входно Табло may have its захранващ кабел; a ДТЗ may be selective (S) and a Кабел may have its outer
  // diameter set by hand. All are optional: every Табло stays a Входно Табло, every ДТЗ обикновена, and
  // every Кабел takes its diameter from the table. Nothing to move.
  15: (d) => d,
  // v16 → v17 (spec #27, §5.2, §9 т. 4–6): a point of a Трасе may be in an Отвор, a Участък may carry a
  // Пробив, and the settings get Запълване на Отвор (К7), 40 % from the schema. Nothing to move.
  16: (d) => d,
  // v17 → v18 (spec #27, §5, §6 т. 7, §5.1): a Табло may have its Корпус and the ръчни места of its Апарати
  // in the Изглед отпред, and the settings get Свободни места в Корпуса (Л9), 20 % from the schema. Every
  // Табло gets the smallest Корпус its Апарати fit in, until one is chosen, and the подредба from its tree.
  // Nothing to move.
  17: (d) => d,
  // v18 → v19 (spec #27, §5.1, §12 т. 2–3): the settings get the Резерв на край (0,15 m at a Рамка or a кутия,
  // 0,5 m at a Табло) and the Запас за кабел и гофре (10 %), from the schema. Nothing to move.
  18: (d) => d,
  // v19 → v20 (spec #27, §14 т. 13–14): the walls a Повторен внос took away with Откачени обекти on them, none
  // yet, and the rows of the Доклад for Откачени and moved objects. Nothing to move; the version goes up so an
  // older app does not drop them.
  19: (d) => d,
  // v20 → v21 (spec #27, §14 т. 10–18): the rows of the Доклад for предложения, the height, Окачени тавани outside
  // the Стаи, objects in an opening and merged walls; a Уред may remember its мебел, and the Project the мебели whose
  // предложение was refused. Nothing to move; the version goes up so an older app does not drop them.
  20: (d) => d,
  // v21 → v22 (#164): a Модул may be a LAN розетка. Nothing to move; the version goes up so an older app does not
  // refuse a Рамка with one as an invalid document.
  21: (d) => d,
  // v22 → v23 (#180): a Уред may be ЛЕД осветление or a вентилатор. Nothing to move; the version goes up so an older
  // app does not refuse one as an invalid document.
  22: (d) => d,
  // v23 → v24 (#190): a Лампа has a вид, and those there are Пендели; the settings get Мощност на луна, 7 W, from the schema.
  23: (d) => ({ ...d, devices: mapDocs(d.devices, (dev) => (dev.type === 'light' ? { ...dev, kind: dev.kind ?? 'pendant' } : dev)) }),
  // v24 → v25 (#191): a Лампа may be a ЛЕД лента в Профил; the settings get Мощност на ЛЕД лента, 10 W/m, from the schema. Nothing
  // to move; the version goes up so an older app does not refuse one as an invalid document.
  24: (d) => d,
  // v25 → v26 (#192): a ЛЕД лента has „Място на драйвера“, empty from the schema. Nothing to move; the version goes up so an older
  // app does not drop what is written there.
  25: (d) => d,
  // v26 → v27 (#194): a new вид on a Лампа, a ЛЕД лента in a Ниша, kept by its Окачен таван and its край. Nothing to move; the
  // version goes up so an older app does not refuse one as an invalid document.
  26: (d) => d,
};

/** A device of v12 in v13: the Клавиши of a ключ in no Осветителна група. */
function toV13Device(dev: Doc): Doc {
  if (dev.type !== 'frame') return dev;
  return { ...dev, modules: mapDocs(dev.modules, (m) => (m.kind === 'switch' ? { ...m, keys: mapDocs(m.keys, (k) => ({ ...k, group: null })) } : m)) };
}

/** A Cable of v10 in v11: its type as СВТ with Жила and сечение, and a Участък between every two points. */
function toV11Cable(c: Doc): Doc {
  const { type, ...rest } = c;
  const m = typeof type === 'string' ? /^(\d+)x(\d+(?:\.\d+)?)$/.exec(type) : null;
  const cores = Number(m?.[1]), section = Number(m?.[2]);
  const known = cores >= 2 && cores <= 5 && isSection(section);
  const n = Array.isArray(c.points) ? c.points.length - 1 : 0;
  return {
    ...rest, kind: c.kind ?? 'СВТ', cores: known ? cores : 3, section: known ? section : 2.5,
    segments: c.segments ?? Array.from({ length: Math.max(0, n) }, () => ({ place: 'plaster', conduit: true })),
  };
}

/** A device of v5 in v6: a socket or a switch as a Рамка with one Модул, a lamp with 15 W. */
function toV6Device(dev: Doc): Doc {
  const frame = (module: Doc): Doc => ({ ...dev, type: 'frame', slots: 1, ip: 'IP20', orient: 'h', modules: [module] });
  if (dev.type === 'socket') return frame({ kind: 'socket', size: 1, socket: 'schuko' });
  if (dev.type === 'switch') return frame({ kind: 'switch', size: 1, keys: [{ group: null }] });
  if (dev.type === 'light') return { ...dev, power: dev.power ?? 15 };
  return dev;
}

/** Maps the objects of a list a stored document has; anything else is left for the schema to name. */
function mapDocs(list: unknown, fn: (o: Doc, i: number) => Doc): unknown {
  return Array.isArray(list) ? list.map((o, i) => (isDoc(o) ? fn(o, i) : o)) : list;
}

/** Every id a stored document already uses. */
function allIds(d: Doc): string[] {
  const layout = isDoc(d.layout) ? d.layout : {};
  return [layout.walls, layout.doors, layout.rooms, d.devices, d.cables, d.breakers, d.circuits, d.beams, d.columns, d.holes, d.appliances, d.groups, d.ceilings, d.linings, d.zones]
    .flatMap((list) => (Array.isArray(list) ? list : []))
    .flatMap((o) => (isDoc(o) && typeof o.id === 'string' ? [o.id] : []));
}

/** Leaves out the fields a stored document lacked, so the schema fills its defaults. */
function definedOnly(o: Doc): Doc {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
}

/**
 * Reads a stored or imported Project (localStorage, JSON file, a restored
 * Version): runs the migrations up to the current schema, then validates it.
 * Missing top-level fields get the empty defaults, as in the POC.
 */
export function readProject(raw: unknown, migrations: Migrations = MIGRATIONS): ReadResult {
  let doc = raw;
  if (isDoc(raw)) {
    // the POC always wrote v3; an object without `v` is read as v3
    const from = raw.v === undefined ? POC_VERSION : raw.v;
    if (typeof from === 'number' && Number.isInteger(from) && from < SCHEMA_VERSION) {
      let d: Doc = raw;
      for (let v = from; v < SCHEMA_VERSION; v++) {
        const step = migrations[v];
        if (!step) return { ok: false, errors: [{ path: 'v', message: `Схема v${from} не се поддържа: няма миграция от v${v}.` }] };
        d = { ...step(d), v: v + 1 };
      }
      doc = d;
    } else if (typeof from === 'number' && from > SCHEMA_VERSION) {
      return { ok: false, errors: [{ path: 'v', message: `Проектът е от по-нова схема (v${from}), а приложението познава v${SCHEMA_VERSION}. Презаредете страницата.` }] };
    }
  }
  const parsed = ProjectSchema.safeParse(doc, { error: messageBg });
  if (!parsed.success) return { ok: false, errors: parsed.error.issues.map(toError) };
  return { ok: true, project: parsed.data };
}

function isDoc(v: unknown): v is Doc {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

const KIND_BG: Record<string, string> = {
  number: 'число', string: 'текст', boolean: 'да/не', object: 'обект', array: 'списък', null: 'празно (null)',
};

function kindOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number' && Number.isNaN(v)) return 'NaN';
  return typeof v;
}

/** The import list is read by the user, so every zod issue gets a Bulgarian message. */
function messageBg(issue: z.core.$ZodRawIssue): string {
  switch (issue.code) {
    case 'invalid_type':
      if (issue.input === undefined) return 'Липсва задължително поле.';
      return `Очаква се ${KIND_BG[issue.expected] ?? issue.expected}, а е ${KIND_BG[kindOf(issue.input)] ?? kindOf(issue.input)}.`;
    case 'invalid_value':
      return `Очаква се ${issue.values.map((v) => JSON.stringify(v)).join(' или ')}.`;
    case 'invalid_union':
      return 'Стойността не е от позволените видове.';
    default:
      return 'Невалидна стойност.';
  }
}

function toError(issue: z.core.$ZodIssue): ProjectError {
  return { path: formatPath(issue.path), message: issue.message };
}

function formatPath(path: PropertyKey[]): string {
  let out = '';
  for (const k of path) out += typeof k === 'number' ? `[${k}]` : (out ? '.' : '') + String(k);
  return out;
}
