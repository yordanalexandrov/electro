import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from './index.ts';
import { frameFromTemplate } from './frames.ts';
import { bathFixtures, deviceZone, ipWater, lampIp, zoneShapes } from './bathZones.ts';

/**
 * A баня 3 × 2,5 m: the wall W1 runs along y = 0 (its face to the room at y = 0,06), the
 * Стая is in front of it, and a вана 1,7 × 0,7 m, 55 cm high, stands against W1 from x = 0,15 to 1,85.
 */
function bathroom(fixture = 'Вана', h = 0.55): Project {
  const P = emptyProject();
  P.layout.walls.push({ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 3, y2: 0, th: 0.12, material: 'brick' });
  P.layout.rooms.push({ id: 'r1', name: 'Баня', kind: 'bathroom', bonding: true, pts: [[0, 0.06], [3, 0.06], [3, 2.5], [0, 2.5]] });
  P.layout.furniture.push({ name: fixture, x: 1, y: 0.41, w: 1.7, d: 0.7, h });
  return P;
}
/** A Рамка with one гнездо on W1, `x` m from its start, at the height `z`, on the face `side`. */
const frameAt = (x: number, z: number, side = 1): Device => ({ id: 'k', name: 'К1', wallId: 'W1', t: x / 3, side, z, type: 'frame', ...frameFromTemplate('socket1', null) });
const lampAt = (x: number, y: number): Device => ({ id: 'l', name: 'Л1', wallId: null, x, y, z: null, type: 'light', kind: 'pendant', power: 15, ip: 'IP20', group: null });

describe('зони в банята', () => {
  it('come from a вана or a душ among the furniture, and not from the rest', () => {
    const P = emptyProject();
    for (const name of ['Вана', 'душ кабина', 'Bathtub', 'Shower', 'Мивка', 'Тоалетна', 'Диван', 'Ъглов диван']) P.layout.furniture.push({ name, x: 0, y: 0, w: 1, d: 1, h: 1 });
    expect(bathFixtures(P).map((f) => [f.furniture.name, f.kind])).toEqual([['Вана', 'bath'], ['душ кабина', 'shower'], ['Bathtub', 'bath'], ['Shower', 'shower']]);
  });

  it('put a device on the wall over the вана in zone 1, and in zone 0 under its rim', () => {
    const P = bathroom();
    expect(deviceZone(P, frameAt(1, 1.0))).toBe(1);
    expect(deviceZone(P, frameAt(1, 0.3))).toBe(0);
  });

  it('end zones 1 and 2 at 2,25 m above the floor', () => {
    expect(deviceZone(bathroom(), frameAt(1, 2.2))).toBe(1);
    expect(deviceZone(bathroom(), frameAt(1, 2.3))).toBeNull();
  });

  it('put zone 2 up to 60 cm beyond the вана, and nothing farther', () => {
    const P = bathroom();
    expect(deviceZone(P, frameAt(2.4, 1.0))).toBe(2);
    expect(deviceZone(P, frameAt(2.5, 1.0))).toBeNull();
  });

  it('leave out the other face of the wall: the zones do not go through it into the next Стая', () => {
    expect(deviceZone(bathroom(), frameAt(1, 1.0, -1))).toBeNull();
  });

  it('keep the zones of a вана outside every Стая out of the Стаи', () => {
    const P = bathroom();
    P.layout.furniture[0]!.y = -0.5;
    expect(deviceZone(P, frameAt(1, 1.0))).toBeNull();
  });

  it('put a lamp on the ceiling outside the zones, unless the ceiling is under 2,25 m', () => {
    const P = bathroom();
    expect(deviceZone(P, lampAt(1, 0.5))).toBeNull();
    P.layout.H = 2.2;
    expect(deviceZone(P, lampAt(1, 0.5))).toBe(1);
  });

  it('make zone 0 of a душ only the 10 cm over the floor', () => {
    const P = bathroom('Душ', 2.0);
    expect(deviceZone(P, frameAt(1, 0.05))).toBe(0);
    expect(deviceZone(P, frameAt(1, 0.3))).toBe(1);
  });

  it('give the layer zone 0, 1 and 2 of the вана, zone 2 cut by the walls of its Стая', () => {
    const shapes = zoneShapes(bathroom());
    expect(shapes.map((s) => [s.zone, s.z0, s.z1])).toEqual([[2, 0, 2.25], [1, 0, 2.25], [0, 0, 0.55]]);
    const z2 = shapes[0]!.pts;
    expect(Math.min(...z2.map((p) => p.y))).toBeCloseTo(0.06);
    expect(Math.max(...z2.map((p) => p.y))).toBeCloseTo(1.36);
    expect(Math.min(...z2.map((p) => p.x))).toBeCloseTo(0);
    expect(Math.max(...z2.map((p) => p.x))).toBeCloseTo(2.45);
  });
});

describe('IP в банята', () => {
  it('reads the protection against water from the second digit of the IP', () => {
    expect(['IP20', 'IP44', 'IPX4', 'IP2X', 'IPX7', 'ip65', 'нещо'].map(ipWater)).toEqual([0, 4, 4, 0, 7, 5, 0]);
  });

  it('makes a lamp IP44 in a баня and IP20 elsewhere (§7 т. 2)', () => {
    expect(lampIp('bathroom')).toBe('IP44');
    expect(lampIp('kitchen')).toBe('IP20');
    expect(lampIp(null)).toBe('IP20');
  });
});
