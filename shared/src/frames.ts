// Рамки (spec #27, §7 т. 1–2): the templates of the tool „Рамка“, their defaults,
// and the changes the editor of the Модули makes. Pure functions of a Рамка.
import { FRAME_SLOTS_MAX, type ApplianceTemplate, type Device, type Frame, type Module, type RoomKind } from './index.ts';
import { LAMP_KINDS, TYPES } from './constants.ts';
import { applianceTemplate } from './appliances.ts';

export type FrameTemplateId = 'socket1' | 'socket2' | 'switch1' | 'switch2' | 'switchSocket' | 'lan' | 'washer' | 'dishwasher';
export interface FrameTemplate {
  id: FrameTemplateId;
  label: string;
  /** the start of the name of a new Рамка, and the `seq` it counts in */
  short: string;
  seq: string;
  /** height of the centre from the finished floor, m */
  z: number;
  /** the Уред on its own контакт the гнездо is for (§7 т. 5): it comes with the Рамка */
  appliance?: ApplianceTemplate;
}

/** The template of a Рамка with the гнездо of a Уред on its own контакт: the height of the Уред. */
const forAppliance = (id: 'washer' | 'dishwasher'): FrameTemplate =>
  ({ id, label: 'Гнездо за ' + applianceTemplate(id).label.toLowerCase(), short: 'К', seq: 'socket', z: applianceTemplate(id).z, appliance: id });

/**
 * The templates of §7 т. 1. A Рамка with a гнездо is at 30 cm, one with a ключ at
 * 100 cm (Н3 чл. 1768). A ключ + гнездо is at 100 cm, the one height both allow. A LAN розетка (#164)
 * is at 30 cm, in line with the гнезда. The гнездо
 * of a пералня or a съдомиялна comes with its Уред, at its height (§7 т. 5).
 */
export const FRAME_TEMPLATES: readonly FrameTemplate[] = [
  { id: 'socket1', label: '1 гнездо', short: 'К', seq: 'socket', z: 0.3 },
  { id: 'socket2', label: '2 гнезда', short: 'К', seq: 'socket', z: 0.3 },
  { id: 'switch1', label: 'Ключ с 1 Клавиш', short: 'Кл', seq: 'switch', z: 1.0 },
  { id: 'switch2', label: 'Ключ с 2 Клавиша', short: 'Кл', seq: 'switch', z: 1.0 },
  { id: 'switchSocket', label: 'Ключ + гнездо', short: 'Р', seq: 'frame', z: 1.0 },
  { id: 'lan', label: 'LAN розетка', short: 'Р', seq: 'frame', z: 0.3 },
  forAppliance('washer'),
  forAppliance('dishwasher'),
];

export const frameTemplate = (id: FrameTemplateId): FrameTemplate => FRAME_TEMPLATES.find((t) => t.id === id) ?? FRAME_TEMPLATES[0]!;

const socket = (bath: boolean): Module => ({ kind: 'socket', size: 1, socket: bath ? 'schuko-ip44' : 'schuko' });
/** The гнездо of a Уред on its own контакт: шуко IP44 in a баня or for a Уред of IP44. */
const applianceSocket = (id: 'washer' | 'dishwasher', bath: boolean): Module => socket(bath || applianceTemplate(id).ip === 'IP44');
const switchOf = (keys: number): Module => ({ kind: 'switch', size: 1, keys: Array.from({ length: keys }, () => ({ group: null })) });

const lan = (): Module => ({ kind: 'lan', size: 1 });
/** A new Модул of each kind, in a Рамка of IP44 or not. */
const NEW_MODULE: Record<Module['kind'], (ip44: boolean) => Module> = { socket, switch: () => switchOf(1), lan };

const MODULES: Record<FrameTemplateId, (bath: boolean) => Module[]> = {
  socket1: (b) => [socket(b)],
  socket2: (b) => [socket(b), socket(b)],
  switch1: () => [switchOf(1)],
  switch2: () => [switchOf(2)],
  switchSocket: (b) => [switchOf(1), socket(b)],
  lan: () => [lan()],
  washer: (b) => [applianceSocket('washer', b)],
  dishwasher: (b) => [applianceSocket('dishwasher', b)],
};

/** What a Рамка holds besides its place. */
export type FrameFields = Pick<Frame, 'slots' | 'ip' | 'orient' | 'modules'>;

/**
 * A new Рамка from a template (§7 т. 2), for a Стая of `room` kind: a гнездо in a
 * баня is IP44 and шуко IP44, else IP20; the гнездо of a Уред has at least the IP of
 * the Уред (§7 т. 5); horizontal; as many places as its Модули take.
 */
export function frameFromTemplate(id: FrameTemplateId, room: RoomKind | null): FrameFields {
  const bath = room === 'bathroom', tpl = frameTemplate(id);
  const modules = MODULES[id](bath);
  const ip = bath && modules.some((m) => m.kind === 'socket') ? 'IP44' : tpl.appliance ? applianceTemplate(tpl.appliance).ip : 'IP20';
  return { slots: usedSlots(modules), ip, orient: 'h', modules };
}

export const usedSlots = (modules: readonly Module[]): number => modules.reduce((n, m) => n + m.size, 0);
export const freeSlots = (f: FrameFields): number => f.slots - usedSlots(f.modules);

/** A place of the editor of the Модули: taken by a Модул (and whether it starts there), free, or not in the Рамка. */
export type SlotCell = { kind: 'module'; index: number; first: boolean } | { kind: 'free' } | { kind: 'none' };

/** The places 1–5 of the editor, in order. */
export function slotCells(f: FrameFields): SlotCell[] {
  const cells: SlotCell[] = [];
  f.modules.forEach((m, index) => { for (let k = 0; k < m.size; k++) cells.push({ kind: 'module', index, first: k === 0 }); });
  while (cells.length < f.slots) cells.push({ kind: 'free' });
  while (cells.length < FRAME_SLOTS_MAX) cells.push({ kind: 'none' });
  return cells;
}

/** Puts a new Модул before the one at `at`, or after the last; false when there is no free place. */
export function addModule(f: FrameFields, kind: Module['kind'], at = f.modules.length): boolean {
  if (freeSlots(f) < 1) return false;
  f.modules.splice(at, 0, NEW_MODULE[kind](f.ip === 'IP44'));
  return true;
}

/** Moves a Модул to the place `to` in the row, with its Уред or Клавиши; false when either is outside it. */
export function moveModule(f: FrameFields, from: number, to: number): boolean {
  if (!f.modules[from] || !f.modules[to]) return false;
  f.modules.splice(to, 0, ...f.modules.splice(from, 1));
  return true;
}

export function removeModule(f: FrameFields, index: number): void { f.modules.splice(index, 1); }

/** Sets the number of places; false when it is out of 1–5 or below what the Модули take. */
export function setSlots(f: FrameFields, n: number): boolean {
  if (!Number.isInteger(n) || n < Math.max(1, usedSlots(f.modules)) || n > FRAME_SLOTS_MAX) return false;
  f.slots = n;
  return true;
}

/** Gives a ключ 1 or 2 Клавиша; the Клавиши it keeps keep their Осветителна група. */
export function setKeys(m: Module, n: 1 | 2): void {
  if (m.kind !== 'switch') return;
  m.keys = Array.from({ length: n }, (_, i) => m.keys[i] ?? { group: null });
}

/** From the middle of one place of a Рамка to the next, m. */
const PITCH = 0.071;
/**
 * Where the Модули of a Рамка are in it: how far the middle of each is to the right and up from its middle, m. They go from
 * the left, or from the top of a вертикална one.
 */
export function modulePlaces(f: Pick<Frame, 'slots' | 'orient' | 'modules'>): { m: Module; module: number; u: number; v: number }[] {
  let slot = 0;
  return f.modules.map((m, module) => {
    const c = (slot + (m.size - 1) / 2 - (f.slots - 1) / 2) * PITCH; slot += m.size;
    return f.orient === 'v' ? { m, module, u: 0, v: -c } : { m, module, u: c, v: 0 };
  });
}
/** The width and the height, m, of what is `one` wide and high over one place of a Рамка, over `places` of them. */
export function overPlaces(f: Pick<Frame, 'orient'>, places: number, one: number): [number, number] {
  const long = one + (places - 1) * PITCH;
  return f.orient === 'v' ? [one, long] : [long, one];
}

/** Whether a Рамка has a LAN розетка. */
export const hasLan = (f: Pick<Frame, 'modules'>): boolean => f.modules.some((m) => m.kind === 'lan');
/** Whether a device is to have a Кабел 230 V (Л15): every one, but a Рамка that holds LAN розетки and nothing else. */
export const needsCable = (d: Device): boolean => !(d.type === 'frame' && hasLan(d) && d.modules.every((m) => m.kind === 'lan'));

/** The kinds of Модул in words. */
export const MODULE_KINDS: Record<Module['kind'], string> = { socket: 'гнездо', switch: 'ключ', lan: 'LAN розетка' };
/** A Модул in words: „гнездо“, „ключ, 2 Клавиша“, „LAN розетка“. */
export const moduleLabel = (m: Module): string =>
  MODULE_KINDS[m.kind] + (m.kind !== 'switch' ? '' : m.keys.length === 1 ? ', 1 Клавиш' : ', 2 Клавиша');

/** What a Рамка holds, for lists: „2 гнезда“, „ключ + гнездо“, „2 гнезда + LAN“, „празна“. */
export function frameSummary(f: FrameFields): string {
  const count = (kind: Module['kind']) => f.modules.filter((m) => m.kind === kind).length;
  const part = (n: number, one: string, many: string) => (n === 0 ? [] : [n === 1 ? one : `${n} ${many}`]);
  const parts = [...part(count('switch'), 'ключ', 'ключа'), ...part(count('socket'), 'гнездо', 'гнезда'), ...part(count('lan'), 'LAN', 'LAN')];
  return parts.length ? parts.join(' + ') : 'празна';
}

/** A device's kind in words, as the panel and the legend write it: „Рамка · 2 гнезда“, „Луна“. */
export const deviceLabel = (d: Device): string => d.type === 'light' ? LAMP_KINDS[d.kind].label : TYPES[d.type].label + (d.type === 'frame' ? ' · ' + frameSummary(d) : '');

/** Which symbol a device has: its kind, for a Лампа its вид, and for a Рамка the Модули it holds, in order. */
export const symbolKey = (d: Device): string =>
  d.type === 'frame' ? 'frame:' + d.modules.map((m) => (m.kind === 'socket' ? 'g' : m.kind === 'switch' ? 'k' + m.keys.length : m.kind)).join(',') : d.type === 'light' ? 'light:' + d.kind : d.type;
