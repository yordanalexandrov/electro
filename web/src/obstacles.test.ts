import { describe, expect, it } from 'vitest';
import { emptyProject, type Cable, type CablePoint, type Project } from '@electro/shared';
import { cableLength } from './geometry.ts';
import { around, applyVariant, crossingVariants, holeFill, obstacleFindings, partitionCrossings, releaseGoneHoles, routeProblems, segmentCrossings, walkCrossings, holeNear, type Route } from './obstacles.ts';

// Two rooms of 4 × 3 m side by side, split by wall С2 at x = 4; ceiling at 2.6 m.
// С1 runs along the top of both, С2 between them.
function flat(material: 'brick' | 'concrete' = 'brick'): Project {
  const p = emptyProject();
  p.layout.walls.push(
    { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 8, y2: 0, th: 0.2, material: 'brick' },
    { id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.2, material },
  );
  return p;
}
const ceil = (x: number, y: number): CablePoint => ({ kind: 'ceiling', x, y });
const route = (points: CablePoint[], segments: Route['segments'] = []): Route => ({ name: 'Каб1', points, segments });
const cable = (points: CablePoint[], segments: Cable['segments'] = []): Cable => ({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, color: '', circuitId: null, segments, points });
const r2 = (v: number) => Math.round(v * 100) / 100;

describe('Греда, пресечена от таванно трасе', () => {
  const withBeam = () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    p.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.425, dia: 0.05, status: 'permitted', reason: 'Съгласувано с конструктора' });
    return p;
  };

  it('offers the detour on its surface, the nearest Отвор and a Пробив (К1), each with its metres and the whole Кабел', () => {
    const p = withBeam(), r = route([ceil(1, 1.5), ceil(3, 1.5)]);
    const [c] = segmentCrossings(p, r, 0);
    expect(c).toMatchObject({ kind: 'beam', id: 'b1' });
    const v = crossingVariants(p, r, 0, c!);
    expect(v.map((x) => [x.label, x.check, r2(x.extra), r2(x.total)])).toEqual([
      ['обход по повърхността ѝ (страна, дъно, страна)', undefined, 0.7, 2.7],
      ['през разрешения Отвор О1 (Ø 50 мм)', undefined, 0.35, 2.35],
      ['Пробив', 'К1', 0, 2],
    ]);
  });

  it('makes the Кабел longer by the detour, and gives К1 with a Пробив', () => {
    const p = withBeam(), r = route([ceil(1, 1.5), ceil(3, 1.5)]);
    const [detour, , drill] = crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!);
    const round = applyVariant(r, 0, 'b1', detour!), through = applyVariant(r, 0, 'b1', drill!);
    expect(r2(cableLength(p, round).value)).toBe(2.7);
    expect(routeProblems(p, round)).toEqual([]);
    expect(through.segments).toEqual([{ place: 'plaster', conduit: true, drill: { b1: 25 } }]);
    p.cables.push(cable(through.points, through.segments));
    expect(obstacleFindings(p)).toEqual([{ check: 'К1', sel: { kind: 'cable', id: 'c1' }, name: 'Каб1', detail: 'Пробив през Греда Г1' }]);
  });

  it('goes through the Отвор with a point in it, which follows the Отвор and gives no К1', () => {
    const p = withBeam(), r = route([ceil(1, 1.5), ceil(3, 1.5)]);
    const via = applyVariant(r, 0, 'b1', crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!)[1]!);
    expect(via.points[1]).toEqual({ kind: 'hole', holeId: 'o1' });
    expect([0, 1].flatMap((i) => segmentCrossings(p, via, i))).toEqual([]);
    p.cables.push(cable(via.points, via.segments));
    expect(obstacleFindings(p)).toEqual([]);
  });

  it('makes the участък a Пробив when its Отвор is deleted', () => {
    const p = withBeam();
    p.cables.push(cable([ceil(1, 1.5), { kind: 'hole', holeId: 'o1' }, ceil(3, 1.5)], [{ place: 'surface', conduit: false }, { place: 'surface', conduit: false }]));
    const [hole] = p.holes; p.holes = [];
    releaseGoneHoles(p, [hole!]);
    expect(p.cables[0]).toMatchObject({ points: [ceil(1, 1.5), ceil(3, 1.5)], segments: [{ place: 'surface', conduit: false, drill: { b1: 50 } }] });
    expect(obstacleFindings(p).map((f) => f.check)).toEqual(['К1']);
  });
});

describe('Колона', () => {
  const withColumn = () => { const p = flat(); p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 1.5, w: 0.3, d: 0.3, a: 0 }); return p; };

  it('offers a detour on either side of it on the ceiling, an Отвор and a Пробив (К1)', () => {
    const p = withColumn(); p.holes.push({ id: 'o1', name: 'О1', host: 'column', hostId: 'k1', t: 0.5, z: 2.4, dia: 0.04, status: 'existing', reason: '' });
    const r = route([ceil(1, 1.5), ceil(3, 1.5)]), v = crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!);
    expect(v.map((x) => [x.label, x.check, r2(x.extra)])).toEqual([
      ['обход отляво', undefined, 0.4], ['обход отдясно', undefined, 0.4], ['през Отвор О1 (Ø 40 мм)', undefined, 0.4], ['Пробив', 'К1', 0],
    ]);
    // the detour keeps clear of the Колона: nothing is crossed after it
    const round = applyVariant(r, 0, 'k1', v[0]!);
    expect(round.points.slice(1, -1).every((q) => q.kind === 'ceiling')).toBe(true);
    expect(round.points.slice(1).flatMap((_, i) => segmentCrossings(p, round, i))).toEqual([]);
  });

  it('gives К1 for a Кабел drawn through it, and none past it', () => {
    const p = withColumn();
    p.cables.push(cable([ceil(1, 1.5), ceil(3, 1.5)]), { ...cable([ceil(1, 1), ceil(3, 1)]), id: 'c2', name: 'Каб2' });
    expect(obstacleFindings(p)).toEqual([{ check: 'К1', sel: { kind: 'cable', id: 'c1' }, name: 'Каб1', detail: 'Пробив през Колона К1' }]);
  });
});

describe('Стоманобетонна стена между Стаи', () => {
  it('offers its Отвор, the detour through its door and a Пробив (К2)', () => {
    const p = flat('concrete');
    p.layout.doors.push({ id: 'v1', wallId: 'w2', t: 0.7, w: 0.8, h: 2.05, kind: 'door', z: 0 });
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.2, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    const r = route([ceil(3, 1), ceil(5, 1)]), [c] = segmentCrossings(p, r, 0);
    expect(c).toMatchObject({ kind: 'wall', id: 'w2' });
    const v = crossingVariants(p, r, 0, c!);
    expect(v.map((x) => [x.label, x.check])).toEqual([['през Отвор О1 (Ø 50 мм)', undefined], ['обход през врата (до страницата ѝ)', undefined], ['Пробив', 'К2']]);
    // through the door: down the jamb on this side, through the opening under its head, up on the other side
    const door = applyVariant(r, 0, 'w2', v[1]!);
    expect(door.points.slice(1, -1)).toEqual([
      { kind: 'wall', wallId: 'w2', t: 0.576667, z: 2.6, side: 1 }, { kind: 'wall', wallId: 'w2', t: 0.576667, z: 2, side: 1 },
      { kind: 'wall', wallId: 'w2', t: 0.576667, z: 2, side: -1 }, { kind: 'wall', wallId: 'w2', t: 0.576667, z: 2.6, side: -1 },
    ]);
    expect(routeProblems(p, door)).toEqual([]);
  });

  it('gives К2 for a Кабел through it, and nothing for one through brick, whose crossing is marked in the Plan', () => {
    const p = flat('concrete');
    p.cables.push(cable([ceil(3, 1), ceil(5, 1)]));
    expect(obstacleFindings(p).map((f) => [f.check, f.detail])).toEqual([['К2', 'Пробив през стоманобетонна стена С2']]);
    const q = flat('brick');
    q.cables.push(cable([ceil(3, 1), ceil(5, 1)]));
    expect(obstacleFindings(q)).toEqual([]);
    expect(partitionCrossings(q, ceil(3, 1), ceil(5, 1))).toEqual([{ x: 4, y: 1 }]);
  });

  it('does not count a run along its face, or one that ends on it', () => {
    const p = flat('concrete');
    expect(segmentCrossings(p, route([{ kind: 'wall', wallId: 'w2', t: 0.2, z: 1, side: 1 }, { kind: 'wall', wallId: 'w2', t: 0.8, z: 1, side: 1 }]), 0)).toEqual([]);
    expect(segmentCrossings(p, route([ceil(3, 1), { kind: 'wall', wallId: 'w2', t: 0.5, z: 2.6, side: 1 }]), 0)).toEqual([]);
    expect(segmentCrossings(p, route([{ kind: 'wall', wallId: 'w2', t: 0.5, z: 1, side: 1 }, { kind: 'wall', wallId: 'w2', t: 0.5, z: 1, side: -1 }]), 0)).toMatchObject([{ kind: 'wall' }]);
  });
});

describe('Забранена зона', () => {
  it('on a wall: a detour over or under it with straight runs, and straight through (К3)', () => {
    const p = flat();
    p.zones.push({ id: 'z1', name: 'ЗЗ1', on: 'wall', wallId: 'w1', side: 1, t1: 0.25, t2: 0.375, z1: 0.5, z2: 1.5, reason: 'Тръби' });
    const r = route([{ kind: 'wall', wallId: 'w1', t: 0.125, z: 1, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.5, z: 1, side: 1 }]);
    const v = crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!);
    expect(v.map((x) => [x.label, x.check, r2(x.extra)])).toEqual([
      ['обход отгоре (по контура)', undefined, 1.1], ['обход отдолу (по контура)', undefined, 1.1], ['направо през зоната', 'К3', 0],
    ]);
    const under = applyVariant(r, 0, 'z1', v[1]!);
    expect(under.points.map((q) => (q.kind === 'wall' ? [r2(q.t * 8), r2(q.z)] : q))).toEqual([[1, 1], [1.95, 1], [1.95, 0.45], [3.05, 0.45], [3.05, 1], [4, 1]]);
  });

  it('gives К3 for a Кабел through it, but not in the cavity of an Обшивка, where it passes in front', () => {
    const p = flat();
    p.zones.push({ id: 'z1', name: 'ЗЗ1', on: 'wall', wallId: 'w1', side: 1, t1: 0.25, t2: 0.375, z1: 0.5, z2: 1.5, reason: '' });
    const pts: CablePoint[] = [{ kind: 'wall', wallId: 'w1', t: 0.125, z: 1, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.5, z: 1, side: 1 }];
    p.cables.push(cable(pts));
    expect(obstacleFindings(p).map((f) => [f.check, f.detail])).toEqual([['К3', 'през Забранена зона ЗЗ1']]);
    p.linings.push({ id: 'l1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0, t2: 0.6, depth: 0.05, insulation: false });
    expect(obstacleFindings(p)).toEqual([]);
    expect(crossingVariants(p, route(pts), 0, segmentCrossings(p, route(pts), 0)[0]!).map((x) => x.label)).toContain('мини пред нея, в кухината');
  });

  it('on the floor: round it, and К3 for a Рамка mounted in a зона on a wall', () => {
    const p = flat();
    p.zones.push({ id: 'z1', name: 'ЗЗ1', on: 'floor', x1: 1, y1: 0.5, x2: 2, y2: 1, reason: 'Подово отопление' });
    const r = route([{ kind: 'floor', x: 0.5, y: 0.75 }, { kind: 'floor', x: 2.5, y: 0.75 }]);
    expect(crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!).map((x) => x.label)).toEqual(['обход отляво (по контура)', 'обход отдясно (по контура)', 'направо през зоната']);
    p.zones.push({ id: 'z2', name: 'ЗЗ2', on: 'wall', wallId: 'w1', side: 1, t1: 0.25, t2: 0.5, z1: 0, z2: 1, reason: '' });
    p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.3, side: 1, z: 0.3, slots: 1, ip: 'IP20', orient: 'h', modules: [] });
    expect(obstacleFindings(p)).toEqual([{ check: 'К3', sel: { kind: 'device', id: 'd1' }, name: 'Рамка К1', detail: 'в Забранена зона ЗЗ2' }]);
  });
});

describe('Претъпкан Отвор (К7)', () => {
  it('is the outer sections of its Кабели over its area, over 40 % by default', () => {
    const p = flat('concrete');
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.5, z: 2.4, dia: 0.02, status: 'existing', reason: '' });
    const through = (id: string) => ({ ...cable([ceil(3, 1.5), { kind: 'hole', holeId: 'o1' }, ceil(5, 1.5)]), id, name: id });
    p.cables.push(through('Каб1'));
    // 3×2,5: D 9,5 mm; 9,5² / 20² = 22,6 %
    expect(r2(holeFill(p, p.holes[0]!).value)).toBe(0.23);
    expect(obstacleFindings(p)).toEqual([]);
    p.cables.push(through('Каб2'));
    expect(obstacleFindings(p)).toEqual([{ check: 'К7', sel: { kind: 'hole', id: 'o1' }, name: 'Отвор О1', detail: '45 % > 40 %' }]);
    p.settings.holeFill = 0.5;
    expect(obstacleFindings(p)).toEqual([]);
    expect(holeFill(p, p.holes[0]!).derivation.calc).toBe('запълване = (9,5² + 9,5²) / 20² = 45 %');
    // an outer diameter set on the Кабел by hand comes before the table
    p.cables[1]!.outerDia = 12;
    expect(holeFill(p, p.holes[0]!).derivation.calc).toBe('запълване = (9,5² + 12,0²) / 20² = 59 %');
    expect(holeFill(p, p.holes[0]!).derivation.inputs.find((i) => i.name === 'D Каб2')?.source.kind).toBe('field');
  });
});

describe('around', () => {
  it('gives both ways round a square, in and out where the line meets it', () => {
    const sq = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    expect(around(sq, { x: -1, y: 0.5 }, { x: 2, y: 0.5 })).toEqual([
      [{ x: 0, y: 0.5 }, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }],
      [{ x: 0, y: 0.5 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0.5 }],
    ]);
    expect(around(sq, { x: 0.5, y: 0.5 }, { x: 2, y: 0.5 })).toBeNull();
  });
});

describe('Прегледът на #117', () => {
  const twoBeams = () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 0, x2: 1, y2: 3, w: 0.25, off: 0, depth: 0.35 }, { id: 'b2', name: 'Г2', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    return p;
  };
  /** Takes the way of each crossing asked by its label, in the order they come. */
  const walk = (p: Project, r: Route, labels: string[], problemsOnly = false) => {
    const asked: string[] = [];
    return walkCrossings(p, r, 0, {
      problemsOnly,
      auto: (c) => asked.push('auto ' + c.id),
      ask: async (_r, _i, c, ways) => { asked.push(c.id); const l = labels.shift(); return ways.find((w) => w.label === l) ?? null; },
    }).then((to) => ({ to, asked }));
  };

  it('keeps a Пробив through one Греда when the next one on the same участък is gone round', () => {
    const p = twoBeams(), r = route([ceil(0.5, 1.5), ceil(2.5, 1.5)]);
    const drill = crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!).find((v) => v.check)!;
    const through = applyVariant(r, 0, 'b1', drill);
    const round = crossingVariants(p, through, 0, segmentCrossings(p, through, 0)[1]!)[0]!;
    const both = applyVariant(through, 0, 'b2', round);
    expect(both.segments).toEqual([{ place: 'plaster', conduit: true, drill: { b1: 25 } }]);
    // Г1 straight through, Г2 round its surface: 2 + 0,70
    expect(r2(cableLength(p, both).value)).toBe(2.7);
    p.cables.push(cable(both.points, both.segments));
    expect(obstacleFindings(p).map((f) => f.detail)).toEqual(['Пробив през Греда Г1']);
  });

  it('does not take the detour of a Греда away with a Пробив through a Колона on the same участък', async () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 0, x2: 1, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 1.5, w: 0.3, d: 0.3, a: 0 });
    const { to, asked } = await walk(p, route([ceil(0.5, 1.5), ceil(3, 1.5)]), ['обход по повърхността ѝ (страна, дъно, страна)', 'Пробив']);
    expect(asked).toEqual(['b1', 'k1']);
    expect(to!.segments).toEqual([{ place: 'plaster', conduit: true, drill: { k1: 25 } }]);
    // 2,5 + the detour under Г1
    expect(r2(cableLength(p, to!).value)).toBe(3.2);
  });

  it('does not count a run along the face of a wall past a Колона that sticks out of it', () => {
    const p = flat(); p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 0, w: 0.4, d: 0.4, a: 0 });
    for (const side of [1, -1]) {
      const r = route([{ kind: 'wall', wallId: 'w1', t: 0.125, z: 2.4, side }, { kind: 'wall', wallId: 'w1', t: 0.375, z: 2.4, side }]);
      expect(segmentCrossings(p, r, 0)).toEqual([]);
    }
  });

  it('asks about the same Колона on every участък that crosses it', async () => {
    const p = flat(); p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 1.5, w: 0.3, d: 1, a: 0 });
    const { to, asked } = await walk(p, route([ceil(1, 1.3), ceil(3, 1.3), ceil(3, 1.7), ceil(1, 1.7)]), ['обход отляво', 'обход отляво'], true);
    expect(asked).toEqual(['k1', 'k1']);
    expect(routeProblems(p, to!)).toEqual([]);
  });

  it('settles crossings past the 50th участък', async () => {
    const p = flat(); p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 2.5, w: 0.3, d: 0.3, a: 0 });
    const pts = Array.from({ length: 60 }, (_, k) => ceil(1 + (k % 2) * 0.01, 0.5 + k * 0.01));
    const { asked } = await walk(p, route([...pts, ceil(1, 2.5), ceil(3, 2.5)]), ['обход отляво']);
    expect(asked).toEqual(['k1']);
  });

  it('does not offer an Отвор or a door whose way goes through another wall', () => {
    const p = flat('concrete');
    // the Отвор and the door in С2 are past the brick С3, which the way to them would go through
    p.layout.walls.push({ id: 'w3', name: 'С3', x1: 3, y1: 2, x2: 5, y2: 2, th: 0.2, material: 'brick' });
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.9, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    p.layout.doors.push({ id: 'v1', wallId: 'w2', t: 0.9, w: 0.4, h: 2.05, kind: 'door', z: 0 });
    const r = route([ceil(3, 1), ceil(5, 1)]);
    expect(crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!).map((v) => v.label)).toEqual(['Пробив']);
  });

  it('keeps a Кабел that ends in a deleted Отвор, with the end where the Отвор was and a Пробив', () => {
    const p = flat('concrete');
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.5, z: 2.4, dia: 0.04, status: 'existing', reason: '' });
    p.cables.push(cable([ceil(3, 1.5), { kind: 'hole', holeId: 'o1' }]));
    const [hole] = p.holes; p.holes = [];
    releaseGoneHoles(p, [hole!]);
    expect(p.cables[0]).toMatchObject({ points: [ceil(3, 1.5), { kind: 'wall', wallId: 'w2', t: 0.5, z: 2.4, side: 1 }], segments: [{ drill: { w2: 40 } }] });
  });
});

describe('Решенията по #117', () => {
  it('asks at a Греда without an Отвор: its detour or a Пробив; one way only is taken at once', async () => {
    const p = flat('concrete');
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    const asked: string[] = [];
    const to = await walkCrossings(p, route([ceil(1, 1.5), ceil(5, 1.5)]), 0, {
      problemsOnly: false,
      auto: (c, v) => asked.push(`auto ${c.id}: ${v.label}`),
      ask: async (_r, _i, c, ways) => { asked.push(`${c.id}: ${ways.map((w) => w.label).join(' · ')}`); return ways[0]!; },
    });
    // the стоманобетонна стена has no Отвор and no door: its Пробив is the one way, taken at once
    expect(asked).toEqual(['b1: обход по повърхността ѝ (страна, дъно, страна) · Пробив', 'auto w2: Пробив']);
    expect(to!.segments).toEqual([{ place: 'plaster', conduit: true, drill: { w2: 25 } }]);
  });

  it('offers „мини пред нея“ only with a cavity in front of the зона, and there is no К3 in it', () => {
    const p = flat();
    p.zones.push({ id: 'z1', name: 'ЗЗ1', on: 'ceiling', x1: 1, y1: 1, x2: 2, y2: 2, reason: '' });
    const r = route([ceil(0.5, 1.5), ceil(2.5, 1.5)]), labels = () => crossingVariants(p, r, 0, segmentCrossings(p, r, 0)[0]!).map((v) => v.label);
    expect(labels()).not.toContain('мини пред нея, в кухината');
    // an Окачен таван over a part of the run, but not under the зона: still К3
    p.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[0, 0], [0.9, 0], [0.9, 3], [0, 3]], h: 2.4, insulation: false });
    p.cables.push(cable(r.points));
    expect(obstacleFindings(p).map((f) => f.check)).toEqual(['К3']);
    expect(labels()).toContain('направо през зоната');
    // under the whole зона: the Кабел runs in the cavity, in front of it
    p.ceilings[0]!.pts = [[0, 0], [3, 0], [3, 3], [0, 3]];
    expect(labels()).toEqual(['обход отляво (по контура)', 'обход отдясно (по контура)', 'мини пред нея, в кухината']);
    expect(obstacleFindings(p)).toEqual([]);
  });

  it('snaps a point near an Отвор into it', () => {
    const p = flat('concrete');
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    expect(holeNear(p, 4.03, 1.52, 0.05)?.id).toBe('o1');
    expect(holeNear(p, 4.2, 1.5, 0.05)).toBeUndefined();
    // drawn into it, the Кабел crosses nothing: no card and no К2
    expect(routeProblems(p, route([ceil(3, 1.5), { kind: 'hole', holeId: 'o1' }, ceil(5, 1.5)]))).toEqual([]);
  });
});
