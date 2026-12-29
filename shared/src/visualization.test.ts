import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Module, type Project } from './index.ts';
import { groupColour } from './lighting.ts';
import { inPoly } from './util.ts';
import { describeScene, freshViz, LAMP_LIMIT, lampChoiceOf, lampLimit, lookOf, opening, type Block, type VizScene, type VizState, withLook } from './visualization.ts';
import { lampsNote, pressed, pressedAll, standing, frameFace, type Press } from './vizPresses.ts';

/** A wall W1 of 4 m along y = 0, 20 cm thick, in a flat 2,6 m high. */
function flat(): Project {
  const P = emptyProject();
  P.layout.H = 2.6;
  P.layout.walls.push({ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' });
  return P;
}
const scene = (P: Project): VizScene => describeScene(P, freshViz('model'));
/** What stands at the point (x, y) of the plan, `z` m over the floor. */
const at = (s: VizScene, x: number, y: number, z: number): Block['of'][] => s.blocks.filter((b) => {
  const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), n = Math.sin(b.a);
  return Math.abs(dx * c + dy * n) <= b.w / 2 && Math.abs(dy * c - dx * n) <= b.d / 2 && z >= b.z0 && z <= b.z1;
}).map((b) => b.of);

describe('Визуализация: „Бял макет“', () => {
  it('leaves a врата an open passage under its lintel', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    const s = scene(P);
    expect(at(s, 1, 0, 1)).toEqual([]);
    expect(at(s, 1, 0, 2.3)).toEqual(['wall']);
    expect(at(s, 2, 0, 1)).toEqual(['wall']);
  });

  it('puts glass in a прозорец, over the wall under it', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    const s = scene(P);
    expect(at(s, 2.8, 0, 1.6)).toEqual(['glass']);
    expect(at(s, 3, 0, 0.5)).toEqual(['wall']);
    expect(at(s, 3, 0, 2.4)).toEqual(['wall']);
    // the frame goes round it
    expect(at(s, 2.42, 0, 1.6)).toContain('frame');
  });

  it('shows Греди, Колони and walls of every Материал in one finish', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.12, material: 'concrete' }, { id: 'W3', name: 'W3', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.1, material: 'drywall' });
    P.beams.push({ id: 'b', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 });
    P.columns.push({ id: 'k', name: 'К1', x: 2, y: 1, w: 0.3, d: 0.3, a: 0 });
    const s = scene(P);
    // the Греда hangs from the ceiling, the Колона goes from the floor up
    expect([at(s, 2, 2, 2.4), at(s, 2, 2, 2.2)]).toEqual([['beam'], []]);
    expect([at(s, 2, 1, 0.1), at(s, 2, 1, 2.5)]).toEqual([['column'], ['column']]);
    expect(new Set(s.blocks.map((b) => b.finish)).size).toBe(1);
  });

  it('puts мебели as boxes of their size where they are, turned as they are', () => {
    const P = flat();
    // a диван 2 × 0,8 m turned by 90°: it is long along y
    P.layout.furniture.push({ name: 'Диван', x: 2, y: 2, w: 2, d: 0.8, h: 0.7, a: Math.PI / 2 });
    const s = scene(P);
    expect(at(s, 2, 2.9, 0.6)).toEqual(['furniture']);
    expect(at(s, 2.9, 2, 0.6)).toEqual([]);
    expect(at(s, 2, 2, 0.8)).toEqual([]);
  });

  it('has a floor of one finish in every Стая, and in the passages between them', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 }, { id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    // the Стаи end at the faces of the wall, as Sweet Home 3D has them
    P.layout.rooms.push(
      { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] },
      { id: 'r2', name: 'Баня', kind: 'bathroom', bonding: false, pts: [[0, -3], [4, -3], [4, -0.1], [0, -0.1]] },
    );
    const s = scene(P), floor = (x: number, y: number) => s.floors.some((f) => inPoly(f.pts, x, y));
    expect([floor(2, 1), floor(2, -1), floor(1, 0), floor(3, 0), floor(2, 5)]).toEqual([true, true, true, false, false]);
    expect(new Set(s.floors.map((f) => f.finish)).size).toBe(1);
  });

  it('says how big the flat is, for the view to take it all in', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.2, material: 'brick' });
    expect(scene(P).size).toMatchObject({ minx: 0, miny: 0, maxx: 4, maxy: 3, H: 2.6 });
  });

  it('is empty for an empty Проект, with a size to look at', () => {
    const s = scene(emptyProject());
    expect([s.blocks, s.floors]).toEqual([[], []]);
    expect(s.size.maxx).toBeGreaterThan(s.size.minx);
  });

  it('leaves the Проект as it was', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 }, { id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    P.devices.push({ id: 'f', name: 'Кл1', type: 'frame', wallId: 'W1', t: 0.5, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: null }] }] }, { id: 'l', name: 'Л1', type: 'light', kind: 'pendant', wallId: null, x: 2, y: 1, z: null, power: 10, ip: 'IP20', group: null });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3]], h: 2.35, insulation: false });
    const before = structuredClone(P);
    scene(P);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: инсталацията и таваните', () => {
  const lamp = (x: number, y: number): Device => ({ id: 'l', name: 'Л1', type: 'light', kind: 'pendant', wallId: null, x, y, z: null, power: 10, ip: 'IP20', group: null });

  it('hangs a лампа from the slab, and under an Окачен таван from it', () => {
    const P = flat();
    P.devices.push({ ...lamp(1, 1), id: 'l1' }, { ...lamp(3, 1), id: 'l2' });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
    const s = scene(P), [free, under] = s.light.lamps;
    expect([free!.id, free!.x, free!.y, under!.id, under!.x, under!.y]).toEqual(['l1', 1, 1, 'l2', 3, 1]);
    // the cord goes up to what it hangs from, and no further
    expect([at(s, 1, 1, 2.59), at(s, 3, 1, 2.34), at(s, 3, 1, 2.36)]).toEqual([['lamp'], ['lamp'], []]);
    expect(under!.z).toBeCloseTo(free!.z - 0.25);
    expect(under!.z).toBeLessThan(2.35);
  });

  it('has a Луна as a flat disc in the ceiling it is set in, and nothing hanging', () => {
    const P = flat();
    P.devices.push({ ...lamp(1, 1), id: 'p' }, { ...lamp(3, 1), id: 'l', kind: 'downlight' } as Device);
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
    const s = scene(P), [pendant, luna] = s.light.lamps;
    expect([pendant!.kind, luna!.kind]).toEqual(['pendant', 'downlight']);
    // it comes out of the board by no more than 2 cm, and is flat: a Пендел is as high as it is wide
    expect(luna!.z - luna!.h / 2).toBeGreaterThan(2.33);
    expect(luna!.z - luna!.h / 2).toBeLessThan(2.35);
    expect(luna!.h).toBeLessThan(luna!.r / 2);
    expect(pendant!.h).toBeCloseTo(2 * pendant!.r);
    expect([at(s, 3, 1, 2.2), at(s, 1, 1, 2.4)]).toEqual([[], ['lamp']]);
  });

  describe('ЛЕД лента в Профил (#191)', () => {
    /** Two групи with a Клавиш each: „hol“ has a Пендел at (3, 2,5) and the лента, 3,5 m with a bend, half of it under a lower Окачен таван. */
    function withStrip(): Project {
      const P = flat();
      P.groups.push({ id: 'hol', name: 'Хол' });
      P.devices.push({ id: 'f', name: 'Кл1', type: 'frame', wallId: 'W1', t: 0.5, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: 'hol' }] }] });
      P.devices.push({ ...lamp(3, 2.5), id: 'p', group: 'hol' } as Device, { id: 's', name: 'ЛЕД1', type: 'light', kind: 'profile', wallId: null, z: null, line: [[1, 1], [3, 1], [3, 2]], wattsPerMetre: 10, fed: 'start', driverPlace: '', ip: 'IP20', group: 'hol' });
      return P;
    }
    const glows = (s: VizScene, x: number, y: number) => s.light.lamps.flatMap((l) => l.glow ?? []).filter((b) => Math.hypot(x - b.x, y - b.y) <= b.w / 2 && Math.abs((x - b.x) * Math.sin(b.a) - (y - b.y) * Math.cos(b.a)) < 0.005);

    it('is a shining line along its Профил, and nothing hangs', () => {
      const s = scene(withStrip());
      expect([glows(s, 1.5, 1).length, glows(s, 2.9, 1).length, glows(s, 3, 1.6).length, glows(s, 2, 2).length]).toEqual([1, 1, 1, 0]);
      expect(s.light.lamps.filter((l) => l.id === 's')).toHaveLength(1);
      expect([at(s, 2, 1, 2.59), at(s, 2, 1, 2.5)]).toEqual([['lamp'], []]);
    });

    it('is at the ceiling each part of it is on, вграден out of the board by no more than 5 mm', () => {
      const P = withStrip();
      P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
      expect([glows(scene(P), 1.5, 1)[0]!.z0 > 2.55, glows(scene(P), 2.5, 1)[0]!.z0 < 2.35]).toEqual([true, true]);
      P.ceilings[0]!.pts = [[0, 0], [4, 0], [4, 3], [0, 3]];
      const low = Math.min(...glows(scene(P), 1.5, 1).map((b) => b.z0));
      expect([low > 2.345, low < 2.35]).toEqual([true, true]);
    });

    const strip = (s: VizScene) => s.light.lamps.find((l) => l.id === 's')!;
    const spots = (s: VizScene) => strip(s).points.map((p) => [p.x, p.y].map((v) => Math.round(v * 1000) / 1000));
    /** The flat with the лента straight along y = 1, from x = 0 to `x` m, and the Пендел at (3, 2,5). */
    const straight = (x: number): Project => { const P = withStrip(); for (const d of P.devices) if (d.type === 'light' && d.kind === 'profile') d.line = [[0, 1], [x, 1]]; return P; };

    it('lights from a point for every metre begun, in the middle of its share of the line, round the bend too', () => {
      expect(spots(scene(withStrip()))).toEqual([[1.5, 1], [2.5, 1], [3, 1.5]]);
      // from two points even when it is short, and from no more than four
      expect(spots(scene(straight(0.8)))).toEqual([[0.2, 1], [0.6, 1]]);
      expect(spots(scene(straight(12)))).toEqual([[1.5, 1], [4.5, 1], [7.5, 1], [10.5, 1]]);
      // a Пендел lights from one, its bulb
      const [p] = scene(withStrip()).light.lamps;
      expect(p!.points).toEqual([{ x: p!.x, y: p!.y, z: p!.z }]);
    });

    it('lights from right under its Профил, at the ceiling each point is on', () => {
      const P = withStrip();
      P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
      const z = strip(scene(P)).points.map((p) => p.z);
      expect([z[0]! < 2.585, z[0]! > 2.55, z[1]! < 2.347, z[1]! > 2.32, z[2]]).toEqual([true, true, true, true, z[1]]);
    });

    it('is the stronger the longer it is, with the same W/m', () => {
      expect([1, 3, 12].map((x) => Math.round(strip(scene(straight(x))).watts))).toEqual([10, 30, 120]);
    });

    it('counts with every point of it in „Осветяват най-много“, and as one лампа in what is said', () => {
      const light = (limit: number) => describeScene(withStrip(), { ...freshViz('model'), limit, from: { x: 1, y: 1, z: 2.6 } }).light;
      const on = (limit: number) => light(limit).lamps.filter((l) => l.lights).map((l) => l.id);
      expect([on(4), light(4).most, lampsNote(light(4).lamps)]).toEqual([['p', 's'], 4, 'Светят 2 лампи']);
      // the Пендел has no place left by the three of the лента, which is nearer
      expect([on(3), light(3).most, lampsNote(light(3).lamps)]).toEqual([['s'], 3, 'Светят 2 лампи: 1 осветява, 1 е само крушка']);
      // with all its points or with none: then it is only a line, and what is farther takes the places
      expect([on(2), light(2).most, lampsNote(light(2).lamps)]).toEqual([['p'], 2, 'Светят 2 лампи: 1 осветява, 1 е само линия']);
      expect(light(2).lamps.every((l) => l.lit)).toBe(true);
      // „Рендер“ has no limit
      expect(lampsNote(light(2).lamps, true)).toBe('Светят 2 лампи');
    });

    it('is as near as the nearest point of it, not as its middle', () => {
      const P = straight(12), s = describeScene(P, { ...freshViz('model'), limit: 4, from: { x: 1.5, y: 1, z: 2.6 } });
      expect(s.light.lamps.filter((l) => l.lights).map((l) => l.id)).toEqual(['s']);
    });

    it('goes on and off with its група, and one that was only a line does not light up when another група goes off', () => {
      const P = withStrip(), state: VizState = { ...freshViz('model'), limit: 3, from: { x: 3, y: 2.5, z: 2.2 } }, lights = (st: VizState) => describeScene(P, st).light.lamps.map((l) => [l.id, l.lit, l.lights]);
      const off = pressed(P, state, { lamp: 's' });
      expect(off.message).toBe('Група Хол: изключена');
      expect(lights(off.state).map((l) => l[1])).toEqual([false, false]);
      // another лампа in the place of the third point
      P.groups.push({ id: 'masa', name: 'Маса' });
      const f = P.devices.find((d) => d.type === 'frame')!; if (f.type === 'frame' && f.modules[0]!.kind === 'switch') f.modules[0]!.keys.push({ group: 'masa' });
      for (const id of ['m1', 'm2']) P.devices.push({ ...lamp(3, 2.6), id, group: 'masa' } as Device);
      expect(lights(state).map((l) => l[2])).toEqual([true, false, true, true]);
      const dark = pressed(P, state, { group: 'masa' }).state;
      expect(lights(dark).map((l) => l[2])).toEqual([true, false, false, false]);
      expect(lights({ ...dark, limit: 4, bulbs: [] }).map((l) => l[2])).toEqual([true, true, false, false]);
    });

    it('has its дъга in „Нощна схема“ from the middle of its line, in the colour of its група', () => {
      const P = withStrip(), s = describeScene(P, freshViz('scheme')), strip = s.light.lamps.find((l) => l.id === 's')!;
      expect([strip.x, strip.y]).toEqual([2.5, 1]);
      expect(strip.colour).toBe(groupColour(P.groups[0]!));
      expect(s.light.arcs.some((a) => [a.from, a.to].some((p) => p.x === 2.5 && p.y === 1))).toBe(true);
    });
  });

  describe('ЛЕД лента в Ниша (#194)', () => {
    /** The flat with a таван at 2,35 m all over it, from the face of W1 at y = 0,1, and a лента along it from x = 1 to x = 3, in the група of a Клавиш. */
    function withNiche(): Project {
      const P = flat();
      P.groups.push({ id: 'hol', name: 'Хол' });
      P.devices.push({ id: 'f', name: 'Кл1', type: 'frame', wallId: 'W1', t: 0.5, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: 'hol' }] }] });
      P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]], h: 2.35, insulation: false });
      P.devices.push({ id: 's', name: 'ЛЕД1', type: 'light', kind: 'niche', wallId: null, z: null, ceilingId: 'c', edge: 0, corners: 4, from: 0.25, to: 0.75, gap: 0.1, wattsPerMetre: 10, fed: 'start', driverPlace: '', ip: 'IP20', group: 'hol' });
      return P;
    }
    const low = (s: VizScene, x: number, y: number) => s.ceilings.filter((c) => c.z < 2.5 && inPoly(c.pts, x, y)).length;
    const strip = (s: VizScene) => s.light.lamps.find((l) => l.id === 's')!;

    it('has its процеп open in the board, 10 cm from the wall and only along the лента; the outline of the таван stays', () => {
      const P = withNiche(), pts = structuredClone(P.ceilings[0]!.pts), s = scene(P);
      expect([low(s, 2, 0.15), low(s, 1.05, 0.19), low(s, 2, 0.21), low(s, 0.95, 0.15), low(s, 3.05, 0.15), low(s, 2, 2)]).toEqual([0, 0, 1, 1, 1, 1]);
      expect(P.ceilings[0]!.pts).toEqual(pts);
      const d = P.devices.at(-1)!; if (d.type === 'light' && d.kind === 'niche') d.gap = 0.3;
      expect([low(scene(P), 2, 0.35), low(scene(P), 2, 0.45)]).toEqual([0, 1]);
    });

    it('has a процеп along each of two краища that meet, and in a таван that is not convex', () => {
      const P = withNiche(), d = P.devices.at(-1)!;
      // Г-образен: the край 4 → 5 is out in the Стая
      P.ceilings[0]!.pts = [[0, 0.1], [4, 0.1], [4, 3], [2, 3], [2, 1.5], [0, 1.5]];
      P.layout.walls.push({ id: 'W9', name: 'С9', x1: -0.1, y1: 0, x2: -0.1, y2: 3, th: 0.2, material: 'brick' });
      Object.assign(d, { corners: 6, from: 0, to: 1 });
      P.devices.push({ ...structuredClone(d), id: 's2', edge: 5 } as Device);
      const s = scene(P);
      expect([low(s, 2, 0.15), low(s, 0.05, 1), low(s, 0.05, 0.15), low(s, 0.5, 0.5), low(s, 3, 2.5), low(s, 1, 2)]).toEqual([0, 0, 0, 1, 1, 0]);
    });

    it('has its light only as long as the лента is where two краища meet at an acute ъгъл, and no piece of board is left in the ъгъл', () => {
      const P = withNiche(), d = P.devices.at(-1)!;
      // 45° at (0, 0,1), with a процеп of 50 cm
      P.ceilings[0]!.pts = [[0, 0.1], [4, 0.1], [4, 4.1]]; Object.assign(d, { corners: 3, from: 0, to: 1, gap: 0.5 });
      const s = scene(P), l = strip(s);
      expect([low(s, 0.05, 0.12), low(s, 0.45, 0.3), low(s, 0.55, 0.3), low(s, 3.9, 0.3), low(s, 2, 0.65)]).toEqual([0, 0, 0, 0, 1]);
      expect([l.line![0]!.a.x, l.line![0]!.b.x, l.watts].map((v) => Math.round(v * 100) / 100)).toEqual([0.5, 4, 35]);
      for (const b of [...l.glow!, l.mouth!]) expect([b.x - b.w / 2, b.x + b.w / 2].map((v) => Math.round(v * 100) / 100)).toEqual([0.5, 4]);
    });

    it('lights the wall from over the edge of the board and is not seen itself: only the bottom of the процеп shines', () => {
      const s = scene(withNiche()), l = strip(s);
      expect(l.wall!.y).toBeCloseTo(-1);
      expect(l.points.map((p) => [Math.round(p.x * 100) / 100, p.y > 0.17 && p.y < 0.2, p.z > 2.36 && p.z < 2.5])).toEqual([[1.5, true, true], [2.5, true, true]]);
      expect([l.line![0]!.a.x, l.line![0]!.b.x]).toEqual([1, 3]);
      // up at the slab, over the board, and no Профил
      expect(l.glow!.map((b) => [b.x, b.w, b.z0 > 2.55, b.z1 <= 2.6])).toEqual([[2, 2, true, true]]);
      expect(at(s, 2, 0.2, 2.34)).toEqual([]);
      expect(l.watts).toBe(20);
    });

    it('goes on and off by a press on its процеп, whose mouth is at the board', () => {
      const P = withNiche(), l = strip(scene(P));
      expect([l.mouth!.x, l.mouth!.w, l.mouth!.z0 < 2.35, l.mouth!.z1 > 2.35]).toEqual([2, 2, true, true]);
      expect([l.mouth!.y, l.mouth!.d].map((v) => Math.round(v * 1000) / 1000)).toEqual([0.15, 0.1]);
      const off = pressed(P, freshViz('model'), { lamp: 's' });
      expect(off.message).toBe('Група Хол: изключена');
      expect(strip(describeScene(P, off.state)).lit).toBe(false);
    });

    it('follows the height of its таван, and without a група nothing lights it', () => {
      const P = withNiche(); P.ceilings[0]!.h = 2.1;
      const d = P.devices.at(-1)!; if (d.type === 'light') d.group = null;
      expect(strip(scene(P)).points.every((p) => p.z > 2.1 && p.z < 2.2)).toBe(true);
      expect(strip(scene(P)).lit).toBe(false);
    });

    it('takes a place in „Осветяват най-много“ for each of its points', () => {
      const lights = (limit: number) => strip(describeScene(withNiche(), { ...freshViz('model'), limit })).lights;
      expect([lights(2), lights(1)]).toEqual([true, false]);
    });

    it('is a line in „Нощна схема“, where the тавани are not drawn', () => {
      const l = strip(describeScene(withNiche(), freshViz('scheme')));
      expect(l.glow!.map((b) => [b.x, Math.round(b.w * 10) / 10, b.z1 < 2.45])).toEqual([[2, 2, true]]);
    });
  });

  it('has a ceiling over every Стая, and an Окачен таван at its height with its edge up to the slab', () => {
    const P = flat();
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0.1], [4, 0.1], [4, 3], [2, 3]], h: 2.35, insulation: false });
    const over = (x: number, y: number) => scene(P).ceilings.filter((c) => inPoly(c.pts, x, y)).map((c) => [c.z, c.top]);
    expect(over(1, 1)).toEqual([[2.6, 2.6]]);
    expect(over(3, 1)).toContainEqual([2.35, 2.6]);
    expect(over(5, 1)).toEqual([]);
  });

  it('shows an Обшивка as thick as its cavity and board, open where the wall is', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.5, w: 1, h: 1.4, kind: 'window', z: 0.9 });
    // from 1 to 3 m along the wall, whose face is at y = 0,1: 5 cm of cavity and 1,25 cm of board
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false });
    const s = scene(P);
    expect([at(s, 1.2, 0.16, 1.5), at(s, 1.2, 0.17, 1.5), at(s, 0.9, 0.15, 1.5), at(s, 1.2, -0.15, 1.5)]).toEqual([['lining'], [], [], []]);
    expect([at(s, 2, 0.15, 0.5), at(s, 2, 0.15, 1.5), at(s, 2, 0.15, 2.5)]).toEqual([['lining'], [], ['lining']]);
  });

  const onWall = { wallId: 'W1', t: 0.5, side: 1 };
  const frame = (modules: Module[], more: Partial<Extract<Device, { type: 'frame' }>> = {}): Device =>
    ({ id: 'f', name: 'Кл1', type: 'frame', ...onWall, z: 1, slots: modules.length, ip: 'IP20', orient: 'h', modules, ...more });
  const socket: Module = { kind: 'socket', size: 1, socket: 'schuko' }, keys = (n: number): Module => ({ kind: 'switch', size: 1, keys: Array.from({ length: n }, () => ({ group: null })) });

  it('has both Клавиши of a двуклавишен ключ, side by side as they are seen from the Стая', () => {
    const P = flat();
    P.devices.push(frame([keys(2)]));
    // from y > 0 the left is towards x = 0; from the other face it is the other way round
    const xs = () => scene(P).keys.map((k) => [k.device, k.module, k.key, Math.sign(Math.round((k.x - 2) * 1000))]);
    expect(xs()).toEqual([['f', 0, 0, -1], ['f', 0, 1, 1]]);
    for (const k of scene(P).keys) { expect(k.y).toBeGreaterThan(0.1); expect(k.y).toBeLessThan(0.13); expect((k.z0 + k.z1) / 2).toBeCloseTo(1); }
    P.devices[0]!.side = -1;
    expect(xs()).toEqual([['f', 0, 0, 1], ['f', 0, 1, -1]]);
    expect(scene(P).keys.every((k) => k.y < -0.1)).toBe(true);
  });

  it('puts the Модули of a вертикална Рамка one under the other, and of a хоризонтална one beside the other', () => {
    const P = flat();
    P.devices.push(frame([keys(1), socket], { orient: 'v' }));
    const plate = () => { const s = scene(P), k = s.keys[0]!; return { key: [Math.round((k.x - 2) * 100), Math.round(((k.z0 + k.z1) / 2 - 1) * 100)], up: at(s, 2, 0.105, 1.07), beside: at(s, 2.07, 0.105, 1) }; };
    // 71 mm from the middle of one place to the next: the first of two is 3,55 cm off the middle
    expect(plate()).toEqual({ key: [0, 4], up: ['device'], beside: [] });
    P.devices = [frame([keys(1), socket])];
    expect(plate()).toEqual({ key: [-4, 0], up: [], beside: ['device'] });
  });

  it('shows a LAN розетка with one square port, and a гнездо with two round holes', () => {
    const P = flat(), dark = (m: Module) => { P.devices = [frame([m])]; return scene(P).blocks.filter((b) => b.finish === 'dark'); };
    const port = dark({ kind: 'lan', size: 1 });
    expect(port.every((b) => !b.round && Math.abs(b.x - 2) < 0.001 && b.y > 0.1)).toBe(true);
    // the port of RJ45 is about 12 mm wide, and under it is the slot for the catch of the plug
    expect(port.map((b) => Math.round(b.w * 1000))).toEqual([12, 6]);
    expect(port[1]!.z1).toBeCloseTo(port[0]!.z0);
    expect(dark(socket).map((b) => b.round)).toEqual(['d', 'd']);
  });

  it('puts a Рамка behind an Обшивка on the face of it', () => {
    const P = flat();
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0, t2: 1, depth: 0.05, insulation: false });
    P.devices.push(frame([keys(1)]));
    expect(scene(P).keys[0]!.y).toBeGreaterThan(0.1625);
  });

  it('shows Табла, Изводи and капаци на кутии where they are, on a wall and on the ceiling', () => {
    const P = flat(), base = { ...onWall, name: '' };
    P.devices.push(
      { ...base, id: 'p', type: 'panel', t: 0.25, z: 1.5 }, { ...base, id: 'o', type: 'outlet', t: 0.5, z: 1.1, ip: 'IP20', group: null }, { ...base, id: 'b', type: 'box', t: 0.75, z: 2.4 },
      { id: 'o2', name: '', type: 'outlet', wallId: null, x: 1, y: 1, z: null, ip: 'IP20', group: null }, { id: 'b2', name: '', type: 'box', wallId: null, x: 3, y: 1, z: null },
    );
    const s = scene(P), here = (x: number, y: number, z: number) => at(s, x, y, z).includes('device');
    expect([here(1, 0.101, 1.5), here(2, 0.101, 1.1), here(3, 0.101, 2.4), here(1, 1, 2.599), here(3, 1, 2.599)]).toEqual([true, true, true, true, true]);
    expect([here(1, 0.101, 1), here(2, 0.101, 1.5), here(2, 1, 2.599)]).toEqual([false, false, false]);
  });

  it('leaves out a кутия over an Окачен таван or behind an Обшивка: it is not seen after the works', () => {
    const P = flat(), box = (id: string, more: Partial<Device>) => ({ id, name: id, type: 'box', wallId: null, z: null, ...more }) as Device;
    P.devices.push(box('b1', { x: 3, y: 1 }), box('b2', { ...onWall, t: 0.75, z: 2.45 }), box('b3', { ...onWall, t: 0.25, side: -1, z: 2.4 }));
    const shown = () => scene(P).blocks.some((b) => b.of === 'device');
    expect(shown()).toBe(true);
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: -1, t1: 0, t2: 0.5, depth: 0.05, insulation: false });
    expect(shown()).toBe(false);
  });

  it('shows no Кабели, Отвори and Забранени зони', () => {
    const P = flat();
    P.layout.walls[0]!.material = 'concrete';
    const before = scene(P);
    P.holes.push({ id: 'h', name: 'О1', host: 'wall', hostId: 'W1', t: 0.5, z: 2, dia: 0.05, status: 'existing', reason: '' });
    P.zones.push({ id: 'z', name: 'З1', reason: 'тръби', on: 'wall', wallId: 'W1', side: 1, t1: 0.2, t2: 0.4, z1: 0, z2: 2 });
    P.cables.push({ id: 'c', name: 'К1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'wall', wallId: 'W1', t: 0.1, z: 2.4 }, { kind: 'ceiling', x: 2, y: 1 }] });
    expect(scene(P)).toEqual(before);
  });
});

/**
 * The flat with Осветителни групи: „Хол“ with Л1 and Л2, switched from К1 and К2 (девиаторно); „Маса“ with Л3, on the second
 * Клавиш of К1; „Баня“ with only the Извод of a вентилатор, on К3; „Килер“ with Л4 and no Клавиш; Л5 in no група; К4 with no група.
 */
function lit(): Project {
  const P = flat(), groups = { hol: 'Хол', masa: 'Маса', banya: 'Баня', kiler: 'Килер' };
  for (const [id, name] of Object.entries(groups)) P.groups.push({ id, name });
  const lamp = (id: string, x: number, group: string | null, power = 10): Device => ({ id, name: id, type: 'light', kind: 'pendant', wallId: null, x, y: 1, z: null, power, ip: 'IP20', group });
  const frame = (id: string, t: number, ...keys: (string | null)[]): Device =>
    ({ id, name: id, type: 'frame', wallId: 'W1', t, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: keys.map((group) => ({ group })) }] });
  P.devices.push(lamp('Л1', 0.5, 'hol'), lamp('Л2', 1.5, 'hol'), lamp('Л3', 2.5, 'masa'), lamp('Л4', 3.5, 'kiler'), lamp('Л5', 3.9, null),
    frame('К1', 0.2, 'hol', 'masa'), frame('К2', 0.4, 'hol'), frame('К3', 0.6, 'banya'), frame('К4', 0.8, null),
    { id: 'И1', name: 'И1', type: 'outlet', wallId: 'W1', t: 0.9, side: 1, z: 2.2, ip: 'IP20', group: 'banya' });
  return P;
}
const shining = (P: Project, state: VizState): string[] => describeScene(P, state).light.lamps.filter((l) => l.lit).map((l) => l.id);

describe('Визуализация: Клавиши и лампи', () => {
  it('opens in the evening with the групи on; a лампа with no група and a група with no Клавиш stay dark', () => {
    const state = freshViz('model');
    expect(state.time).toBe('evening');
    expect(shining(lit(), state)).toEqual(['Л1', 'Л2', 'Л3']);
  });

  const key = (device: string, n = 0): Press => ({ key: { device, module: 0, key: n } });
  /** What shines after each press in turn, from the state the view opens in. */
  const after = (P: Project, ...presses: Press[]): string[][] => { let state = freshViz('model'); return presses.map((p) => { state = pressed(P, state, p).state; return shining(P, state); }); };

  it('switches the whole група from its Клавиш, off and on again', () => {
    expect(after(lit(), key('К1'), key('К1'))).toEqual([['Л3'], ['Л1', 'Л2', 'Л3']]);
  });
  it('switches a девиаторна група from each of its places, wherever it was switched last', () => {
    expect(after(lit(), key('К1'), key('К2'), key('К2'), key('К1'))).toEqual([['Л3'], ['Л1', 'Л2', 'Л3'], ['Л3'], ['Л1', 'Л2', 'Л3']]);
  });
  it('switches the two групи of a двуклавишен ключ apart', () => {
    expect(after(lit(), key('К1', 1), key('К1', 0), key('К1', 1))).toEqual([['Л1', 'Л2'], [], ['Л3']]);
  });
  it('switches the whole група from any of its лампи', () => {
    expect(after(lit(), { lamp: 'Л2' }, { lamp: 'Л1' })).toEqual([['Л3'], ['Л1', 'Л2', 'Л3']]);
  });

  it('switches a група of both видове from its Клавиш and from a Луна in it, and counts them alike in „Осветяват най-много“', () => {
    const P = lit(), luna = P.devices.find((d) => d.id === 'Л2')!;
    if (luna.type !== 'light') throw new Error();
    luna.kind = 'downlight';
    expect(after(P, { lamp: 'Л2' }, { lamp: 'Л1' }, key('К1'))).toEqual([['Л3'], ['Л1', 'Л2', 'Л3'], ['Л3']]);
    const near = describeScene(P, { ...freshViz('model'), limit: 1, from: { x: 1.5, y: 1, z: 2 } }).light;
    expect(near.lamps.filter((l) => l.lights).map((l) => l.id)).toEqual(['Л2']);
    expect(near.lamps.filter((l) => l.lit)).toHaveLength(3);
  });

  it('shows the ключ of a Рамка from the front, with the група of every Клавиш and whether it is on', () => {
    const P = lit(), state = pressed(P, freshViz('model'), key('К1', 1)).state;
    const states = (id: string) => frameFace(P, state, id)!.modules.flatMap((m) => m.keys.map((k) => [k.number, k.name, k.state]));
    expect(states('К1')).toEqual([[1, 'Група Хол', 'on'], [2, 'Група Маса', 'off']]);
    expect(states('К4')).toEqual([[1, 'Без Осветителна група', 'dead']]);
    // a Клавиш of the picture switches its own група
    const [first, second] = frameFace(P, state, 'К1')!.modules[0]!.keys;
    expect(shining(P, pressed(P, state, first!.press).state)).toEqual([]);
    expect(shining(P, pressed(P, state, second!.press).state)).toEqual(['Л1', 'Л2', 'Л3']);
  });
  it('shows the гнездо beside the ключ, and no Рамка without a ключ', () => {
    const P = lit(), d = P.devices.find((x) => x.id === 'К2')!;
    if (d.type !== 'frame') throw new Error();
    d.slots = 2; d.modules.push({ kind: 'socket', size: 1, socket: 'schuko' });
    const [sw, socket] = frameFace(P, freshViz('model'), 'К2')!.modules;
    expect([sw!.kind, sw!.keys.length, socket!.kind, socket!.keys.length]).toEqual(['switch', 1, 'socket', 0]);
    expect(sw!.u).toBeLessThan(socket!.u);
    // all of the Рамка can be chosen in the scene
    expect(scene(P).blocks.filter((b) => b.device === 'К2').length).toBeGreaterThan(2);
    d.modules.shift();
    expect(frameFace(P, freshViz('model'), 'К2')).toBeNull();
    expect(scene(P).blocks.some((b) => b.device === 'К2')).toBe(false);
    for (const id of ['Л1', 'няма такава', null]) expect(frameFace(P, freshViz('model'), id)).toBeNull();
  });

  it('says which група went on or off, and why nothing does', () => {
    const P = lit(), says = (...presses: Press[]) => { let state = freshViz('model'); return presses.map((p) => { const r = pressed(P, state, p); state = r.state; return r.message; }); };
    expect(says(key('К1'), { lamp: 'Л1' })).toEqual(['Група Хол: изключена', 'Група Хол: включена']);
    expect(says({ lamp: 'Л5' })).toEqual(['Л5 не е в Осветителна група, затова не светва']);
    expect(says({ lamp: 'Л4' })).toEqual(['Група Килер няма Клавиш, затова не светва']);
    expect(says(key('К4'))).toEqual(['Клавиш 1 на К4 не управлява Осветителна група, затова нищо не светва']);
  });
  it('says what a Клавиш of a група with only a Извод switches', () => {
    const P = lit(), says = () => { const off = pressed(P, freshViz('model'), key('К3')); return [off.message, pressed(P, off.state, key('К3')).message]; };
    expect(says()).toEqual(['Група Баня: изключен е Извод И1. В групата няма лампи.', 'Група Баня: включен е Извод И1. В групата няма лампи.']);
    P.appliances.push({ id: 'u', name: 'Вентилатор', template: 'ac', power: 20 });
    (P.devices.find((d) => d.id === 'И1') as Extract<Device, { type: 'outlet' }>).appliance = 'u';
    expect(says()[1]).toBe('Група Баня: включен е Извод И1 (Вентилатор). В групата няма лампи.');
  });
  it('says that a група has nothing to switch', () => {
    const P = lit(); P.devices = P.devices.filter((d) => d.id !== 'Л3');
    expect(pressed(P, freshViz('model'), key('К1', 1)).message).toBe('Група Маса е без лампи, затова нищо не светва');
  });
  it('leaves the state as it was when nothing is switched', () => {
    const state = freshViz('model');
    for (const p of [{ lamp: 'Л5' }, { lamp: 'Л4' }, key('К4'), { lamp: 'няма такава' }]) expect(pressed(lit(), state, p).state).toEqual(state);
  });

  it('switches every група on and off at once', () => {
    const P = lit(), off = pressedAll(P, freshViz('model'), false), on = pressedAll(P, off.state, true);
    expect([shining(P, off.state), off.message]).toEqual([[], 'Всички групи са изключени']);
    expect([shining(P, on.state), on.message]).toEqual([['Л1', 'Л2', 'Л3'], 'Всички групи са включени']);
    // with no Клавиш there is nothing to switch
    P.devices = P.devices.filter((d) => d.type !== 'frame');
    expect(pressedAll(P, freshViz('model'), true).message).toBe('Няма Осветителна група с Клавиш, затова нищо не светва');
  });
  it('starts a new група on, after the others were switched off', () => {
    const P = lit(), { state } = pressedAll(P, freshViz('model'), false);
    P.groups.push({ id: 'nova', name: 'Нова' });
    for (const d of P.devices) { if (d.id === 'Л5' && d.type === 'light') d.group = 'nova'; if (d.id === 'К4' && d.type === 'frame' && d.modules[0]!.kind === 'switch') d.modules[0]!.keys[0]!.group = 'nova'; }
    expect(shining(P, state)).toEqual(['Л5']);
  });
  /** Лампи in a row, every metre from x = 1, all lit; `power` of each, W. */
  const row = (...power: number[]): Project => {
    const P = lit(), [l] = P.devices;
    P.devices = [...power.map((w, i) => ({ ...l, id: `${i + 1}`, x: i + 1, power: w }) as Device), ...P.devices.filter((d) => d.type === 'frame')];
    return P;
  };
  const ids = (P: Project, state: VizState) => describeScene(P, state).light.lamps.filter((l) => l.lights).map((l) => l.id);

  it('lights with shadows only the лампи nearest to the look, up to the limit; the rest are lit as a bulb only', () => {
    const P = row(10, 10, 10, 10, 10), near = (x: number): VizState => ({ ...freshViz('model'), limit: 3, from: { x, y: 1, z: 1.6 } });
    expect(ids(P, near(0))).toEqual(['1', '2', '3']);
    expect(ids(P, near(6))).toEqual(['3', '4', '5']);
    expect(shining(P, near(0))).toHaveLength(5);
    expect(lampsNote(describeScene(P, near(0)).light.lamps)).toBe('Светят 5 лампи: 3 осветяват, 2 са само крушка');
  });
  it('does not count the лампи switched off in the limit', () => {
    const P = row(10, 10, 10, 10);
    for (const d of P.devices) if (d.type === 'light' && d.id === '1') d.group = 'masa';
    expect(ids(P, { ...freshViz('model'), off: ['masa'], limit: 3, from: { x: 0, y: 1, z: 1.6 } })).toEqual(['2', '3', '4']);
  });
  it('lights no other лампа when a група goes off, until something else is looked at', () => {
    const P = row(10, 10, 10, 10, 10), at: VizState = { ...freshViz('model'), limit: 3, from: { x: 0, y: 1, z: 1.6 } };
    for (const d of P.devices) if (d.type === 'light' && (d.id === '1' || d.id === '2')) d.group = 'masa';
    const off = pressed(P, at, { lamp: '1' }).state;
    expect(ids(P, at)).toEqual(['1', '2', '3']);
    expect(ids(P, off)).toEqual(['3']);
    expect(ids(P, pressed(P, off, { lamp: '1' }).state)).toEqual(['1', '2', '3']);
    expect(ids(P, { ...off, bulbs: [] })).toEqual(['3', '4', '5']);
  });
  it('lights the last лампи on also when they were only a bulb', () => {
    const P = row(10, 10, 10);
    for (const d of P.devices) if (d.type === 'light' && d.id !== '3') d.group = 'masa';
    const off = pressed(P, { ...freshViz('model'), limit: 2, from: { x: 0, y: 1, z: 1.6 } }, { lamp: '1' }).state;
    expect(ids(P, off)).toEqual(['3']);
  });
  it('lights with 12 лампи on a computer and 8 on a phone', () => {
    expect(LAMP_LIMIT).toEqual({ computer: 12, phone: 8 });
    const P = row(...Array.from({ length: 14 }, () => 10));
    expect(ids(P, freshViz('model'))).toHaveLength(12);
  });
  it('lights as many лампи as chosen, or all of them with no limit', () => {
    const P = row(...Array.from({ length: 40 }, () => 10)), lights = (limit: number) => ids(P, { ...freshViz('model'), limit }).length;
    expect([lampLimit('auto', false), lampLimit('auto', true), lampLimit(4, true)]).toEqual([12, 8, 4]);
    expect([lights(lampLimit(4, false)), lights(lampLimit(24, true)), lights(lampLimit('all', true))]).toEqual([4, 24, 40]);
    expect(lampsNote(describeScene(P, { ...freshViz('model'), limit: lampLimit('all', false) }).light.lamps)).toBe('Светят 40 лампи');
  });
  it('takes only a choice that is offered, from the device or from the menu', () => {
    expect(['all', 16, 'auto', 13, '16', null, undefined].map(lampChoiceOf)).toEqual(['all', 16, 'auto', 'auto', 16, 'auto', 'auto']);
  });
  it('tells „Рендер“, which has no limit, every лампа that shines', () => {
    const P = row(5, 10, 0, 10, 10), state: VizState = { ...freshViz('inside'), limit: 3 }, s = describeScene(P, state);
    expect(s.light.lamps.filter((l) => l.lights)).toHaveLength(3);
    expect(s.light.lamps.filter((l) => l.lit).map((l) => l.watts)).toEqual([5, 10, 10, 10, 10]);
    expect(shining(P, { ...state, off: ['hol'] })).toEqual([]);
  });
  it('says how many лампи shine', () => {
    const says = (n: number, off: string[] = []) => lampsNote(describeScene(row(...Array.from({ length: n }, () => 10)), { ...freshViz('model'), off }).light.lamps);
    expect([says(1), says(2), says(13), says(2, ['hol']), says(0)]).toEqual(['Свети 1 лампа', 'Светят 2 лампи', 'Светят 13 лампи: 12 осветяват, 1 е само крушка', 'Не свети нито една лампа', 'В Проекта няма лампи']);
  });

  it('stands where the floor is double clicked, with the групи as they were before the first of the two presses', () => {
    const P = lit(), before: VizState = { ...freshViz('model'), off: ['masa'] }, first = pressed(P, before, { lamp: 'Л1' }).state;
    expect(first.off).toEqual(['masa', 'hol']);
    expect(standing(first, { x: 1, y: 2 }, before)).toEqual({ ...before, eye: { x: 1, y: 2 } });
    // the first one pressed nothing: what was switched off by then stays so
    expect(standing(first, { x: 1, y: 2 }, null)?.off).toEqual(['masa', 'hol']);
  });
  it('does not stand on the floor of „Нощна схема“: the two presses there are two presses', () => {
    expect(standing(freshViz('scheme'), { x: 1, y: 2 }, null)).toBeNull();
  });

  it('is as strong as the мощност of the лампа, and as one of 10 W when it is 0', () => {
    const [five, twenty, none] = describeScene(row(5, 20, 0), freshViz('model')).light.lamps;
    expect([five!.watts, twenty!.watts, none!.watts]).toEqual([5, 20, 10]);
  });

  it('leaves the Проект as it was after every press', () => {
    const P = lit(), before = structuredClone(P);
    let state = freshViz('model');
    for (const p of [key('К1'), key('К1', 1), key('К2'), key('К3'), key('К4'), ...['Л1', 'Л4', 'Л5'].map((lamp) => ({ lamp }))]) state = pressed(P, state, p).state;
    pressedAll(P, state, false); pressedAll(P, state, true);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: „Нощна схема“', () => {
  const night = (P: Project, more: Partial<VizState> = {}): VizScene => describeScene(P, { ...freshViz('scheme'), ...more });
  const shadeAt = (s: VizScene, x: number, y: number, z: number) => at({ ...s, blocks: s.shades }, x, y, z);

  it('cuts the walls and what is in and on them at 1,15 m, while their light is stopped at full height', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 }, { id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    P.columns.push({ id: 'k', name: 'К1', x: 2, y: 1, w: 0.3, d: 0.3, a: 0 });
    P.beams.push({ id: 'b', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 });
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0.45, t2: 0.55, depth: 0.05, insulation: false });
    const s = night(P);
    expect(Math.max(...s.blocks.map((b) => b.z1))).toBe(1.15);
    expect([at(s, 2, 0, 1.1), at(s, 2, 1, 1.1), at(s, 2, 0.13, 1.1), at(s, 2.8, 0, 1.1)]).toEqual([['wall'], ['column'], ['lining'], ['glass']]);
    // over the cut the light meets the wall, the lintel of the врата, the Колона and the Греда, and goes through the openings
    expect([shadeAt(s, 2, 0, 2), shadeAt(s, 1, 0, 2.3), shadeAt(s, 2, 1, 2), shadeAt(s, 2, 2, 2.4)]).toEqual([['wall'], ['wall'], ['column'], ['beam']]);
    expect([shadeAt(s, 1, 0, 1.5), shadeAt(s, 2.8, 0, 1.6)]).toEqual([[], []]);
    expect(scene(P).shades).toEqual([]);
  });

  it('shows no ceiling and nothing that would hang over the cut walls but the лампи and the Клавиши', () => {
    const P = lit(), wall = { wallId: 'W1', side: 1, name: '' };
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.devices = P.devices.filter((d) => d.type === 'light');
    P.devices.push({ ...wall, id: 'p', type: 'panel', t: 0.25, z: 1.5 }, { ...wall, id: 'o', type: 'outlet', t: 0.5, z: 0.3, ip: 'IP20', group: null }, { id: 'b', name: '', type: 'box', wallId: null, x: 1, y: 1, z: null },
      { ...wall, id: 'f', type: 'frame', t: 0.75, z: 1.3, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: 'hol' }] }] });
    const s = night(P), here = (x: number, y: number, z: number) => at(s, x, y, z).includes('device');
    expect([here(1, 0.101, 1.5), here(1, 1, 2.599), here(2, 0.101, 0.3), here(3, 0.101, 1.3)]).toEqual([false, false, true, true]);
    expect([s.ceilings, s.keys.length, s.light.lamps.length]).toEqual([[], 1, 5]);
    // the cord of a лампа would hang from nothing
    expect(s.blocks.some((b) => b.of === 'lamp')).toBe(false);
  });

  it('lights from the bulbs, where they hang over the cut walls, in the colour of the група', () => {
    const P = lit(), s = night(P, { off: ['masa'] }), hol = groupColour(P.groups[0]!);
    expect(s.light.lamps.filter((l) => l.lit).map((l) => [l.x, Math.round(l.z * 100), l.colour])).toEqual([[0.5, 222, hol], [1.5, 222, hol]]);
  });

  it('is never in the day, and the choice „Ден | Вечер“ is kept for the other look', () => {
    const state: VizState = { ...freshViz('scheme'), time: 'day' };
    expect(describeScene(lit(), state).light.time).toBe('night');
    expect(describeScene(lit(), { ...pressed(lit(), state, { lamp: 'Л1' }).state, look: 'model' }).light.time).toBe('day');
  });

  it('gives each група the colour it has in „Осветление“, to its лампи and дъги', () => {
    const P = lit(); P.groups[0]!.color = '#3cb44b';
    const s = night(P), masa = groupColour(P.groups[1]!);
    expect(s.light.lamps.map((l) => l.colour)).toEqual(['#3cb44b', '#3cb44b', masa, groupColour(P.groups[3]!), null]);
    expect(s.light.arcs.map((a) => a.colour)).toEqual(['#3cb44b', '#3cb44b', '#3cb44b', masa]);
    // elsewhere the light is the ordinary warm one
    expect(scene(P).light.lamps.every((l) => l.colour === null)).toBe(true);
  });

  it('links each група in one line: from a Клавиш through its лампи to the other Клавиш of a девиаторна', () => {
    const P = lit(), s = night(P), near = (p: { x: number; z: number }) => [Math.round(p.x * 10) / 10, Math.round(p.z * 100) / 100];
    // К1 is at 0,8 m along the wall with „Хол“ and „Маса“, К2 at 1,6 m with „Хол“; the лампи are at 0,5, 1,5 and 2,5 m
    const k1 = [0.8, 1], k2 = [1.6, 1], l1 = [0.5, 2.22], l2 = [1.5, 2.22], l3 = [2.5, 2.22];
    expect(s.light.arcs.map((a) => [near(a.from), near(a.to)])).toEqual([[k1, l1], [l1, l2], [l2, k2], [k1, l3]]);
    expect(night(P, { off: ['hol'] }).light.arcs.map((a) => a.on)).toEqual([false, false, false, true]);
    expect(scene(P).light.arcs).toEqual([]);
  });

  const rows = (P: Project, more?: Partial<VizState>) => night(P, more).light.rows;
  it('lists the групи with their лампи and Вид на управлението, and whether they are on', () => {
    expect(rows(lit(), { off: ['masa'] }).slice(0, 3).map((r) => [r.name, r.about, r.state])).toEqual([
      ['Група Хол', '2 лампи, 2 девиатора', 'on'], ['Група Маса', '1 лампа, сериен ключ', 'off'], ['Група Баня', '1 Извод, обикновен ключ', 'on'],
    ]);
    expect(rows(lit())[0]!.colour).toBe(groupColour(lit().groups[0]!));
    expect(scene(lit()).light.rows).toEqual([]);
  });
  it('lists a група with no Клавиш and a лампа with no група as what cannot be switched', () => {
    const P = lit(); P.devices = P.devices.filter((d) => d.id !== 'Л3');
    expect(rows(P).filter((r) => r.state === 'dead').map((r) => [r.name, r.about, r.colour === null])).toEqual([
      ['Група Маса', 'без лампи, сериен ключ', false], ['Група Килер', '1 лампа, без Клавиш', false], ['Л5', 'лампа без група', true],
    ]);
  });
  it('switches the група of a pressed row, and says why nothing happens at one that cannot be switched', () => {
    const P = lit(), state = freshViz('scheme'), row = (name: string) => rows(P).find((r) => r.name === name)!.press;
    const off = pressed(P, state, row('Група Хол'));
    expect([shining(P, off.state), off.message, rows(P, off.state)[0]!.state]).toEqual([['Л3'], 'Група Хол: изключена', 'off']);
    expect(pressed(P, off.state, row('Група Хол')).state.off).toEqual([]);
    expect(pressed(P, state, row('Група Килер'))).toEqual({ state, message: 'Група Килер няма Клавиш, затова не светва' });
    expect(pressed(P, state, row('Л5'))).toEqual({ state, message: 'Л5 не е в Осветителна група, затова не светва' });
  });
  it('is looked at only from outside', () => {
    expect(night(lit(), { eye: { x: 1, y: 1 } }).eye).toBeNull();
  });
  it('keeps the групи switched off in one look for the other', () => {
    const P = lit(), { state } = pressed(P, freshViz('model'), { lamp: 'Л1' });
    expect(shining(P, { ...state, look: 'scheme' })).toEqual(['Л3']);
  });
  it('leaves the Проект as it was', () => {
    const P = lit(), before = structuredClone(P);
    for (const r of rows(P)) pressed(P, freshViz('scheme'), r.press);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: поглед отвътре', () => {
  const from = (P: Project, x: number, y: number): VizScene => describeScene(P, { ...freshViz('model'), eye: { x, y } });
  /** The flat with a Стая of 4 × 3 m by W1, whose face is at y = 0,1, with an Окачен таван over the half of it. */
  function home(): Project {
    const P = flat();
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0.1], [4, 0.1], [4, 3], [2, 3]], h: 2.35, insulation: false });
    return P;
  }
  const cupboard = (x: number, y: number, h: number, a = 0): Project['layout']['furniture'][number] => ({ name: 'Гардероб', x, y, w: 1, d: 0.6, h, a });

  it('looks from 1,60 m over the place, and from outside there is no such place', () => {
    expect(from(home(), 1, 1.5).eye).toMatchObject({ x: 1, y: 1.5, z: 1.6 });
    expect(scene(home()).eye).toBeNull();
  });

  it('faces the farthest corner of the Стая, and no way of its own from a врата', () => {
    const P = home();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.5, w: 0.9, h: 2, kind: 'door', z: 0 });
    expect(from(P, 1, 1).eye!.towards).toEqual({ x: 4, y: 3 });
    expect(from(P, 3, 2.5).eye!.towards).toEqual({ x: 0, y: 0.1 });
    expect(from(P, 2, 0).eye!.towards).toBeNull();
  });

  it('stops the sun with every ceiling from inside, and with none from outside', () => {
    expect(from(home(), 1, 1.5).ceilings.map((c) => c.stopsSun)).toEqual([true, true]);
    expect(scene(home()).ceilings.map((c) => c.stopsSun)).toEqual([false, false]);
  });

  it('stands a step away from a wall and from furniture as high as the eyes, on the same floor', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 2));
    const eye = (x: number, y: number) => { const e = from(P, x, y).eye!; return [Math.round(e.x * 100) / 100, Math.round(e.y * 100) / 100]; };
    // by the wall, whose face is at y = 0,1
    expect(eye(1, 0.12)[1]).toBeGreaterThanOrEqual(0.34);
    // by the front of the гардероб, which is at y = 1,8
    expect(eye(2, 1.82)[1]).toBeGreaterThanOrEqual(2.04);
    expect(inPoly(P.layout.rooms[0]!.pts, ...(eye(1, 0.12) as [number, number]))).toBe(true);
    expect(eye(1, 2)).toEqual([1, 2]);
  });

  it('stands right by furniture lower than the eyes, and in the middle of what is too narrow for a step', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 0.8));
    expect(from(P, 2, 1.82).eye).toMatchObject({ x: 2, y: 1.82, z: 1.6 });
    P.layout.furniture = [cupboard(2, 1.5, 2), cupboard(2, 2.3, 2)];
    expect(from(P, 2, 1.9).eye).toMatchObject({ x: 2, y: 1.9, z: 1.6 });
  });

  it('goes by the turn of the furniture', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 2, Math.PI / 2));
    // turned, it is from 1,7 to 2,3 along x and from 1 to 2 along y
    expect(from(P, 2.45, 1.5).eye!.x).toBeGreaterThanOrEqual(2.54);
    expect(from(P, 1.4, 1.5).eye).toMatchObject({ x: 1.4, y: 1.5, z: 1.6 });
  });
});

describe('Визуализация: „Отвътре“', () => {
  const inside = (P: Project, eye: VizState['eye'] = null): VizScene => describeScene(P, { ...freshViz('inside'), eye });
  const room = (id: string, kind: Project['layout']['rooms'][number]['kind'], x0: number, y0: number, x1: number, y1: number): Project['layout']['rooms'][number] =>
    ({ id, name: id, kind, bonding: false, pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
  /** The finish of the floor at a place: the higher one, where a врата and a Стая both have one. */
  const floorAt = (s: VizScene, x: number, y: number) => s.floors.filter((f) => inPoly(f.pts, x, y)).sort((a, b) => b.z - a.z)[0]?.finish;

  it('has паркет in a жилищна, a друга and a Стая без Вид, and плочки in a кухня, a коридор and a баня', () => {
    const P = flat(), kinds = ['living', 'other', null, 'kitchen', 'corridor', 'bathroom'] as const;
    P.layout.rooms = kinds.map((k, i) => room(`r${i}`, k, i * 3, 1, i * 3 + 3, 4));
    const s = inside(P);
    expect(kinds.map((_, i) => floorAt(s, i * 3 + 1.5, 2))).toEqual(['parquet', 'parquet', 'parquet', 'tiles', 'tiles', 'tiles']);
  });

  it('goes on with the floor of a Стая by it under a врата, and does not cover that of a Стая drawn up to the axis of the wall', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    P.layout.rooms = [room('Баня', 'bathroom', 0, 0.1, 4, 3)];
    expect(floorAt(inside(P), 1, 0)).toBe('tiles');
    P.layout.rooms = [room('Баня', 'bathroom', 0, 0, 4, 3), room('Хол', 'living', 0, -3, 4, 0)];
    expect([floorAt(inside(P), 1, 0.05), floorAt(inside(P), 1, -0.05)]).toEqual(['tiles', 'parquet']);
  });

  const piece = (name: string, w: number, d: number, h: number, a = 0): Project['layout']['furniture'][number] => ({ name, x: 2, y: 2, w, d, h, a });
  const withPiece = (...f: Parameters<typeof piece>): VizScene => { const P = flat(); P.layout.walls = []; P.layout.furniture = [piece(...f)]; return inside(P); };
  /** How far the parts of the мебел go along its width, its depth and up from its middle on the floor, whatever its turn. */
  const extent = (s: VizScene, a = 0): number[] => {
    const c = Math.cos(a), n = Math.sin(a), r = (v: number) => Math.round(v * 1000) / 1000 + 0;
    const mid = s.blocks.map((b) => ({ ...b, u: (b.x - 2) * c + (b.y - 2) * n, v: (b.y - 2) * c - (b.x - 2) * n }));
    return [Math.min(...mid.map((b) => b.u - b.w / 2)), Math.max(...mid.map((b) => b.u + b.w / 2)), Math.min(...mid.map((b) => b.v - b.d / 2)), Math.max(...mid.map((b) => b.v + b.d / 2)), Math.min(...mid.map((b) => b.z0)), Math.max(...mid.map((b) => b.z1))].map(r);
  };

  it.each([['Диван', 2.2, 0.9, 0.8], ['Легло', 1.6, 2, 0.5], ['Маса', 1.2, 0.8, 0.75], ['Стол', 0.45, 0.5, 0.9], ['Шкаф', 0.8, 0.4, 0.9], ['Гардероб', 1.6, 0.6, 2.2], ['Хладилник', 0.6, 0.65, 1.8],
    ['Пералня', 0.6, 0.6, 0.85], ['Котлон', 0.6, 0.6, 0.9], ['Мивка', 0.8, 0.6, 0.9], ['Вана', 0.7, 1.6, 0.55]] as const)('gives a %s a shape that fills its size, turned as it is, in capital and small letters', (name, w, d, h) => {
    for (const a of [0, 0.7]) for (const n of [name, name.toUpperCase(), `Нов ${name.toLowerCase()} 2`]) {
      const s = withPiece(n, w, d, h, a);
      expect(s.blocks.length).toBeGreaterThan(2);
      expect(new Set(s.blocks.map((b) => b.of))).toEqual(new Set(['furniture']));
      expect(extent(s, a)).toEqual([-w / 2, w / 2, -d / 2, d / 2, 0, h]);
    }
  });

  it('leaves a мебел whose name is not known a box of its size', () => {
    // names that only look like a known one, among them
    for (const name of ['Пиано', '', 'Настолна лампа', 'Лампа за маса', 'Масажор', 'Столова', 'Покривана']) {
      const s = withPiece(name, 1, 0.5, 0.8, 0.3);
      expect(s.blocks).toHaveLength(1);
      expect(s.blocks[0]).toMatchObject({ of: 'furniture', finish: 'furniture', x: 2, y: 2, w: 1, d: 0.5, a: 0.3, z0: 0, z1: 0.8 });
    }
  });

  it('puts the back of a диван where the back of the мебел is, also when it is turned', () => {
    // not turned it faces y up, as in Sweet Home 3D: its back is at the smaller y
    const s = withPiece('Диван', 2, 0.9, 0.8);
    expect([at(s, 2, 1.6, 0.75), at(s, 2, 2.4, 0.75)]).toEqual([['furniture'], []]);
    // by a quarter turn the back goes to the greater x
    const q = withPiece('Диван', 2, 0.9, 0.8, Math.PI / 2);
    expect([at(q, 2.4, 2, 0.75), at(q, 1.6, 2, 0.75)]).toEqual([['furniture'], []]);
  });

  it('stands a маса on legs, and leaves a вана hollow', () => {
    const table = withPiece('маса', 1.2, 0.8, 0.75), bath = withPiece('Вана', 0.7, 1.6, 0.55);
    expect([at(table, 2, 2, 0.3), at(table, 2, 2, 0.74).length]).toEqual([[], 1]);
    expect([at(bath, 2, 2, 0.4), at(bath, 2, 2, 0.02).length]).toEqual([[], 1]);
  });

  it('knows no shapes in „Бял макет“', () => {
    const P = flat(); P.layout.furniture = [piece('Диван', 2, 0.9, 0.8)];
    expect(scene(P).blocks.filter((b) => b.of === 'furniture')).toHaveLength(1);
  });

  it('keeps a very small or flat мебел in its size', () => {
    for (const name of ['Диван', 'Легло', 'Маса', 'Стол', 'Шкаф', 'Гардероб', 'Хладилник', 'Пералня', 'Котлон', 'Мивка', 'Вана']) for (const [w, d, h] of [[0.6, 0.5, 0.05], [0.1, 0.1, 0.1], [0.3, 2, 0.3], [4, 0.3, 2.5]] as const) {
      const s = withPiece(name, w, d, h), [x0, x1, y0, y1, z0, z1] = extent(s) as [number, number, number, number, number, number];
      expect([x0 >= -w / 2, x1 <= w / 2, y0 >= -d / 2, y1 <= d / 2, z0 >= 0, z1 <= h]).toEqual(Array(6).fill(true));
      expect(s.blocks.every((b) => b.w > 0 && b.d > 0 && b.z1 > b.z0)).toBe(true);
    }
  });

  /** The way it looks on coming in: a unit vector in the plan. */
  const way = (s: VizScene) => { const e = s.eye!, dx = e.towards!.x - e.x, dy = e.towards!.y - e.y, L = Math.hypot(dx, dy); return { x: dx / L, y: dy / L }; };
  /** How far a place is from the box of a мебел in the plan. */
  const from = (f: Project['layout']['furniture'][number], p: { x: number; y: number }) => Math.hypot(Math.max(0, Math.abs(p.x - f.x) - f.w / 2), Math.max(0, Math.abs(p.y - f.y) - f.d / 2));

  it('offers every Стая by its name, also one without a name', () => {
    const P = flat(); P.layout.rooms = [room('Хол', 'living', 0, 0.1, 4, 3), { ...room('r2', null, 0, 3, 4, 6), name: ' ' }];
    expect(inside(P).rooms).toEqual([{ id: 'Хол', name: 'Хол' }, { id: 'r2', name: 'Стая 2' }]);
    expect(scene(P).rooms).toEqual([]);
  });

  it('stands in the Стая that is asked for, a step from the walls and the мебели, low ones too, and looks over it', () => {
    const P = flat(); P.layout.rooms = [room('Хол', 'living', 0, 0.1, 4, 3), room('Баня', 'bathroom', 0, 3, 4, 5)];
    P.layout.furniture = [{ name: 'Диван', x: 1.1, y: 0.6, w: 2.2, d: 0.9, h: 0.8 }, { name: 'Пиано', x: 3.6, y: 2.4, w: 0.7, d: 1, h: 1.1 }];
    const s = inside(P, { room: 'Хол' }), e = s.eye!, w = way(s);
    expect(e).toMatchObject({ z: 1.6, room: 'Хол' });
    expect(inPoly(P.layout.rooms[0]!.pts, e.x, e.y)).toBe(true);
    expect(e.y).toBeGreaterThanOrEqual(0.35);
    for (const f of P.layout.furniture) expect(from(f, e)).toBeGreaterThanOrEqual(0.25);
    // the middle of the Стая is before it
    expect(w.x * (2 - e.x) + w.y * (1.55 - e.y)).toBeGreaterThan(0.5);
    expect(inside(P, { room: 'Баня' }).eye!.y).toBeGreaterThan(3);
  });

  it('looks along the bigger part of an L-образна Стая, not at the wall in its bend', () => {
    const P = flat(); P.layout.walls = [];
    // 6 × 2 m, and 1,5 × 2 m more under its left end
    P.layout.rooms = [{ id: 'L', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0], [6, 0], [6, 2], [1.5, 2], [1.5, 4], [0, 4]] }];
    const s = inside(P, { room: 'L' }), e = s.eye!, w = way(s);
    expect(inPoly(P.layout.rooms[0]!.pts, e.x, e.y)).toBe(true);
    // it is in the long part, or at the bend, and looks along it
    expect(e.y).toBeLessThan(2.5);
    expect(Math.abs(w.x)).toBeGreaterThan(0.8);
    expect(floorAt(s, 0.7, 3.5)).toBe('parquet'); expect(floorAt(s, 3, 3)).toBeUndefined();
  });

  it('does not look at a гардероб right before it', () => {
    const P = flat(); P.layout.walls = []; P.layout.rooms = [room('r', 'living', 0, 0, 4, 3)];
    P.layout.furniture = [{ name: 'Гардероб', x: 2, y: 1.2, w: 0.6, d: 2.4, h: 2.2 }];
    const s = inside(P, { room: 'r' }), e = s.eye!, w = way(s), ahead = { x: e.x + w.x * 0.8, y: e.y + w.y * 0.8 };
    expect(from(P.layout.furniture[0]!, ahead)).toBeGreaterThan(0);
  });

  it('stands in the Стая even where the мебели leave no place', () => {
    const P = flat(); P.layout.walls = []; P.layout.rooms = [room('Килер', 'other', 0, 0, 0.7, 0.9)];
    P.layout.furniture = [{ name: 'Рафт', x: 0.35, y: 0.45, w: 0.7, d: 0.9, h: 2 }];
    const e = inside(P, { room: 'Килер' }).eye!;
    expect(inPoly(P.layout.rooms[0]!.pts, e.x, e.y)).toBe(true);
  });

  it('says which Стая it is in after a step on the floor too, and is outside when the Стая is gone', () => {
    const P = flat(); P.layout.rooms = [room('Хол', 'living', 0, 0.1, 4, 3), room('Баня', 'bathroom', 0, 3, 4, 6)];
    expect(inside(P, { x: 2, y: 4 }).eye!.room).toBe('Баня');
    expect(inside(P, { room: 'няма' })).toMatchObject({ eye: null, ceilings: [{ stopsSun: false }, { stopsSun: false }] });
  });

  it('opens in the biggest Стая, and from outside in „Бял макет“ and without Стаи', () => {
    const P = flat(); P.layout.rooms = [room('Баня', 'bathroom', 0, 3, 4, 5), room('Хол', 'living', 0, 0.1, 4, 3)];
    expect(opening(P, 'inside')).toEqual({ room: 'Хол' });
    expect([opening(P, 'model'), opening(flat(), 'inside')]).toEqual([null, null]);
    expect(inside(flat()).rooms).toEqual([]);
  });

  it('keeps the групи and „Ден | Вечер“ with another начин на показване, and goes into a Стая or out of it', () => {
    const P = flat(); P.layout.rooms = [room('Хол', 'living', 0, 0.1, 4, 3)];
    const was: VizState = { ...freshViz('model'), time: 'day', off: ['g1'] };
    const into = withLook(P, was, 'inside');
    expect(into).toEqual({ ...was, look: 'inside', eye: { room: 'Хол' } });
    expect(withLook(P, into, 'model')).toEqual(was);
    // who stands inside already stays there
    expect(withLook(P, { ...was, eye: { x: 1, y: 1 } }, 'inside').eye).toEqual({ x: 1, y: 1 });
  });
});

describe('Начин на показване', () => {
  it('is the one kept for the device, or the first when that is not known', () => {
    expect([lookOf('model'), lookOf('inside'), lookOf('scheme')]).toEqual(['model', 'inside', 'scheme']);
    expect([lookOf('старо'), lookOf(undefined)]).toEqual(['model', 'model']);
  });
});
