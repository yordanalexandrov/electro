// ЛЕД лента (#191, ADR 0006): a Лампа that is a line on the ceiling. Everything about its line is asked here and in geometry.ts
// (`stripLine`, `fedPoint`): its length, its мощност, its Драйвер (#192), the ceiling each part of it is on, how its Профил is mounted, and what it
// goes through (Л23). None of it is kept in the Project, so a changed Окачен таван changes it. Pure functions of the Project, but
// for the last ones, which change the лента they are given.
import { num, type Derived, type Lamp, type ProfileStrip, type Project, type Strip } from './index.ts';
import { ceilH, ceilingAt, cutPath, fedPoint, isNiche, isStrip, stripLine, wallLen, wallPieces, type XY, type XYZ } from './geometry.ts';
import { nicheCeiling, nicheLost } from './niche.ts';
import { clipBox, clipColumn, INSIDE } from './obstacles.ts';
import { beamSolid } from './structure.ts';

type Line = readonly (readonly [number, number])[];

/** The length of a line of points, m. */
export const lineLength = (line: Line): number => line.slice(1).reduce((L, [x, y], i) => L + Math.hypot(x - line[i]![0], y - line[i]![1]), 0);

/** The length of a ЛЕД лента along its line, m. */
export function stripLength(P: Project, s: Strip): Derived<number> {
  const line = stripLine(P, s), runs = line.slice(1).map((p, i) => lineLength([line[i]!, p])), value = lineLength(line);
  return {
    value,
    derivation: {
      what: 'Дължина на ЛЕД лента',
      formula: 'L = Σ отсечките на линията на лентата',
      calc: `L = ${runs.map((r) => num(r)).join(' + ')} = ${num(value)} м`,
      inputs: runs.map((r, i) => ({ name: `отсечка ${i + 1}`, value: `${num(r)} м`, source: { kind: 'field', label: `Линията на лампа ${s.name}` } })),
      guide: 'osvetlenie#лед-лента',
    },
  };
}

/** The length and the мощност of a line of `L` m at `perMetre` W/m, as they read while the лента is drawn. */
export const lineText = (L: number, perMetre: number): string => `${num(L)} м · ${num(L * perMetre, 0)} W`;

/** W/m the Bulgarian way: „10 W/m“, „9,6 W/m“. */
export const perMetre = (v: number): string => num(v).replace(/,?0+$/, '') + ' W/m';

/** The мощност of a ЛЕД лента, W: its length by its W/m. */
export function stripPower(P: Project, s: Strip): Derived<number> {
  const L = stripLength(P, s), value = L.value * s.wattsPerMetre;
  return {
    value,
    derivation: {
      what: 'Мощност на ЛЕД лента',
      formula: 'P = L × мощността на метър',
      calc: `P = ${num(L.value)} м × ${perMetre(s.wattsPerMetre)} = ${num(value, 0)} W`,
      inputs: [
        { name: 'L', value: `${num(L.value)} м`, source: { kind: 'calc', label: L.derivation.what } },
        { name: 'мощност на метър', value: perMetre(s.wattsPerMetre), source: { kind: 'field', label: `Мощност на метър на лампа ${s.name}` } },
      ],
      guide: 'osvetlenie#лед-лента',
    },
  };
}

/** The Драйвер of a ЛЕД лента: how many equal ones, and the size of each, W. */
export interface Driver { count: number; watts: number }
/** The sizes of a Драйвер 24 V, W. */
const DRIVER_SIZES = [30, 60, 100, 150, 200] as const;
const DRIVER_MAX = DRIVER_SIZES[DRIVER_SIZES.length - 1]!;
/** The запас of a Драйвер over the мощност of its лента. */
const DRIVER_RESERVE = 0.2;
/** A length comes out of square roots: a мощност a hair over a size is still at it, W. */
const HAIR = 1e-6;

/** „60 W“, or „2 × 150 W“ for several. */
export const driverText = (d: Driver): string => `${d.count > 1 ? `${d.count} × ` : ''}${d.watts} W`;

/**
 * The Драйвер of a ЛЕД лента: the smallest size that holds its мощност with the запас. Over the greatest size they are several
 * equal ones: as few as can be, each of the smallest size that holds its share.
 */
export function stripDriver(P: Project, s: Strip): Derived<Driver> {
  const p = stripPower(P, s), need = p.value * (1 + DRIVER_RESERVE);
  const count = Math.max(1, Math.ceil((need - HAIR) / DRIVER_MAX)), share = need / count;
  const value = { count, watts: DRIVER_SIZES.find((w) => w >= share - HAIR) ?? DRIVER_MAX };
  const watts = (v: number) => num(v).replace(/,?0+$/, '') + ' W', sizes = `${DRIVER_SIZES.slice(0, -1).join(', ')} или ${DRIVER_MAX} W`;
  return {
    value,
    derivation: {
      what: 'Драйвер на ЛЕД лента',
      formula: `P × ${num(1 + DRIVER_RESERVE, 1)}, нагоре до ${sizes}; над ${DRIVER_MAX} W – няколко еднакви`,
      calc: `P × ${num(1 + DRIVER_RESERVE, 1)} = ${watts(p.value)} × ${num(1 + DRIVER_RESERVE, 1)} = ${watts(need)}${count > 1 ? ` > ${DRIVER_MAX} W → ${count} × ${watts(share)}` : ''} → ${driverText(value)}`,
      inputs: [
        { name: 'P', value: watts(p.value), source: { kind: 'calc', label: p.derivation.what } },
        { name: 'Запас', value: `${num(DRIVER_RESERVE * 100, 0)} %`, source: { kind: 'rule', label: 'Драйверът да не работи на предела си' } },
        { name: 'Размери', value: sizes, source: { kind: 'standard', label: 'Обичайни размери на Драйвер 24 V в каталозите' } },
      ],
      guide: 'osvetlenie#драйвер',
    },
  };
}

/** The мощност of any Лампа, W: its own, or by the length of a ЛЕД лента. */
export const lampWatts = (P: Project, d: Lamp): number => (isStrip(d) ? stripPower(P, d).value : d.power);

/** A part of a ЛЕД лента on one ceiling: from `a` to `b`, at the height `z`; `ceilingId` is the Окачен таван, null on the slab. */
export interface StripPart { a: XY; b: XY; z: number; ceilingId: string | null }
const partLen = (p: StripPart): number => Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);

/** A ЛЕД лента cut where the ceiling over it changes, in order along it: one part or more for every отсечка of its line. */
export function stripParts(P: Project, s: Strip): StripPart[] {
  if (isNiche(s)) {
    // all of it is over the board of its own таван, whatever else is by its край
    const [a, b] = stripLine(P, s).map(([x, y]) => ({ x, y })) as [XY, XY], c = nicheCeiling(P, s);
    return [{ a, b, z: Math.min(c?.h ?? ceilH(P), ceilH(P)), ceilingId: s.ceilingId }];
  }
  const out: StripPart[] = [];
  for (const [a, b] of cutPath(stripLine(P, s), P.ceilings.map((c) => c.pts))) {
    const c = ceilingAt(P, (a.x + b.x) / 2, (a.y + b.y) / 2), ceilingId = c?.id ?? null, last = out[out.length - 1];
    // a cut at an edge of a ceiling another one is over changes nothing: the part goes on
    const straight = last && last.b.x === a.x && last.b.y === a.y && Math.abs((last.b.x - last.a.x) * (b.y - a.y) - (last.b.y - last.a.y) * (b.x - a.x)) < 1e-9;
    if (straight && last.ceilingId === ceilingId) last.b = b;
    else out.push({ a, b, z: c?.h ?? ceilH(P), ceilingId });
  }
  return out;
}

/** The place at a `share` of the length of a ЛЕД лента from its start, on the ceiling it is on there: 0.5 for its middle. */
export function stripAt(P: Project, s: Strip, share: number): XYZ {
  const parts = stripParts(P, s);
  let left = parts.reduce((L, p) => L + partLen(p), 0) * share;
  for (const p of parts) { const L = partLen(p); if (left <= L) { const k = L ? left / L : 0; return { x: p.a.x + (p.b.x - p.a.x) * k, y: p.a.y + (p.b.y - p.a.y) * k, z: p.z }; } left -= L; }
  return { ...fedPoint(P, s), z: ceilH(P) };
}

/** The middle of a ЛЕД лента along its line. */
export const stripMiddle = (P: Project, s: Strip): XYZ => stripAt(P, s, 0.5);

/** How a Профил is mounted: вграден in the gypsum board, when the whole of it is under an Окачен таван, else открит under the ceiling. */
export const stripMount = (P: Project, s: ProfileStrip): 'recessed' | 'surface' =>
  stripParts(P, s).some((p) => p.ceilingId === null && partLen(p) > INSIDE) ? 'surface' : 'recessed';
/** The two in words: in a line of the сметка, and where only one Профил is spoken of. */
export const STRIP_MOUNTS: Record<ReturnType<typeof stripMount>, { short: string; full: string }> = {
  recessed: { short: 'вграден', full: 'вграден в Окачения таван' }, surface: { short: 'открит', full: 'открит, под тавана' },
};

/** Why a ЛЕД лента does not go by its ceiling (Л23), as the finding says it: what its Профил goes through, or what became of its Ниша; null when it does. */
export const stripOff = (P: Project, s: Strip): string | null => (isNiche(s) ? nicheLost(P, s) : stripThrough(P, s));
/** What a Профил goes through: стени, Греди and стъпала between ceilings of different heights, as the finding says it; null for none. */
function stripThrough(P: Project, s: ProfileStrip): string | null {
  const parts = stripParts(P, s).filter((p) => partLen(p) > INSIDE), found = new Set<string>();
  const inside = (clip: [number, number] | null, p: StripPart) => !!clip && (clip[1] - clip[0]) * partLen(p) > INSIDE;
  for (const p of parts) {
    for (const w of P.layout.walls) {
      const L = wallLen(w), ux = (w.x2 - w.x1) / (L || 1), uy = (w.y2 - w.y1) / (L || 1), v = w.th / 2 - 0.001;
      const local = (q: XY): XY => ({ x: (q.x - w.x1) * ux + (q.y - w.y1) * uy, y: -(q.x - w.x1) * uy + (q.y - w.y1) * ux });
      if (wallPieces(P, w).some((o) => p.z > o.z0 + 0.001 && p.z <= o.z1 + 0.001 && inside(clipBox(local(p.a), local(p.b), o.a, -v, o.b, v), p))) found.add(`стена ${w.name}`);
    }
    for (const b of P.beams) {
      const o = beamSolid(b, ceilH(P));
      if (p.z > o.z0 + 0.001 && inside(clipColumn(o, p.a, p.b, -0.001), p)) found.add(`Греда ${b.name}`);
    }
  }
  parts.forEach((p, i) => { const q = parts[i + 1]; if (q && Math.abs(p.z - q.z) > 0.001) found.add(`стъпало между тавани на ${num(Math.max(p.z, q.z))} и ${num(Math.min(p.z, q.z))} м`); });
  return found.size ? `през ${[...found].join(', ')}` : null;
}

/** „Обърни“: the other край becomes the захранен one; the line and the Профил stay, and the Кабел follows. */
export function flipStrip(s: Strip): void { s.fed = s.fed === 'start' ? 'end' : 'start'; }

const mm = (v: number): number => Math.round(v * 1000) / 1000;
/** Moves the whole of a ЛЕД лента in a Профил; one in a Ниша goes with its таван (niche.ts). */
export function shiftStrip(s: ProfileStrip, dx: number, dy: number): void { s.line = s.line.map(([x, y]) => [mm(x + dx), mm(y + dy)]); }
/**
 * Moves point `i` of a ЛЕД лента to `to`; a край goes where `turned` puts it from the point beside it, for its отсечка to stay at
 * 0, 45 or 90°. It does not go onto the point beside it, for the лента to keep its length.
 */
export function dragStripPoint(P: Project, s: ProfileStrip, i: number, to: XY, turned: ((from: XY) => XY) | null): void {
  const line = stripLine(P, s), last = line.length - 1, beside = [line[i - 1], line[i + 1]].filter((p) => p !== undefined);
  const p = turned && (i === 0 || i === last) ? turned({ x: beside[0]![0], y: beside[0]![1] }) : to;
  if (beside.some((q) => lineLength([q, [p.x, p.y]]) <= INSIDE)) return;
  s.line[i] = [mm(p.x), mm(p.y)];
}
/** The points of a line to keep: to the millimetre, without one on the one before it. */
export function tidyLine(line: Line): [number, number][] {
  return line.map(([x, y]): [number, number] => [mm(x), mm(y)]).filter((p, i, all) => !i || lineLength([all[i - 1]!, p]) > INSIDE);
}
/** Moves a ЛЕД лента as a whole, its захранен край to (x, y). */
export function moveStripTo(P: Project, s: ProfileStrip, to: XY): void { const p = fedPoint(P, s); shiftStrip(s, to.x - p.x, to.y - p.y); }
