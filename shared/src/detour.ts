// The way of a Трасе laid for Claude past what is in it (spec #140, „Трасе“). Where it goes through a Греда, a Колона,
// a стоманобетонна стена or a Забранена зона it takes the shortest of the ways of „Избор при препятствие“ that
// makes no new Грешка of any Проверка; it never takes a Пробив, a way through the зона or one through a door.
// Drawing by hand asks the user instead (`walkCrossings`). Pure functions of the Project.
import type { Cable, CablePoint, CableSegment, Project, Wall } from './index.ts';
import { onWall } from './belts.ts';
import { CEIL_EPS } from './constants.ts';
import { clipBlock, faceBlocks, throughBlocks, type FaceBlock } from './faceBlocks.ts';
import { cableLength, ceilH, wallLen } from './geometry.ts';
import { crossingCheck, crossingVariants, MARGIN, obstacleName, onFace, segmentCrossings, type Crossing } from './obstacles.ts';
import { outlineOf, type Outline } from './outline.ts';
import { BESIDE, layRoute } from './route.ts';
import { cableSegments } from './segments.ts';
import { unresolvedValues, withValues } from './unresolved.ts';
import { checkReport, validate, type CheckRow } from './validate.ts';

/** What участък `i` of a Трасе goes through and may not. */
export interface Obstacle {
  i: number; kind: Crossing['kind'] | 'opening'; id: string;
  /** met on the ceiling, in the floor or across a wall: the crossing of the Проверки */
  crossing?: Crossing;
  /** met on the face of a wall, or straight through it; no Проверка looks for these */
  block?: FaceBlock; through?: boolean;
}
/** A way that was taken past an obstacle. */
export interface Passed { obstacle: Pick<Obstacle, 'kind' | 'id'>; label: string }
/** A way that was looked at and not taken: how it goes, the length of the whole Кабел with it, and why not. */
export interface Tried { ways: Passed[]; length: number; why: { obstacle: Obstacle; points: CablePoint[] } | { findings: CheckRow[] } }
/** What the Кабел would be along these points, with everything else about it as it will be written. */
export interface Draft { project(points: CablePoint[]): Project; segments(points: CablePoint[]): CableSegment[] }

export type Cleared =
  | { ok: true; points: CablePoint[]; passed: Passed[] }
  | {
    ok: false; points: CablePoint[]; obstacle: Obstacle; tried: Tried[];
    /** everything the Трасе goes through as asked, each once */
    all: Obstacle[];
    /** the Греда, Колона or стена in the way that an Отвор could be made in */
    hosts: Obstacle[];
    /** a Греда along the wall that the Трасе goes along inside: no Отвор helps there */
    inside: Obstacle | null;
    /** straight through all of them, m */
    straight: number;
  };

/** The most ways gone on with, and the most tried against the Проверки. */
const MAX_WAYS = 500, MAX_JUDGED = 40;
/** How many times a way may pass the same obstacle: one that keeps coming back to it leads nowhere. */
const MAX_SAME = 3;
/** A way under a Греда on a wall is looked at only after every one through an Отвор. */
const UNDER = 1000;

/** A Трасе looked at in the search: the asked one with some of its obstacles passed. */
interface Attempt {
  points: CablePoint[]; passed: Passed[];
  /** the crossings of Греди on the ceiling that follow the surface, and how much longer that makes it, m */
  over: ReadonlySet<string>; extra: number;
  /** how many Греди on a wall it goes under */
  under: number;
  /** the whole Кабел, m, and what the search goes by: the lowest first */
  length: number; rank: number;
}

const overKey = (c: Crossing) => `${c.id} ${c.at.x.toFixed(2)} ${c.at.y.toFixed(2)}`;
const uz = (P: Project, p: CablePoint) => { const o = onWall(P, p)!; return { u: o.t * wallLen(o.wall), z: o.z }; };

/** Whether the vertical that участък `i` is part of goes on to the ceiling. */
function toCeiling(P: Project, points: readonly CablePoint[], i: number, w: Wall): boolean {
  const { u } = uz(P, points[i]!), on = (p: CablePoint | undefined) => { const f = p && onWall(P, p); return !!f && f.wall.id === w.id && Math.abs(f.t * wallLen(w) - u) < 0.002 && f.side === onWall(P, points[i]!)!.side; };
  let a = i, b = i;
  while (on(points[a - 1])) a--;
  while (on(points[b + 1])) b++;
  return b > i && points.slice(a, b + 1).some((p) => uz(P, p).z >= ceilH(P) - CEIL_EPS);
}

/** What участък `i` goes through, but for the Пробиви the user has marked on it and the Греди it follows the surface of. */
function obstaclesOf(P: Project, points: CablePoint[], segments: CableSegment[], i: number, over: ReadonlySet<string>): Obstacle[] {
  const a = points[i]!, b = points[i + 1]!, all = segmentCrossings(P, { points }, i), drill = segments[i]?.drill;
  const out: Obstacle[] = all
    .filter((c) => !drill?.[c.id] && (c.kind === 'beam' ? !over.has(overKey(c)) : crossingCheck(P, { points, segments: [] }, i, c)))
    .map((crossing) => ({ i, kind: crossing.kind, id: crossing.id, crossing }));
  const fa = onFace(P, a), fb = onFace(P, b);
  if (!fa || !fb || fa.wall.id !== fb.wall.id) return out;
  const w = fa.wall, A = uz(P, a), B = uz(P, b), known = new Set(all.map((c) => c.id));
  const through = fa.side !== fb.side, level = Math.abs(A.u - B.u) > 0.002;
  const blocks = through ? throughBlocks(P, w, (A.u + B.u) / 2, (A.z + B.z) / 2) : faceBlocks(P, w, fa.side).filter((o) => clipBlock(o, A, B));
  for (const block of blocks) {
    if (known.has(block.id) || drill?.[block.id]) continue;
    // down from the ceiling behind a Греда along the wall: the Кабел follows its surface, as on the ceiling
    if (!through && block.kind === 'beam' && block.along && !level && toCeiling(P, points, i, w)) continue;
    out.push({ i, kind: block.kind, id: block.id, block, through });
  }
  return out;
}

/** What участък `i` of a Кабел as it is stored goes through and may not. A Греда on the ceiling is not in the way: it follows its surface. */
export const cableObstacles = (P: Project, c: Cable, i: number): Obstacle[] =>
  obstaclesOf(P, c.points, cableSegments(c), i, new Set()).filter((o) => !(o.kind === 'beam' && o.crossing));

/** A way past an obstacle: the points put in the участък; `over` the surface of a Греда on the ceiling or `under` one on a wall. */
interface Way { label: string; insert: CablePoint[]; over?: boolean; under?: boolean }
function waysPast(P: Project, points: CablePoint[], o: Obstacle, outline: Outline): Way[] {
  const a = points[o.i]!, b = points[o.i + 1]!, out: Way[] = [];
  if (o.kind === 'opening') return out;
  if (o.crossing) {
    for (const v of crossingVariants(P, { name: '', points, segments: [] }, o.i, o.crossing)) {
      // the Отвори are below, with the points on both sides of each
      const inside = v.insert.every((p) => (p.kind !== 'ceiling' && p.kind !== 'floor') || outline.has(p));
      if (inside && !v.drill && !v.check && !v.insert.some((p) => p.kind === 'hole')) out.push({ label: v.label, insert: v.insert, ...(o.kind === 'beam' ? { over: true } : {}) });
    }
  }
  const block = o.block, on = block && !o.through ? { A: uz(P, a), B: uz(P, b) } : null;
  /** the run comes from one side of the block on the wall and goes on past the other */
  const past = on && Math.max(on.A.u, on.B.u) >= block!.u1 + BESIDE && Math.min(on.A.u, on.B.u) <= block!.u0 - BESIDE;
  if (!block || o.through || past) {
    for (const h of P.holes) {
      if (h.hostId !== o.id) continue;
      const route = layRoute(P, [a, { kind: 'hole', holeId: h.id }, b], outline);
      if (route.ok) out.push({ label: `през ${h.status === 'permitted' ? 'разрешения ' : ''}Отвор ${h.name} (Ø ${Math.round(h.dia * 1000)} mm)`, insert: route.points.slice(1, -1) });
    }
  }
  const low = block?.kind === 'beam' ? block.z0 - MARGIN : 0;
  if (block && low > 0 && (o.through || past)) {
    const fa = onFace(P, a)!, fb = onFace(P, b)!, L = wallLen(fa.wall);
    const at = (u: number, z: number, side: 1 | -1): CablePoint => ({ kind: 'wall', wallId: fa.wall.id, t: u / L, z, side });
    if (o.through) out.push({ label: 'обход под нея', insert: [at(fa.t * L, low, fa.side), at(fb.t * L, low, fb.side)], under: true });
    else {
      const { A, B } = on!, us = A.u < B.u ? [block.u0 - BESIDE, block.u1 + BESIDE] : [block.u1 + BESIDE, block.u0 - BESIDE];
      const z = (u: number) => A.z + (B.z - A.z) * (u - A.u) / (B.u - A.u);
      out.push({ label: 'обход под нея', insert: [at(us[0]!, z(us[0]!), fa.side), at(us[0]!, low, fa.side), at(us[1]!, low, fa.side), at(us[1]!, z(us[1]!), fa.side)], under: true });
    }
  }
  return out;
}

/** The length with the Греди gone straight through, so that no way past them makes it shorter. */
function straightLength(P: Project, points: CablePoint[]): number {
  const drill = Object.fromEntries(P.beams.map((b) => [b.id, 1]));
  return cableLength(P, { name: '', points, segments: points.slice(1).map(() => ({ drill })) }).value;
}

function attemptOf(P: Project, a: Omit<Attempt, 'length' | 'rank'>): Attempt {
  const length = straightLength(P, a.points) + a.extra;
  return { ...a, length, rank: length + a.under * UNDER };
}

/** The first obstacle still in the way, a врата or a прозорец before the others of its участък; null when it is clear. */
function nextObstacle(P: Project, { points, over }: Attempt, draft: Draft): Obstacle | null {
  const segments = draft.segments(points);
  for (let i = 0; i < points.length - 1; i++) {
    const here = obstaclesOf(P, points, segments, i, over);
    if (here.length) return here.find((o) => o.kind === 'opening') ?? here[0]!;
  }
  return null;
}

/** The attempt gone on with past the obstacle, in each of the ways there are; not one that keeps coming back to it. */
function goPast(P: Project, from: Attempt, o: Obstacle, ways: readonly Way[]): Attempt[] {
  if (from.passed.filter((x) => x.obstacle.id === o.id).length >= MAX_SAME) return [];
  return ways.map((way) => attemptOf(P, {
    points: [...from.points.slice(0, o.i + 1), ...way.insert, ...from.points.slice(o.i + 1)],
    passed: [...from.passed, { obstacle: { kind: o.kind, id: o.id }, label: way.label }],
    over: way.over ? new Set([...from.over, overKey(o.crossing!)]) : from.over,
    extra: from.extra + (way.over ? 2 * P.beams.find((b) => b.id === o.id)!.depth : 0),
    under: from.under + (way.under ? 1 : 0),
  }));
}

/** The shortest way past everything that brings no new finding, else one with only new Предупреждения; null when there is none. */
function findWay(P: Project, asked: CablePoint[], draft: Draft): { found: Attempt | null; tried: Tried[] } {
  const outline = outlineOf(P), newFindings = freshFindings(draft.project(asked)), tried: Tried[] = [];
  const queue = [attemptOf(P, { points: asked, passed: [], over: new Set(), extra: 0, under: 0 })];
  let withWarnings: Attempt | null = null;
  for (let looked = 0, judged = 0; queue.length && looked < MAX_WAYS && judged < MAX_JUDGED; looked++) {
    queue.sort((a, b) => a.rank - b.rank);
    const attempt = queue.shift()!, { points, passed, length } = attempt, obstacle = nextObstacle(P, attempt, draft);
    if (obstacle) {
      const ways = waysPast(P, points, obstacle, outline);
      if (!ways.length) tried.push({ ways: passed, length, why: { obstacle, points } });
      queue.push(...goPast(P, attempt, obstacle, ways));
      continue;
    }
    // it only follows the surface of Греди: the Кабел is as asked, and so are its Проверки
    if (points.length === asked.length) return { found: attempt, tried };
    judged++;
    const findings = newFindings(draft.project(points));
    if (!findings.length) return { found: attempt, tried };
    const errors = findings.filter((x) => x.check.level === 'error' && !x.unresolved);
    // under a Греда that has no Отвор not even new Предупреждения are taken
    if (!errors.length && !attempt.under) withWarnings ??= attempt;
    else tried.push({ ways: passed, length, why: { findings: errors.length ? errors : findings } });
  }
  return { found: withWarnings, tried };
}

/** The points of the Трасе with what is in it passed the shortest way, or why that cannot be. */
export function clearRoute(P: Project, points: CablePoint[], draft: Draft): Cleared {
  const segments = draft.segments(points), obstacles = points.slice(1).flatMap((_, i) => obstaclesOf(P, points, segments, i, new Set()));
  if (!obstacles.length) return { ok: true, points, passed: [] };
  // a врата or a прозорец is never gone round: which way to take is Claude's to say
  const opening = obstacles.find((o) => o.kind === 'opening');
  if (opening) return refusal(P, points, obstacles, opening, []);
  const { found, tried } = findWay(P, points, draft);
  if (found) return { ok: true, points: found.points, passed: found.passed };
  const stopped = obstacles.find((o) => tried.some((t) => 'obstacle' in t.why && t.why.obstacle.id === o.id));
  return refusal(P, points, obstacles, stopped ?? obstacles.find((o) => !(o.crossing && o.kind === 'beam')) ?? obstacles[0]!, tried);
}

function refusal(P: Project, points: CablePoint[], obstacles: Obstacle[], obstacle: Obstacle, tried: Tried[]): Cleared {
  const all = obstacles.filter((o, k) => obstacles.findIndex((x) => x.id === o.id) === k), inside = obstacles.find((o) => o.block?.along && !o.through) ?? null;
  return {
    ok: false, points, obstacle, all, inside, tried: tried.sort((a, b) => a.length - b.length), straight: straightLength(P, points),
    hosts: obstacle.kind === 'opening' ? [] : all.filter((o) => ['beam', 'column', 'wall'].includes(o.kind) && o.id !== inside?.id),
  };
}

const keyOf = (check: string, sel: { id: string } | null, name: string, detail = '') => `${check} ${sel?.id ?? name}${check === 'К7' ? ' ' + detail : ''}`;
/** The Грешки and the Предупреждения of the Project, by Проверка and object; a fuller Отвор is another one. */
function findingsOf(P: Project): Map<string, CheckRow> {
  const r = checkReport(P);
  return new Map([...r.errors, ...r.warnings].map((x) => [keyOf(x.check.id, x.sel, x.name, x.detail), x]));
}
/**
 * What the Проверки find in a Project and not in `asked`, the Кабел as Claude gave it. With Нерешени стойности the
 * report goes through all their combinations, so one of them is looked at first: a Грешка is there in every one.
 */
function freshFindings(asked: Project): (P: Project) => CheckRow[] {
  const once = (P: Project) => { const v = unresolvedValues(P).filter((x) => x.options.length); return new Set(withValues(P, v, v.map((x) => x.options[0]!), () => validate(P)).map((f) => keyOf(f.check, f.sel, f.name, f.detail))); };
  const before = once(asked);
  let full: Map<string, CheckRow> | undefined;
  return (P) => {
    if ([...once(P)].every((k) => before.has(k))) return [];
    const was = full ??= findingsOf(asked);
    return [...findingsOf(P)].filter(([k]) => !was.has(k)).map(([, row]) => row);
  };
}

/** The obstacle by name: „Греда Г1“, „врата в стена С7“. */
export function obstacleText(P: Project, o: Pick<Obstacle, 'kind' | 'id'>): string {
  if (o.kind !== 'opening') return obstacleName(P, { kind: o.kind, id: o.id });
  const d = P.layout.doors.find((x) => x.id === o.id), w = P.layout.walls.find((x) => x.id === d?.wallId);
  return `${d?.kind === 'window' ? 'прозорец' : 'врата'} в стена ${w?.name ?? '?'}`;
}
