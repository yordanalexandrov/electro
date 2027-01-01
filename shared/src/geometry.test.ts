import { describe, expect, it } from 'vitest';
import { emptyProject, type Cable, type Project, type Strip } from './index.ts';
import { cableLength, ceilingOnRay, deviceRoom, devMount, devPos, nearestWall, projWall, sideOf, wallN, wallOff, polyCentroid, bounds, isEmptyProject, totalsByType, withReserve, roomAt, roomName } from './geometry.ts';

// One 4 m wall along the x axis, ceiling at 2.6 m.
function room(): Project {
  const p = emptyProject();
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  return p;
}

describe('cable length', () => {
  it('adds the horizontal run and every vertical drop', () => {
    const p = room();
    p.devices.push(
      { id: 'd1', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
      { id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 3, y: 2, z: null, power: 15, ip: 'IP20', group: null },
    );
    const c = { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [
      { kind: 'device', deviceId: 'd1' },          // (1, 0) at 1.5
      { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.6 }, // straight up 1.1
      { kind: 'ceiling', x: 1, y: 2 },              // 2 across the ceiling
      { kind: 'device', deviceId: 'd2' },          // 2 more to the light
    ] } as const;
    expect(cableLength(p, { ...c, segments: [], points: [...c.points] }).value).toBeCloseTo(5.1, 9);
  });

  it('grows by the side, the bottom and the side of a Греда that a ceiling run crosses, and says so', () => {
    const p = room();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    const c: Cable = { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 1, y: 1 }, { kind: 'ceiling', x: 3, y: 1 }] };
    const L = cableLength(p, c);
    expect(L.value).toBeCloseTo(2.7, 9);
    expect(L.derivation.inputs.map((i) => i.name)).toContain('обход на Греда Г1');
  });

  it('does not go round a Греда on a run along a wall under it', () => {
    const p = room();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    const c: Cable = { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'wall', wallId: 'w1', t: 0.25, z: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 1 }] };
    expect(cableLength(p, c).value).toBeCloseTo(2, 9);
  });

  it('caps heights at the ceiling', () => {
    const p = room();
    p.devices.push({ id: 'd1', type: 'box', name: 'РК1', wallId: 'w1', t: 0, side: 1, z: 3.5 });
    expect(devPos(p, p.devices[0]!)).toEqual({ x: 0, y: 0, z: 2.6 });
  });

  it('totals cable length by cable type', () => {
    const p = room();
    p.cables.push(
      { id: 'a', name: 'a', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 2, y: 1 }] },
      { id: 'b', name: 'b', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 0, y: 4 }] },
      { id: 'c', name: 'c', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 0, y: 2 }] },
    );
    const t = totalsByType(p);
    expect(t.all.value).toBe(6);
    expect(Object.fromEntries(Object.entries(t.by).map(([k, d]) => [k, d.value]))).toEqual({ 'СВТ 3×1,5 mm²': 3, 'СВТ 3×2,5 mm²': 3 });
    expect(t.by['СВТ 3×1,5 mm²']!.derivation.calc).toBe('Σ L = 2,00 + 1,00 = 3,00 м');
    expect(t.by['СВТ 3×1,5 mm²']!.derivation.inputs.map((i) => [i.name, i.value, i.source.kind])).toEqual([['a', '2,00 м', 'calc'], ['c', '1,00 м', 'calc']]);
    expect(t.all.derivation.calc).toBe('Σ L = 2,00 + 3,00 + 1,00 = 6,00 м');
  });

  it('explains its length with the formula, the numbers of every segment and where they come from', () => {
    const p = room();
    p.devices.push(
      { id: 'd1', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
      { id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 3, y: 2, z: null, power: 15, ip: 'IP20', group: null },
    );
    const { derivation } = cableLength(p, { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [
      { kind: 'device', deviceId: 'd1' },
      { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.6 },
      { kind: 'ceiling', x: 1, y: 2 },
      { kind: 'device', deviceId: 'd2' },
    ] });
    expect(derivation.calc).toBe('L = 1,10 + 2,00 + 2,00 = 5,10 м');
    expect(derivation.inputs.map((i) => [i.name, i.value])).toEqual([
      ['Т1 → таван до стена С1', '0,00 + 1,10 м'],
      ['таван до стена С1 → таван', '2,00 + 0,00 м'],
      ['таван → Л1', '2,00 + 0,00 м'],
    ]);
    expect(derivation.inputs[0]!.source).toEqual({ kind: 'field', label: 'Трасето на Кабел Каб1 и мястото на Т1' });
  });

  it('explains the length with the reserve from the 10 % default', () => {
    const p = room();
    const c = { id: 'c', name: 'К', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 0, y: 1 }, { kind: 'ceiling', x: 2, y: 1 }] } as Cable;
    const r = withReserve(p, cableLength(p, c));
    expect(r.value).toBeCloseTo(2.2, 9);
    expect(r.derivation.calc).toBe('Lз = 2,00 м × 1,10 = 2,20 м');
    expect(r.derivation.inputs.map((i) => i.source.kind)).toEqual(['calc', 'setting']);
  });
});

describe('walls', () => {
  const w = { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' as const };

  it('has its normal pointing to the +y side for a wall drawn along +x', () => {
    expect(wallN(w)).toEqual({ x: -0, y: 1 });
    expect(sideOf(w, 2, 1)).toBe(1);
    expect(sideOf(w, 2, -1)).toBe(-1);
  });

  it('projects a point onto the wall and clamps it to the ends', () => {
    expect(projWall(w, 1, 3)).toEqual({ t: 0.25, x: 1, y: 0, d: 3 });
    expect(projWall(w, -2, 0)).toEqual({ t: 0, x: 0, y: 0, d: 2 });
  });

  it('offsets a point to the face of the wall', () => {
    const o = wallOff(w, 0.5, -1, 0.04);
    expect(o.x).toBeCloseTo(2, 9);
    expect(o.y).toBeCloseTo(-0.1, 9);
  });

  it('finds the nearest wall within a distance', () => {
    const p = room();
    p.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 3, x2: 4, y2: 3, th: 0.12, material: 'brick' });
    expect(nearestWall(p, 1, 2.5, 1)?.wall.id).toBe('w2');
    expect(nearestWall(p, 1, 1.5, 1)).toBeNull();
  });
});

describe('plan helpers', () => {
  it('finds the centroid of a room polygon', () => {
    expect(polyCentroid([[0, 0], [4, 0], [4, 2], [0, 2]])).toEqual({ x: 2, y: 1 });
  });

  it('tells an empty Project: no walls, no devices and no cables', () => {
    expect(isEmptyProject(emptyProject())).toBe(true);
    expect(isEmptyProject(room())).toBe(false);
    const p = emptyProject();
    p.devices.push({ id: 'd', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group: null });
    expect(isEmptyProject(p)).toBe(false);
  });

  it('bounds an empty Project with a default 6 × 4 m area', () => {
    expect(bounds(emptyProject())).toEqual({ minx: 0, miny: 0, maxx: 6, maxy: 4, empty: true });
  });
});

describe('Стаи', () => {
  const flat = () => {
    const p = emptyProject();
    p.layout.rooms.push(
      { id: 'r1', name: 'Баня', kind: 'bathroom', bonding: false, pts: [[0, 0], [2, 0], [2, 2], [0, 2]] },
      { id: 'r2', name: ' ', kind: null, bonding: false, pts: [[2, 0], [5, 0], [5, 2], [3, 3], [2, 2]] },
    );
    return p;
  };

  it('takes a ЛЕД лента to be in the Стая of its захранен край, and with that край in no Стая, in the one most of it is in', () => {
    const p = flat();
    const at = (x: number, fed: 'start' | 'end') => deviceRoom(p, { id: 's', name: 'ЛЕД1', type: 'light', kind: 'profile', wallId: null, z: null, line: [[x, 1], [4.5, 1]], wattsPerMetre: 10, fed, driverPlace: '', ip: 'IP20', group: null } satisfies Strip as Strip)?.id;
    expect([at(1.5, 'start'), at(1.5, 'end'), at(-0.05, 'start')]).toEqual(['r1', 'r2', 'r2']);
  });
  it('finds the Стая a point is in', () => {
    const p = flat();
    expect([roomAt(p, 1, 1)?.id, roomAt(p, 4, 1)?.id, roomAt(p, 3, 2.5)?.id, roomAt(p, 6, 1)?.id]).toEqual(['r1', 'r2', 'r2', undefined]);
  });

  it('names a Стая without a name by its place', () => {
    const p = flat();
    expect(p.layout.rooms.map((r) => roomName(p, r))).toEqual(['Баня', 'Стая 2']);
  });
});

describe('Устройство на тавана в 3D', () => {
  // the slab at 2.6 m, an Окачен таван at 2.4 m over x = 0…2
  const low = (): Project => { const p = room(); p.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[0, 0], [2, 0], [2, 4], [0, 4]], h: 2.4, insulation: false }); return p; };
  const lamp = (x: number, z: number | null = null) => ({ id: 'l', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x, y: 1, z, power: 15, ip: 'IP20', group: null }) as const;

  it('is fixed to the Окачен таван over it, to the slab where there is none, and at its own height when it has one', () => {
    expect(devMount(low(), lamp(1))).toEqual({ pos: { x: 1, y: 1, z: 2.4 }, out: { x: 0, y: 0, z: -1 }, wall: false });
    expect(devMount(low(), lamp(3)).pos.z).toBe(2.6);
    expect(devMount(low(), lamp(3, 2.2)).pos.z).toBe(2.2);
  });

  it('on a wall is fixed to the face it is on', () => {
    const { pos, out, wall } = devMount(low(), { id: 'b', type: 'box', name: 'РК1', wallId: 'w1', t: 0.5, side: -1, z: 2.5 });
    expect(wall).toBe(true);
    expect(pos.x).toBeCloseTo(2); expect(pos.y).toBeCloseTo(-0.06); expect(pos.z).toBe(2.5);
    expect(out.y).toBeCloseTo(-1);
  });

  // a camera 5 m high that looks down at 45° along x: at 2.6 m it is 2.4 m on, at 2.4 m it is 2.6 m on
  const from = (x: number) => ({ x, y: 1, z: 5 }), down = { x: 1, y: 0, z: -1 };
  it('is pointed at on the ceiling it is on: the Окачен таван, or the slab where there is none', () => {
    expect(ceilingOnRay(low(), from(-1.6), down)!.x).toBeCloseTo(1); // the lamp at x = 1 on the gypsum board
    expect(ceilingOnRay(low(), from(0.6), down)!.x).toBeCloseTo(3);  // the lamp at x = 3 on the slab
  });

  it('is pointed at through the step between the two as on the slab', () => {
    expect(ceilingOnRay(low(), from(-0.5), down)!.x).toBeCloseTo(1.9);
  });

  it('is pointed at on its own height when it has one, and not at all when the ray does not reach the ceiling', () => {
    expect(ceilingOnRay(low(), from(0.2), down, 2.2)!.x).toBeCloseTo(3);
    expect(ceilingOnRay(low(), from(1), { x: 1, y: 0, z: 0.5 })).toBeNull();
    expect(ceilingOnRay(low(), from(1), { x: 1, y: 0, z: 0 })).toBeNull();
  });
});
