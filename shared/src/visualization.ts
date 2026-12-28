// „Визуализация“ (spec #161): the Project and the state of the view turned into a description of what is drawn. The
// scene (viz/) only reads it: what is shown, where and of what finish is decided here. Pure functions of the Project.
import type { Device, Door, Frame, LightingGroup, Lining, Project, Room, RoomKind, Wall } from './index.ts';
import { applianceById } from './appliances.ts';
import { BOARD, liningAt } from './cavity.ts';
import { boxInCavity } from './cavityChecks.ts';
import { CEIL_EPS, WALL_T } from './constants.ts';
import { furnitureParts } from './furnitureShapes.ts';
import { bounds, ceilH, ceilingHeightAt, devPos, placeFace, roomArea, roomAt, roomName, wallById, wallLen, wallN, wallOff, wallPieces, wallPt, type Bounds, type XY } from './geometry.ts';
import { controlOf, groupById, groupColour, groupKeys, groupLabel, groupMembers, hasKeys, keyAt } from './lighting.ts';
import { EYES, fromBlock, roomView, STEP } from './roomView.ts';
import { beamSolid, columnSolid, type Solid } from './structure.ts';
import { inPoly } from './util.ts';

/** Начините на показване, in the order they are offered. */
export const LOOKS = [{ id: 'model', label: 'Бял макет' }, { id: 'inside', label: 'Отвътре' }, { id: 'scheme', label: 'Нощна схема' }] as const;
export type Look = (typeof LOOKS)[number]['id'];
/** The начин на показване kept for the device; the first one when there is none or it is not known here. */
export const lookOf = (kept: unknown): Look => LOOKS.find((l) => l.id === kept)?.id ?? LOOKS[0].id;

/** The state of the view. It is not in the Project, its Версии or the history. */
export interface VizState {
  look: Look;
  /** where the one who looks stands: a place in the plan, or a Стая, where the most of it is seen; null from outside */
  eye: XY | { room: string } | null;
  time: 'day' | 'evening';
  /** the ids of the групи switched off: a new група starts on */
  off: readonly string[];
  /** what is looked at, in the plan with z up: the лампи nearest to it light first; null for the middle of the flat */
  from: { x: number; y: number; z: number } | null;
  /** how many лампи light what is around them, with shadows: more is too much for the device (`LAMP_LIMIT`) */
  limit: number;
}
/** The most лампи that light with shadows. Measured on a computer, a guess for a phone. */
export const LAMP_LIMIT = { computer: 8, phone: 3 };
/** „Визуализация“ as a Project opens in it: in the evening, with every група on. */
export const freshViz = (look: Look): VizState => ({ look, eye: null, time: 'evening', off: [], from: null, limit: LAMP_LIMIT.computer });
/** Where a начин на показване opens: „Отвътре“ in the biggest Стая; from outside when there is none, and in the others. */
export function opening(P: Project, look: Look): VizState['eye'] {
  const rooms = look === 'inside' ? drawnRooms(P) : [];
  return rooms.length ? { room: rooms.reduce((a, b) => (roomArea(b) > roomArea(a) ? b : a)).id } : null;
}
/** Another начин на показване. The light and the групи stay; who is inside stays there in „Отвътре“, and goes out for the others. */
export const withLook = (P: Project, state: VizState, look: Look): VizState => ({ ...state, look, eye: (look === 'inside' && state.eye) || opening(P, look) });
/** The Стаи that have a floor. */
export const drawnRooms = (P: Project): Room[] => P.layout.rooms.filter((r) => r.pts.length > 2);

/** What something is seen to be made of; how each looks is up to the scene. */
export type Finish = 'white' | 'frame' | 'glass' | 'furniture' | 'floor' | 'parquet' | 'tiles' | 'plate' | 'recess' | 'dark'
  | 'wood' | 'fabric' | 'cushion' | 'linen' | 'blanket' | 'metal';

/** A box: where it is and how big, what of the flat it is and its finish. */
export interface Block extends Solid {
  of: 'wall' | 'beam' | 'column' | 'glass' | 'frame' | 'furniture' | 'lining' | 'lamp' | 'device' | 'key';
  finish: Finish;
  /** a cylinder that fills the box, with its axis up (`z`) or across the box (`d`) */
  round?: 'z' | 'd';
}
/** The bulb of a Лампа, a globe: the id of the device, its centre and its radius. What it hangs on is in the blocks. */
export interface Lamp {
  id: string; x: number; y: number; z: number; r: number;
  /** its група is on */
  lit: boolean;
  /** it lights what is around it; one that is `lit` and does not is over the limit, and only its bulb shines. In „Рендер“ there is no limit */
  lights: boolean;
  /** how strong it is, W */
  watts: number;
  /** the colour of its light: that of its група in „Нощна схема“, null for the ordinary warm white */
  colour: string | null;
}
/** A Клавиш as it is seen: the id of its Рамка, which of its Модули it is in and which Клавиш of the ключ it is, from 0. */
export interface VizKey extends Block { device: string; module: number; key: number }
/** A floor: its outline in the plan and its height, 0 in a Стая and a little under it below a врата, where a Стая may be drawn over it. */
export interface Floor { pts: [number, number][]; z: number; finish: Finish }
/**
 * A ceiling: its outline in the plan, its height, and how high its edge goes on, up to the slab over an Окачен таван.
 * It is solid from below and is not seen from above. It stops the sun only for who looks from inside: from outside the
 * light comes in from above.
 */
export interface VizCeiling { pts: [number, number][]; z: number; top: number; finish: Finish; stopsSun: boolean }
type Point = { x: number; y: number; z: number };
/** A дъга of „Нощна схема“: from a Клавиш to the bulb of a лампа it switches, in the colour of their група. */
export interface Arc { from: Point; to: Point; colour: string; /** the група is on */ on: boolean }
/** A row of the list of „Нощна схема“: a група, or a лампа in none. */
export interface VizRow {
  /** what a click on it presses */
  press: Extract<Press, { group: string } | { lamp: string }>;
  name: string;
  /** its лампи and Вид на управлението */
  about: string;
  /** null for a лампа with no група */
  colour: string | null;
  /** `dead` is what cannot be switched on: the press says why */
  state: 'on' | 'off' | 'dead';
}
/**
 * Where it is looked from, inside, at the height of the eyes, and the point in the plan to face on coming in: null when
 * any way will do. From then on the way is of who looks. `room` is the id of the Стая it is in.
 */
export interface Eye { x: number; y: number; z: number; towards: XY | null; room: string | null }
/** The light of the scene: what changes with a press and with „Ден | Вечер“, while the rest stays. */
export interface VizLight {
  /** `night` is that of „Нощна схема“, which has no day */
  time: VizState['time'] | 'night';
  lamps: Lamp[];
  /** how many of the lamps can light at once, whichever are on */
  most: number;
  /** only in „Нощна схема“ */
  arcs: Arc[];
  /** the list of „Нощна схема“, empty in the others */
  rows: VizRow[];
}
export interface VizScene extends VizLight {
  blocks: Block[]; keys: VizKey[]; floors: Floor[]; ceilings: VizCeiling[];
  /** what is not seen but stops the light of the лампи: the walls of „Нощна схема“ as high as they are */
  shades: Block[];
  size: Bounds & { H: number };
  /** null from outside, as „Нощна схема“ always is: its walls are lower than the eyes */
  eye: Eye | null;
  /** the Стаи to go to, only in „Отвътре“ */
  rooms: VizRoom[];
}
/** A Стая to go to, in „Отвътре“. */
export interface VizRoom { id: string; name: string }

/** The profile of the frame of a прозорец as it is seen, how deep it is, and its glass, m. */
const FRAME = 0.05, FRAME_DEPTH = 0.07, GLASS = 0.01;
/** A прозорец wider than this, m, has two wings. */
const TWO_WINGS = 0.9;
/** How far under its ceiling the centre of a лампа is, and the radius of its bulb, m. */
const LAMP_DROP = 0.38, BULB = 0.095;
/** A Рамка as it is made: from one place to the next, its plate around one place, and a Модул in it, m. */
const PITCH = 0.071, PLATE = 0.081, MODULE = 0.056;
/** How far the floor below a врата is under that of the Стаи, m. */
const UNDER = 0.003;
/** „Нощна схема“ has its walls cut at this height, m, to be looked into from the side. */
export const CUT = 1.15;
/** The мощност taken for a лампа with none, W. */
const LAMP_WATTS = 10;

export function describeScene(P: Project, state: VizState): VizScene {
  const H = ceilH(P), rooms = drawnRooms(P), lights = P.devices.filter((d) => d.type === 'light');
  const inside = state.look === 'inside', scheme = state.look === 'scheme';
  // over the cut there is no wall for a device to be on, and no ceiling; a Клавиш stays, as it is pressed and has its дъги
  const devices = P.devices.filter((d) => d.type !== 'light' && !inCavity(P, d) && (!scheme || hasKeys(d) || devPos(P, d).z <= CUT));
  const built = [
    ...P.layout.walls.flatMap((w) => wallBlocks(P, w)),
    ...P.beams.map((b): Block => ({ of: 'beam', finish: 'white', ...beamSolid(b, H) })).filter((b) => b.w >= 0.02),
    ...P.columns.map((c): Block => ({ of: 'column', finish: 'white', ...columnSolid(c, H) })),
    ...P.linings.flatMap((l) => liningBlocks(P, l)),
  ];
  const blocks: Block[] = [
    ...(scheme ? built.filter((b) => b.z0 < CUT).map((b) => ({ ...b, z1: Math.min(b.z1, CUT) })) : built),
    ...P.layout.furniture.flatMap((f): Block[] => (inside && furnitureParts(f)) || [{ of: 'furniture', finish: 'furniture', x: f.x, y: f.y, a: f.a ?? 0, w: f.w, d: f.d, z0: 0, z1: f.h }]),
    ...(scheme ? [] : lights.flatMap((d) => lampBlocks(P, d))),
    ...devices.flatMap((d) => deviceBlocks(P, d)),
  ];
  const floors: Floor[] = [
    ...rooms.map((r) => ({ pts: r.pts, z: 0, finish: inside ? floorOf(r.kind) : 'floor' as const })),
    ...P.layout.walls.flatMap((w) => thresholds(P, w)).map(({ pts, by }) => ({ pts, z: -UNDER, finish: inside ? floorOf(by?.kind ?? null) : 'floor' as const })),
  ];
  const eye = scheme ? null : eyeAt(state.eye, blocks, floors, rooms);
  return {
    blocks, floors,
    keys: devices.flatMap((d) => (d.type === 'frame' ? frameKeys(P, d) : [])),
    shades: scheme ? built.filter((b) => b.z1 > CUT && b.of !== 'glass' && b.of !== 'frame') : [],
    ceilings: scheme ? [] : [...rooms.map(({ pts }) => ({ pts, z: H })), ...P.ceilings.map((c) => ({ pts: c.pts, z: Math.min(c.h, H) }))].map((c) => ({ ...c, top: H, finish: 'white', stopsSun: !!eye })),
    size: { ...bounds(P), H },
    eye,
    rooms: inside ? rooms.map((r) => ({ id: r.id, name: roomName(P, r) })) : [],
    ...describeLight(P, state),
  };
}
function eyeAt(p: VizState['eye'], blocks: Block[], floors: Floor[], rooms: Room[]): Eye | null {
  if (!p) return null;
  if ('room' in p) {
    const r = rooms.find((r) => r.id === p.room), view = r && roomView(r.pts, blocks);
    return view ? { ...view.at, z: EYES, towards: view.towards, room: r.id } : null;
  }
  const at = standingAt(p, blocks, floors), far = (c: [number, number]): number => Math.hypot(c[0] - at.x, c[1] - at.y);
  // over the longest part of the Стая, not against the wall nearby
  const room = rooms.find((r) => inPoly(r.pts, at.x, at.y)), corner = room?.pts.reduce((a, b) => (far(b) > far(a) ? b : a));
  return { ...at, z: EYES, towards: corner ? { x: corner[0], y: corner[1] } : null, room: room?.id ?? null };
}
/**
 * Where who looks stands for the place `p` of the floor: there, or the nearest place on the same floor that is a step
 * away from what is as high as the eyes. Where there is none, as between two шкафа, it is `p` itself.
 */
function standingAt(p: XY, blocks: Block[], floors: Floor[]): XY {
  const tall = blocks.filter((b) => b.of !== 'lamp' && b.z0 < EYES && b.z1 > EYES), floor = floors.find((f) => inPoly(f.pts, p.x, p.y));
  const free = (q: XY): boolean => tall.every((b) => fromBlock(b, q) >= STEP);
  if (!floor || free(p)) return p;
  // in a corner it is a step from both walls
  for (let r = 0.02; r <= STEP * 1.5; r += 0.02) for (let i = 0; i < 32; i++) {
    const a = i * Math.PI / 16, q = { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
    if (inPoly(floor.pts, q.x, q.y) && free(q)) return q;
  }
  return p;
}
/** The light of the scene on its own, for when only the state changed. */
export function describeLight(P: Project, state: VizState): VizLight {
  const scheme = state.look === 'scheme', on = new Set(P.groups.filter((g) => groupKeys(P, g.id).length && !state.off.includes(g.id)).map((g) => g.id));
  const lamps = P.devices.filter((d) => d.type === 'light').map((d): Lamp => {
    const { x, y, z } = devPos(P, d), g = groupById(P, d.group);
    return { id: d.id, x, y, z: z - LAMP_DROP, r: BULB, lit: d.group !== null && on.has(d.group), lights: false, watts: d.power || LAMP_WATTS, colour: scheme && g ? groupColour(g) : null };
  });
  const b = bounds(P), from = state.from ?? { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: 0 };
  const far = (l: Lamp) => Math.hypot(l.x - from.x, l.y - from.y, l.z - from.z);
  for (const l of lamps.filter((l) => l.lit).sort((p, q) => far(p) - far(q)).slice(0, state.limit)) l.lights = true;
  return { time: scheme ? 'night' : state.time, lamps, most: Math.min(state.limit, lamps.length), arcs: scheme ? arcs(P, lamps, on) : [], rows: scheme ? rows(P, on) : [] };
}
/** From every Клавиш to every лампа of its група. */
function arcs(P: Project, lamps: readonly Lamp[], on: ReadonlySet<string>): Arc[] {
  const bulbs = new Map(lamps.map((l) => [l.id, l]));
  return P.devices.flatMap((d) => (d.type === 'frame' && !inCavity(P, d) ? frameKeys(P, d) : [])).flatMap((k) => {
    const g = groupById(P, keyAt(P, { frameId: k.device, module: k.module, key: k.key })?.key.group);
    if (!g) return [];
    const from = { x: k.x, y: k.y, z: (k.z0 + k.z1) / 2 };
    return groupMembers(P, g.id).flatMap((m): Arc[] => { const l = bulbs.get(m.id); return l ? [{ from, to: { x: l.x, y: l.y, z: l.z }, colour: groupColour(g), on: on.has(g.id) }] : []; });
  });
}
/** The групи as they are in the Project, then the лампи in none. */
function rows(P: Project, on: ReadonlySet<string>): VizRow[] {
  return [
    ...P.groups.map((g): VizRow => {
      const members = groupMembers(P, g.id), lamps = members.filter((d) => d.type === 'light').length, outlets = members.length - lamps, keys = groupKeys(P, g.id).length;
      const has = [...(lamps ? [`${lamps} ${lamps === 1 ? 'лампа' : 'лампи'}`] : []), ...(outlets ? [`${outlets} ${outlets === 1 ? 'Извод' : 'Извода'}`] : [])];
      return {
        press: { group: g.id }, name: groupLabel(g), colour: groupColour(g),
        about: `${has.join(', ') || 'без лампи'}, ${keys ? controlOf(P, g).value.label : 'без Клавиш'}`,
        state: !keys || !members.length ? 'dead' : on.has(g.id) ? 'on' : 'off',
      };
    }),
    ...P.devices.flatMap((d): VizRow[] => (d.type === 'light' && !groupById(P, d.group) ? [{ press: { lamp: d.id }, name: d.name || 'Лампа', about: 'лампа без група', colour: null, state: 'dead' }] : [])),
  ];
}
/** How many лампи shine, and how many of them only as a bulb, in words. */
export function lampsNote(lamps: readonly Lamp[]): string {
  if (!lamps.length) return 'В Проекта няма лампи';
  const lit = lamps.filter((l) => l.lit).length, light = lamps.filter((l) => l.lights).length, bulbs = lit - light;
  if (!lit) return 'Не свети нито една лампа';
  return `${lit === 1 ? 'Свети 1 лампа' : `Светят ${lit} лампи`}${bulbs ? `: ${light} ${light === 1 ? 'осветява' : 'осветяват'}, ${bulbs} ${bulbs === 1 ? 'е' : 'са'} само крушка` : ''}`;
}

/** What is pressed: a лампа or, in the list, a група by its id, or a Клавиш as it is in the scene. */
export type Press = { lamp: string } | { group: string } | { key: Pick<VizKey, 'device' | 'module' | 'key'> };
/** What a press gives: the state after it, the same one when nothing is switched, and what to tell. */
export interface Pressed { state: VizState; message: string }

/** A press of a Клавиш, a лампа or a група in the list: the whole група goes on or off, or the message says why nothing does. */
export function pressed(P: Project, state: VizState, press: Press): Pressed {
  if ('lamp' in press) {
    const d = P.devices.find((x) => x.type === 'light' && x.id === press.lamp), g = d?.type === 'light' ? groupById(P, d.group) : undefined;
    return g ? switched(P, state, g) : { state, message: `${d?.name || 'Лампата'} не е в Осветителна група, затова не светва` };
  }
  if ('group' in press) { const g = groupById(P, press.group); return g ? switched(P, state, g) : { state, message: 'Няма такава Осветителна група' }; }
  const k = keyAt(P, { frameId: press.key.device, module: press.key.module, key: press.key.key }), g = groupById(P, k?.key.group);
  return g ? switched(P, state, g) : { state, message: `${k ? `Клавиш ${k.number} на ${k.frame.name}` : 'Клавишът'} не управлява Осветителна група, затова нищо не светва` };
}
function switched(P: Project, state: VizState, g: LightingGroup): Pressed {
  const name = groupLabel(g), members = groupMembers(P, g.id), outlets = members.filter((d) => d.type === 'outlet');
  if (!groupKeys(P, g.id).length) return { state, message: `${name} няма Клавиш, затова не светва` };
  if (!members.length) return { state, message: `${name} е без лампи, затова нищо не светва` };
  const on = state.off.includes(g.id), next = { ...state, off: on ? state.off.filter((id) => id !== g.id) : [...state.off, g.id] };
  if (outlets.length < members.length) return { state: next, message: `${name}: ${on ? 'включена' : 'изключена'}` };
  const fed = outlets.map((d) => { const a = applianceById(P, d.appliance); return d.name + (a ? ` (${a.name})` : ''); }).join(', ');
  const verb = outlets.length === 1 ? (on ? 'включен е Извод' : 'изключен е Извод') : (on ? 'включени са Изводи' : 'изключени са Изводи');
  return { state: next, message: `${name}: ${verb} ${fed}. В групата няма лампи.` };
}
/**
 * A double press on the floor: who looks stands there. Its first press may have switched a лампа nearby, and `before` is
 * the state before it, for the групи to be as they were. Null in „Нощна схема“, where nobody stands.
 */
export const standing = (state: VizState, eye: XY, before: VizState | null): VizState | null => (state.look === 'scheme' ? null : { ...state, eye, off: (before ?? state).off });
/** „Включи всички“ and „Изгаси всички“. */
export function pressedAll(P: Project, state: VizState, on: boolean): Pressed {
  if (!P.groups.some((g) => groupKeys(P, g.id).length)) return { state, message: 'Няма Осветителна група с Клавиш, затова нищо не светва' };
  return { state: { ...state, off: on ? [] : P.groups.map((g) => g.id) }, message: `Всички групи са ${on ? 'включени' : 'изключени'}` };
}

/** What the floor of a Стая is of, by its Вид; without one it counts as жилищна. */
const floorOf = (kind: RoomKind | null): Finish => (kind === 'kitchen' || kind === 'corridor' || kind === 'bathroom' ? 'tiles' : 'parquet');
/** The floor under the врати of a wall, as a Стая ends at its face, and the Стая it goes on from. */
function thresholds(P: Project, w: Wall): { pts: [number, number][]; by: Room | undefined }[] {
  const L = wallLen(w), n = wallN(w), k = (w.th || WALL_T) / 2;
  if (!L) return [];
  return P.layout.doors.filter((o) => o.wallId === w.id && o.kind === 'door' && !o.z).map((o) => {
    const a = wallPt(w, o.t - o.w / 2 / L), b = wallPt(w, o.t + o.w / 2 / L);
    const beside = (side: number) => { const p = wallOff(w, o.t, side, 0.05); return roomAt(P, p.x, p.y); };
    return { pts: [[a.x + n.x * k, a.y + n.y * k], [b.x + n.x * k, b.y + n.y * k], [b.x - n.x * k, b.y - n.y * k], [a.x - n.x * k, a.y - n.y * k]], by: beside(1) ?? beside(-1) };
  });
}

/** A box in the wall `w`, from `a` to `b` along it and `d` thick. */
function inWall(w: Wall, what: Pick<Block, 'of' | 'finish'>, a: number, b: number, z0: number, z1: number, d: number): Block {
  return { ...what, ...wallPt(w, (a + b) / 2 / wallLen(w)), a: Math.atan2(w.y2 - w.y1, w.x2 - w.x1), w: b - a, d, z0, z1 };
}
/** The wall around its openings, and what stands in its прозорци; a врата is an open passage. */
function wallBlocks(P: Project, w: Wall): Block[] {
  const pieces = wallPieces(P, w);
  if (!pieces.length) return [];
  const windows = P.layout.doors.filter((o) => o.wallId === w.id && o.kind === 'window');
  return [...pieces.map((p) => inWall(w, { of: 'wall', finish: 'white' }, p.a, p.b, p.z0, p.z1, w.th || WALL_T)), ...windows.flatMap((o) => windowBlocks(P, w, o))];
}
function windowBlocks(P: Project, w: Wall, o: Door): Block[] {
  const mid = o.t * wallLen(w), a = mid - o.w / 2, b = mid + o.w / 2, z0 = o.z, z1 = Math.min(o.z + o.h, ceilH(P));
  if (o.w <= 2 * FRAME || z1 - z0 <= 2 * FRAME) return [];
  const bar = (from: number, to: number, bottom: number, top: number) => inWall(w, { of: 'frame', finish: 'frame' }, from, to, bottom, top, FRAME_DEPTH);
  return [
    bar(a, b, z0, z0 + FRAME), bar(a, b, z1 - FRAME, z1),
    bar(a, a + FRAME, z0 + FRAME, z1 - FRAME), bar(b - FRAME, b, z0 + FRAME, z1 - FRAME),
    ...(o.w > TWO_WINGS ? [bar(mid - FRAME / 2, mid + FRAME / 2, z0 + FRAME, z1 - FRAME)] : []),
    inWall(w, { of: 'glass', finish: 'glass' }, a + FRAME, b - FRAME, z0 + FRAME, z1 - FRAME, GLASS),
  ];
}
/** An Обшивка in front of its face, open where the wall is. */
function liningBlocks(P: Project, l: Lining): Block[] {
  const w = wallById(P, l.wallId); if (!w) return [];
  const L = wallLen(w), d = l.depth + BOARD;
  return wallPieces(P, w).map((p) => ({ ...p, a: Math.max(p.a, l.t1 * L), b: Math.min(p.b, l.t2 * L) })).filter((p) => p.b - p.a >= 0.005)
    .map((p) => ({ ...inWall(w, { of: 'lining', finish: 'white' }, p.a, p.b, p.z0, p.z1, d), ...wallOff(w, (p.a + p.b) / 2 / L, l.side, d / 2) }));
}

/** What a лампа hangs on, from the ceiling over it: a rose and a cord. */
function lampBlocks(P: Project, d: Device): Block[] {
  const { x, y, z } = devPos(P, d), what = { of: 'lamp', finish: 'dark', round: 'z', x, y, a: 0 } as const;
  return [{ ...what, w: 0.1, d: 0.1, z0: z - 0.024, z1: z }, { ...what, w: 0.012, d: 0.012, z0: z - LAMP_DROP, z1: z - 0.024 }];
}

/** Whether a device is not seen after the works: a кутия in a cavity, or anything on a wall over an Окачен таван. */
function inCavity(P: Project, d: Device): boolean {
  if (d.type === 'box') return !!boxInCavity(P, d);
  if (!d.wallId) return false;
  const p = placeFace(P, d, 0.05);
  return devPos(P, d).z > ceilingHeightAt(P, p.x, p.y) + CEIL_EPS;
}
/**
 * A part of a device: its middle is `u` to the right and `v` up from the middle of the device, as it is seen from the
 * Стая, it is `w` × `h`, and goes from `from` to `to` out of the surface the device is on.
 */
interface Part { u?: number; v?: number; w: number; h: number; from: number; to: number; round?: boolean }
/** Puts the parts of a device where it is: on the face of its wall or of the Обшивка before it, or on the ceiling. */
function mounted(P: Project, d: Device): (part: Part) => Solid & Pick<Block, 'round'> {
  const { x, y, z } = devPos(P, d), w = wallById(P, d.wallId);
  if (!w) return ({ u = 0, v = 0, round, ...p }) => ({ x: x + u, y: y + v, a: 0, w: p.w, d: p.h, z0: z - p.to, z1: z - p.from, ...(round ? { round: 'z' } : {}) });
  const side = d.side || 1, lining = liningAt(P, w.id, side, d.t ?? 0), out = lining ? lining.depth + BOARD : 0;
  // out of the wall is `d` of the box, and `w` goes to the right of who looks at it
  const n = wallN(w), a = Math.atan2(-n.x * side, n.y * side);
  return ({ u = 0, v = 0, round, ...p }) => {
    const at = wallOff(w, d.t ?? 0, side, out + (p.from + p.to) / 2);
    return { x: at.x + Math.cos(a) * u, y: at.y + Math.sin(a) * u, a, w: p.w, d: p.to - p.from, z0: z + v - p.h / 2, z1: z + v + p.h / 2, ...(round ? { round: 'd' } : {}) };
  };
}
function deviceBlocks(P: Project, d: Device): Block[] {
  const put = mounted(P, d), part = (finish: Finish, p: Part): Block => ({ of: 'device', finish, ...put(p) });
  switch (d.type) {
    case 'panel': return [part('plate', { w: 0.34, h: 0.46, from: 0, to: 0.03 }), part('plate', { w: 0.3, h: 0.42, from: 0.03, to: 0.036 }), part('dark', { u: 0.13, w: 0.012, h: 0.05, from: 0.036, to: 0.042 })];
    case 'box': return [part('plate', { w: 0.1, h: 0.1, from: 0, to: 0.006, round: true })];
    case 'outlet': return [part('plate', { w: PLATE, h: PLATE, from: 0, to: 0.012 }), part('dark', { w: 0.016, h: 0.016, from: 0.012, to: 0.014, round: true })];
    case 'frame': {
      const long = PLATE + (d.slots - 1) * PITCH, [w, h] = d.orient === 'v' ? [PLATE, long] : [long, PLATE];
      return [part('plate', { w, h, from: 0, to: 0.008 }), ...modulePlaces(d).flatMap(({ m, u, v, w, h }) => [
        // the line around a Модул and between its Клавиши
        part('recess', { u, v, w: w + 0.002, h: h + 0.002, from: 0.008, to: 0.009 }), ...(m.kind === 'switch' ? [] : (m.kind === 'lan' ? lanParts : socketParts)(u, v, w, h)).map(([finish, p]) => part(finish, p)),
      ])];
    }
    default: return [];
  }
}
/** A гнездо: its face, the well and the two holes in it. */
const socketParts = (u: number, v: number, w: number, h: number): [Finish, Part][] => [
  ['plate', { u, v, w, h, from: 0.009, to: 0.012 }], ['recess', { u, v, w: 0.04, h: 0.04, from: 0.012, to: 0.0125, round: true }],
  ...[-0.0095, 0.0095].map((x): [Finish, Part] => ['dark', { u: u + x, v, w: 0.005, h: 0.005, from: 0.0125, to: 0.013, round: true }]),
];
/** A LAN розетка: its face, and the port of RJ45 in it, with the slot under it for the catch of the plug. */
const lanParts = (u: number, v: number, w: number, h: number): [Finish, Part][] => [
  ['plate', { u, v, w, h, from: 0.009, to: 0.012 }], ['recess', { u, v, w: 0.02, h: 0.02, from: 0.012, to: 0.0125 }],
  ['dark', { u, v: v + 0.0015, w: 0.012, h: 0.009, from: 0.0125, to: 0.013 }], ['dark', { u, v: v - 0.0045, w: 0.006, h: 0.003, from: 0.0125, to: 0.013 }],
];
/** Where the Модули of a Рамка are in it and how big: from the left, or from the top of a вертикална one. */
function modulePlaces(d: Frame) {
  let slot = 0;
  return d.modules.map((m, module) => {
    const c = (slot + (m.size - 1) / 2 - (d.slots - 1) / 2) * PITCH, long = MODULE + (m.size - 1) * PITCH; slot += m.size;
    return d.orient === 'v' ? { m, module, u: 0, v: -c, w: MODULE, h: long } : { m, module, u: c, v: 0, w: long, h: MODULE };
  });
}
/** The Клавиши of a Рамка, those of one ключ side by side with a gap between them. */
function frameKeys(P: Project, d: Frame): VizKey[] {
  const put = mounted(P, d);
  return modulePlaces(d).flatMap(({ m, module, u, v, w, h }) => (m.kind === 'switch' ? m.keys.map((_, key): VizKey => {
    const each = w / m.keys.length;
    return { of: 'key', finish: 'plate', device: d.id, module, key, ...put({ u: u + (key - (m.keys.length - 1) / 2) * each, v, w: each - 0.002, h, from: 0.009, to: 0.014 }) };
  }) : []));
}
