// „Визуализация“ (spec #161): the Project and the state of the view turned into a description of what is drawn. The
// scene (viz/) only reads it: what is shown, where and of what finish is decided here. Pure functions of the Project.
import type { Device, Door, Frame, LampKind, Lining, NicheStrip, ProfileStrip, Project, Room, RoomKind, Strip, Wall } from './index.ts';
import { BOARD, liningAt } from './cavity.ts';
import { boxInCavity } from './cavityChecks.ts';
import { chain } from './chain.ts';
import { CEIL_EPS, WALL_T } from './constants.ts';
import { modulePlaces, overPlaces } from './frames.ts';
import { furnitureParts } from './furnitureShapes.ts';
import { bounds, ceilH, ceilingHeightAt, devPos, isNiche, isStrip, placeFace, roomArea, roomAt, roomName, wallById, wallLen, wallN, wallOff, wallPieces, wallPt, type Bounds, type XY } from './geometry.ts';
import { groupById, groupColour, groupKeys, groupMembers, hasKeys, keyAt } from './lighting.ts';
import { EYES, fromBlock, roomView, STEP } from './roomView.ts';
import { boardPieces, nicheOut, nicheSlot } from './niche.ts';
import { beamSolid, columnSolid, type Solid } from './structure.ts';
import { lampWatts, stripMiddle, stripMount, stripParts, type StripPart } from './strips.ts';
import { inPoly } from './util.ts';
import { groupRows, type VizRow } from './vizPresses.ts';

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
  /** how many `points` of лампи light what is around them (`lampLimit`): too many are slow on the device */
  limit: number;
  /** the лампи that shine only as a bulb since a група went off: they do not take its place until something else is looked at, for one Стая not to light up when another goes dark */
  bulbs: readonly string[];
}
/** How many лампи light when it is left to the device; a ЛЕД лента counts with each of its points. Measured on a computer, tried on one phone. */
export const LAMP_LIMIT = { computer: 12, phone: 8 };
/** How many лампи are to light, as chosen for the device: `auto` goes by `LAMP_LIMIT`, `all` is with no limit. */
export type LampChoice = 'auto' | 'all' | number;
/** The numbers offered beside `auto` and `all`. */
export const LAMP_COUNTS = [4, 8, 12, 16, 24, 32] as const;
/** The choice kept for the device or picked in the menu; `auto` when there is none or it is not offered here. */
export const lampChoiceOf = (kept: unknown): LampChoice => (kept === 'all' ? 'all' : LAMP_COUNTS.find((n) => String(n) === String(kept)) ?? 'auto');
/** The limit that a choice comes to. */
export const lampLimit = (choice: LampChoice, phone: boolean): number => (choice === 'all' ? Infinity : choice === 'auto' ? LAMP_LIMIT[phone ? 'phone' : 'computer'] : choice);
/** „Визуализация“ as a Project opens in it: in the evening, with every група on. */
export const freshViz = (look: Look): VizState => ({ look, eye: null, time: 'evening', off: [], from: null, limit: LAMP_LIMIT.computer, bulbs: [] });
/** Where a начин на показване opens: „Отвътре“ in the biggest Стая; from outside when there is none, and in the others. */
export function opening(P: Project, look: Look): VizState['eye'] {
  const rooms = look === 'inside' ? drawnRooms(P) : [];
  return rooms.length ? { room: rooms.reduce((a, b) => (roomArea(b) > roomArea(a) ? b : a)).id } : null;
}
/** Another начин на показване. The light and the групи stay; who is inside stays there in „Отвътре“, and goes out for the others. */
export const withLook = (P: Project, state: VizState, look: Look): VizState => ({ ...state, look, bulbs: [], eye: (look === 'inside' && state.eye) || opening(P, look) });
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
  /** the id of the Рамка it is of, when that has a ключ: it can be chosen */
  device?: string;
}
/**
 * What shines of a Лампа: the id of the device, its centre, its radius and its height. The bulb of a Пендел is a globe
 * that lights all round, and what it hangs on is in the blocks; a Луна is a flat disc in the ceiling and lights in a cone down.
 * A ЛЕД лента is the boxes of `glow`, and its centre is the middle of its line. One in a Ниша is not seen: what shines is the bottom of
 * its процеп up at the slab, and in „Нощна схема“, which has no ceilings, the line itself.
 */
export interface Lamp {
  id: string; kind: LampKind; x: number; y: number; z: number; r: number; h: number;
  /** only of a ЛЕД лента: what shines of it, a box for every straight part, long along `w` */
  glow?: Solid[];
  /** only of a ЛЕД лента: the straight parts its light comes from; `points` are on them */
  line?: { a: Point; b: Point }[];
  /** only of one in a Ниша: the way in the plan to the wall it washes, a unit vector. Each of `points` lights as its share of `line`, and nothing behind it, over the board */
  wall?: XY;
  /** only of one in a Ниша, under its board: the mouth of its процеп. It is not seen, but a press on it is on the лампа */
  mouth?: Solid;
  /** where its light comes from: one point, or a few along a ЛЕД лента, each with the same share of `watts` */
  points: Point[];
  /** its група is on */
  lit: boolean;
  /** it lights what is around it; one that is `lit` and does not is over the limit, and only its bulb or its line shines. A ЛЕД лента lights from all its points or from none. In „Рендер“ there is no limit */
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
/** A дъга of „Нощна схема“: between two neighbours in the line through a група, Клавиш or bulb, in its colour. */
export interface Arc { from: Point; to: Point; colour: string; /** the група is on */ on: boolean }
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
  /** how many `points` of the lamps can light at once, whichever are on */
  most: number;
  /** only in „Нощна схема“ */
  arcs: Arc[];
  /** the list of „Нощна схема“, empty in the others */
  rows: VizRow[];
}
export interface VizScene {
  light: VizLight;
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
/** How far under its ceiling the centre of the bulb of a Пендел is, and its radius, m. */
const LAMP_DROP = 0.38, BULB = 0.095;
/**
 * A Луна, m: the radius of its disc and of the ring around it, how far out of the ceiling each comes, and how much of the
 * disc is over it, for the light to be seen from above too, where no ceiling is drawn.
 */
const DOWNLIGHT = { r: 0.045, ring: 0.058, out: 0.01, ringOut: 0.006, over: 0.002 };
/**
 * A Профил, m: how wide it is and the light in it, how far a вграден one and its light come out of the board, and how high an
 * открит one is.
 */
const PROFILE = { w: 0.024, light: 0.014, trim: 0.002, out: 0.003, h: 0.015 };
/** A Ниша, m: how far over the bottom of its board and how far out of its edge the light comes from, and how thick what shines at the slab is. */
const NICHE = { over: 0.04, out: 0.005, glow: 0.004 };
/** How far under a Луна or a ЛЕД лента its light comes from, m. */
export const UNDER_LIGHT = 0.012;
/** A ЛЕД лента lights from a point for every so many metres begun, but from no fewer and no more than so many: all of them have a place in the smallest of `LAMP_COUNTS`. */
const STRIP_POINTS = { every: 1, min: 2, max: 4 };
/** A Рамка as it is made: its plate around one place, and a Модул in it, m. */
export const PLATE = 0.081, MODULE = 0.056;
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
    ...(scheme ? [] : lights.flatMap((d) => (isNiche(d) ? [] : isStrip(d) ? profileBlocks(P, d) : d.kind === 'downlight' ? downlightRing(P, d) : pendantBlocks(P, d)))),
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
    ceilings: scheme ? [] : [...rooms.map(({ pts }) => ({ pts, z: H })), ...P.ceilings.flatMap((c) => boardPieces(P, c).map((pts) => ({ pts, z: Math.min(c.h, H) })))].map((c) => ({ ...c, top: H, finish: 'white', stopsSun: !!eye })),
    size: { ...bounds(P), H },
    eye,
    rooms: inside ? rooms.map((r) => ({ id: r.id, name: roomName(P, r) })) : [],
    light: describeLight(P, state),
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
/** Where a лампа is and what of it shines, by its вид. */
function lampShape(P: Project, d: Extract<Device, { type: 'light' }>, scheme: boolean): Omit<Lamp, 'id' | 'kind' | 'lit' | 'lights' | 'watts' | 'colour'> {
  const { x, y, z } = isStrip(d) ? stripMiddle(P, d) : devPos(P, d), strip = { x, y, z, r: PROFILE.light / 2, h: PROFILE.out };
  switch (d.kind) {
    case 'pendant': return { x, y, z: z - LAMP_DROP, r: BULB, h: 2 * BULB, points: [{ x, y, z: z - LAMP_DROP }] };
    case 'downlight': return { x, y, z: z + (DOWNLIGHT.over - DOWNLIGHT.out) / 2, r: DOWNLIGHT.r, h: DOWNLIGHT.over + DOWNLIGHT.out, points: [{ x, y, z: z - DOWNLIGHT.out - UNDER_LIGHT }] };
    case 'profile': return { ...strip, glow: stripGlow(P, d), ...lightAlong(stripParts(P, d), profileOut(P, d) + PROFILE.out - PROFILE.trim + UNDER_LIGHT) };
    case 'niche': return { ...strip, ...nicheShape(P, d, scheme) };
  }
}
/** The light of the scene on its own, for when only the state changed. */
export function describeLight(P: Project, state: VizState): VizLight {
  const scheme = state.look === 'scheme', on = new Set(P.groups.filter((g) => groupKeys(P, g.id).length && !state.off.includes(g.id)).map((g) => g.id));
  const lamps = P.devices.filter((d) => d.type === 'light').map((d): Lamp => {
    const g = groupById(P, d.group);
    return { id: d.id, kind: d.kind, ...lampShape(P, d, scheme), lit: d.group !== null && on.has(d.group), lights: false, watts: lampWatts(P, d) || LAMP_WATTS, colour: scheme && g ? groupColour(g) : null };
  });
  const b = bounds(P), from = state.from ?? { x: (b.minx + b.maxx) / 2, y: (b.miny + b.maxy) / 2, z: 0 };
  const far = (l: Lamp) => Math.min(...l.points.map((p) => Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z)));
  const lit = lamps.filter((l) => l.lit), free = lit.filter((l) => !state.bulbs.includes(l.id));
  let places = state.limit;
  // with nothing else on, a лампа that waited lights after all; a ЛЕД лента with no place for all its points leaves them to what is farther
  for (const l of (free.length ? free : lit).sort((p, q) => far(p) - far(q))) if (l.points.length <= places) { l.lights = true; places -= l.points.length; }
  return { time: scheme ? 'night' : state.time, lamps, most: Math.min(state.limit, lamps.reduce((n, l) => n + l.points.length, 0)), arcs: scheme ? arcs(P, lamps, on) : [], rows: scheme ? groupRows(P, state.off) : [] };
}
/** One line through every група: from Клавиш to лампа to лампа, and to the other Клавиш when it has one. */
function arcs(P: Project, lamps: readonly Lamp[], on: ReadonlySet<string>): Arc[] {
  const bulbs = new Map(lamps.map((l) => [l.id, l])), keys = P.devices.flatMap((d) => (d.type === 'frame' && !inCavity(P, d) ? frameKeys(P, d) : []));
  return P.groups.flatMap((g) => {
    const own = keys.filter((k) => keyAt(P, { frameId: k.device, module: k.module, key: k.key })?.key.group === g.id).map((k): Point => ({ x: k.x, y: k.y, z: (k.z0 + k.z1) / 2 }));
    const lit = groupMembers(P, g.id).flatMap((m): Point[] => { const l = bulbs.get(m.id); return l ? [{ x: l.x, y: l.y, z: l.z }] : []; });
    const line = chain(own, lit);
    return line.slice(1).map((to, i): Arc => ({ from: line[i]!, to, colour: groupColour(g), on: on.has(g.id) }));
  });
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

/** The ring of a Луна on the ceiling it is set in. */
function downlightRing(P: Project, d: Device): Block[] {
  const { x, y, z } = devPos(P, d), size = 2 * DOWNLIGHT.ring;
  return [{ of: 'lamp', finish: 'plate', round: 'z', x, y, a: 0, w: size, d: size, z0: z - DOWNLIGHT.ringOut, z1: z }];
}
/** A box along a part of a ЛЕД лента, `w` wide, longer by half of that at each end for the corners to close. */
const along = ({ a, b }: StripPart, w: number, z0: number, z1: number): Solid =>
  ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, a: Math.atan2(b.y - a.y, b.x - a.x), w: Math.hypot(b.x - a.x, b.y - a.y) + w, d: w, z0, z1 });
/** How far down a Профил comes from its ceiling: an открит one hangs under it, a вграден one shows only its edge. */
export const profileOut = (P: Project, s: ProfileStrip): number => (stripMount(P, s) === 'surface' ? PROFILE.h : PROFILE.trim);
/** The Профил of a ЛЕД лента, along every part of it. */
function profileBlocks(P: Project, s: ProfileStrip): Block[] {
  const out = profileOut(P, s);
  return stripParts(P, s).map((p) => ({ of: 'lamp', finish: 'plate', ...along(p, PROFILE.w, p.z - out, p.z) }));
}
/** The light of a ЛЕД лента in a Профил: the line in the face of its Профил. It goes on up to the ceiling, for „Нощна схема“, which has no Профил, to show it too. */
function stripGlow(P: Project, s: ProfileStrip): Solid[] {
  const out = profileOut(P, s) + PROFILE.out - PROFILE.trim;
  return stripParts(P, s).map((p) => along(p, PROFILE.light, p.z - out, p.z + PROFILE.trim));
}
/** Where the light of a ЛЕД лента comes from, `down` m under its parts: from all along them, by points in the middle of equal shares of its line. */
function lightAlong(parts: readonly StripPart[], down: number): Pick<Lamp, 'line' | 'points'> & { line: { a: Point; b: Point }[] } {
  const line = parts.map(({ a, b, z }) => ({ a: { ...a, z: z - down }, b: { ...b, z: z - down } })), runs = line.map(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y)), L = runs.reduce((p, q) => p + q, 0);
  const n = Math.min(STRIP_POINTS.max, Math.max(STRIP_POINTS.min, Math.ceil(L / STRIP_POINTS.every - 1e-6)));
  const points = Array.from({ length: n }, (_, k): Point => {
    let left = L * (k + 0.5) / n, i = 0;
    while (i < runs.length - 1 && left > runs[i]!) left -= runs[i++]!;
    const { a, b } = line[i]!, t = runs[i] ? left / runs[i]! : 0;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z };
  });
  return { line, points };
}
/**
 * A ЛЕД лента in a Ниша: it lights from right over the edge of the board, on the side of the wall, so the board hides it from the Стая and the wall is
 * washed. In „Нощна схема“ it is drawn itself, as its board is not.
 */
function nicheShape(P: Project, s: NicheStrip, scheme: boolean): Pick<Lamp, 'r' | 'glow' | 'line' | 'points' | 'wall' | 'mouth'> {
  const H = ceilH(P), [part] = stripParts(P, s) as [StripPart], out = nicheOut(P, s), slot = nicheSlot(P, s), over = Math.min(NICHE.over, (H - part.z) / 2);
  const off = (p: XY): XY => ({ x: p.x + out.x * NICHE.out, y: p.y + out.y * NICHE.out });
  const light = { r: NICHE.out / 2, wall: out, ...lightAlong([{ ...part, a: off(part.a), b: off(part.b) }], -over) };
  if (scheme || slot.length < 4) return { ...light, glow: [along(part, PROFILE.light, part.z - PROFILE.out, part.z + PROFILE.trim)] };
  // as long as the лента: in an acute ъгъл the процеп goes on, but a box there would come out of the other wall
  const [p] = slot as [XY], { a, b } = part, d = (p.x - a.x) * out.x + (p.y - a.y) * out.y, mid = { x: (a.x + b.x + out.x * d) / 2, y: (a.y + b.y + out.y * d) / 2 };
  const box = (z0: number, z1: number): Solid => ({ ...mid, a: Math.atan2(b.y - a.y, b.x - a.x), w: Math.hypot(b.x - a.x, b.y - a.y), d, z0, z1 });
  // the mouth comes a little out of the board, for its middle to be seen from anywhere under it
  return { ...light, glow: [box(H - NICHE.glow, H)], mouth: box(part.z - 0.01, part.z + 0.005) };
}
/** What a Пендел hangs on, from the ceiling over it: a rose and a cord. */
function pendantBlocks(P: Project, d: Device): Block[] {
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
interface DevicePart { u?: number; v?: number; w: number; h: number; from: number; to: number; round?: boolean }
/** Puts the parts of a device where it is: on the face of its wall or of the Обшивка before it, or on the ceiling. */
function mounted(P: Project, d: Device): (part: DevicePart) => Solid & Pick<Block, 'round'> {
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
  const put = mounted(P, d), part = (finish: Finish, p: DevicePart): Block => ({ of: 'device', finish, ...(hasKeys(d) ? { device: d.id } : {}), ...put(p) });
  switch (d.type) {
    case 'panel': return [part('plate', { w: 0.34, h: 0.46, from: 0, to: 0.03 }), part('plate', { w: 0.3, h: 0.42, from: 0.03, to: 0.036 }), part('dark', { u: 0.13, w: 0.012, h: 0.05, from: 0.036, to: 0.042 })];
    case 'box': return [part('plate', { w: 0.1, h: 0.1, from: 0, to: 0.006, round: true })];
    case 'outlet': return [part('plate', { w: PLATE, h: PLATE, from: 0, to: 0.012 }), part('dark', { w: 0.016, h: 0.016, from: 0.012, to: 0.014, round: true })];
    case 'frame': {
      const [w, h] = overPlaces(d, d.slots, PLATE);
      return [part('plate', { w, h, from: 0, to: 0.008 }), ...modulePlaces(d).flatMap(({ m, u, v }) => { const [w, h] = overPlaces(d, m.size, MODULE); return [
        // the line around a Модул and between its Клавиши
        part('recess', { u, v, w: w + 0.002, h: h + 0.002, from: 0.008, to: 0.009 }), ...(m.kind === 'switch' ? [] : (m.kind === 'lan' ? lanParts : socketParts)(u, v, w, h)).map(([finish, p]) => part(finish, p)),
      ]; })];
    }
    default: return [];
  }
}
/** A гнездо: its face, the well and the two holes in it. */
const socketParts = (u: number, v: number, w: number, h: number): [Finish, DevicePart][] => [
  ['plate', { u, v, w, h, from: 0.009, to: 0.012 }], ['recess', { u, v, w: 0.04, h: 0.04, from: 0.012, to: 0.0125, round: true }],
  ...[-0.0095, 0.0095].map((x): [Finish, DevicePart] => ['dark', { u: u + x, v, w: 0.005, h: 0.005, from: 0.0125, to: 0.013, round: true }]),
];
/** A LAN розетка: its face, and the port of RJ45 in it, with the slot under it for the catch of the plug. */
const lanParts = (u: number, v: number, w: number, h: number): [Finish, DevicePart][] => [
  ['plate', { u, v, w, h, from: 0.009, to: 0.012 }], ['recess', { u, v, w: 0.02, h: 0.02, from: 0.012, to: 0.0125 }],
  ['dark', { u, v: v + 0.0015, w: 0.012, h: 0.009, from: 0.0125, to: 0.013 }], ['dark', { u, v: v - 0.0045, w: 0.006, h: 0.003, from: 0.0125, to: 0.013 }],
];
/** The Клавиши of a Рамка, those of one ключ side by side with a gap between them. */
function frameKeys(P: Project, d: Frame): VizKey[] {
  const put = mounted(P, d);
  return modulePlaces(d).flatMap(({ m, module, u, v }) => (m.kind === 'switch' ? m.keys.map((_, key): VizKey => {
    const [w, h] = overPlaces(d, m.size, MODULE), each = w / m.keys.length;
    return { of: 'key', finish: 'plate', device: d.id, module, key, ...put({ u: u + (key - (m.keys.length - 1) / 2) * each, v, w: each - 0.002, h, from: 0.009, to: 0.014 }) };
  }) : []));
}
