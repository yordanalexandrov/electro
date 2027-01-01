import { describe, expect, it } from 'vitest';
import type { CablePoint, NicheStrip, ProfileStrip, Project } from './index.ts';
import { emptyProject } from './index.ts';
import { addCable } from './cables.ts';
import { placeNiche, placeStrip } from './devices.ts';
import { followDevice, followDevices, grabDevice } from './follow.ts';
import { ptPos } from './geometry.ts';
import { sampleProject } from './sample.ts';
import { dragStripPoint, flipStrip, shiftStrip } from './strips.ts';

const H = 2.5;
const dev = (deviceId: string): CablePoint => ({ kind: 'device', deviceId });
const ceil = (x: number, y: number): CablePoint => ({ kind: 'ceiling', x, y });
const wall = (u: number, z: number): CablePoint => ({ kind: 'wall', wallId: 'w1', t: u / 10, z, side: 1 });

// A 10 m wall along x; the кутия „b“ and the lamp „l“ on the ceiling, the кутия „wb“ on the wall at 2 m, the кутия „s“ under it.
function scene(...points: CablePoint[]): Project {
  const P = emptyProject();
  P.layout.H = H;
  P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 10, y2: 0, th: 0.12, material: 'brick' });
  P.devices.push(
    { id: 'b', type: 'box', name: 'РК1', wallId: null, x: 2, y: 2, z: null },
    { id: 'l', type: 'box', name: 'РК2', wallId: null, x: 6, y: 2, z: null },
    { id: 'wb', type: 'box', name: 'РК3', wallId: 'w1', t: 0.2, side: 1, x: 2, y: 0, z: 2 },
    { id: 's', type: 'box', name: 'РК4', wallId: 'w1', t: 0.2, side: 1, x: 2, y: 0, z: 0.3 },
  );
  addCable(P, { points, circuitId: null, cores: 3, section: 1.5 });
  return P;
}
const trace = (P: Project, i = 0) => P.cables[i]!.points.map((p) => { const q = ptPos(P, p); return [q.x, q.y, q.z].map((v) => Math.round(v * 1000) / 1000 + 0); });
function move(P: Project, id: string, to: { x?: number; y?: number; t?: number; z?: number; side?: number }, keep = false) {
  const g = grabDevice(P, id); Object.assign(P.devices.find((d) => d.id === id)!, to); followDevice(P, g, keep); return g;
}

describe('Кабелите следват устройството', () => {
  it('slides the corner beside a кутия on the ceiling, and only lengthens the run after it', () => {
    const P = scene(dev('b'), ceil(4, 2), ceil(4, 5), ceil(8, 5));
    move(P, 'b', { x: 1, y: 3 });
    expect(trace(P)).toEqual([[1, 3, H], [4, 3, H], [4, 5, H], [8, 5, H]]);
  });

  it('does the same from the other end of the Кабел, and on both sides of a кутия in the middle', () => {
    const P = scene(ceil(0, 5), ceil(1, 5), ceil(1, 2), dev('b'), ceil(4, 2), ceil(4, 5));
    move(P, 'b', { y: 3 });
    expect(trace(P)).toEqual([[0, 5, H], [1, 5, H], [1, 3, H], [2, 3, H], [4, 3, H], [4, 5, H]]);
  });

  it('takes along a point in the middle of a straight run', () => {
    const P = scene(dev('b'), ceil(3, 2), ceil(4, 2), ceil(4, 5));
    move(P, 'b', { y: 1 });
    expect(trace(P)).toEqual([[2, 1, H], [3, 1, H], [4, 1, H], [4, 5, H]]);
  });

  it('keeps a run that goes straight to another device, with a corner at the кутия', () => {
    const P = scene(dev('b'), dev('l'));
    P.cables[0]!.segments = [{ place: 'cavity', conduit: false }];
    move(P, 'b', { x: 1, y: 3 });
    expect(trace(P)).toEqual([[1, 3, H], [1, 2, H], [6, 2, H]]);
    expect(P.cables[0]!.segments).toEqual([{ place: 'cavity', conduit: false }, { place: 'cavity', conduit: false }]);
  });

  it('leaves the point where the Кабел goes down the wall', () => {
    const P = scene(dev('b'), wall(2, H), dev('s'));
    move(P, 'b', { x: 3 });
    expect(trace(P)).toEqual([[3, 2, H], [2, 2, H], [2, 0, H], [2, 0, 0.3]]);
  });

  it('takes the upright over a кутия on a wall along, and the run on the ceiling after it', () => {
    const P = scene(dev('wb'), wall(2, H), ceil(2, 3), ceil(5, 3));
    move(P, 'wb', { t: 0.3, z: 1.8 });
    expect(trace(P)).toEqual([[3, 0, 1.8], [3, 0, H], [3, 3, H], [5, 3, H]]);
  });

  it('keeps the upright over a device under a кутия on a wall', () => {
    const P = scene(dev('wb'), dev('s'));
    move(P, 'wb', { t: 0.4 });
    expect(trace(P)).toEqual([[4, 0, 2], [2, 0, 2], [2, 0, 0.3]]);
    expect(P.cables[0]!.points[1]).toMatchObject({ kind: 'wall', wallId: 'w1', side: 1 });
  });

  it('keeps a run to an Отвор in the same wall, with a corner at the device', () => {
    const P = scene(dev('wb'), { kind: 'hole', holeId: 'o1' });
    P.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 2, dia: 0.05, status: 'existing', reason: '' });
    move(P, 'wb', { z: 1.5 });
    expect(trace(P)).toEqual([[2, 0, 1.5], [2, 0, 2], [5, 0, 2]]);
  });

  it('puts the corner on a slanted wall where the run meets it', () => {
    const P = scene(dev('wb'), dev('l'));
    Object.assign(P.layout.walls[0]!, { x2: 10, y2: 10 }); // the lamp at (6, 2) is level with 0.2 of the wall
    P.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 0, x2: 10, y2: 0, th: 0.12, material: 'brick' });
    move(P, 'wb', { t: 0.4 });
    expect(trace(P)).toEqual([[4, 4, 2], [2, 2, H], [6, 2, H]]);
  });

  it('does not go back to a point of a straight run the кутия went past', () => {
    for (const y of [2, 3]) {
      const P = scene(dev('b'), ceil(3, 2), ceil(4, 2), ceil(4, 5));
      move(P, 'b', { x: 3.5, y });
      expect(trace(P)).toEqual([[3.5, y, H], [4, y, H], [4, 5, H]]);
      expect(P.cables[0]!.segments).toHaveLength(2);
    }
  });

  it('drops a corner that came onto the point beside it', () => {
    const P = scene(dev('b'), ceil(2, 3), ceil(6, 3), dev('l'));
    move(P, 'b', { y: 3 });
    expect(trace(P)).toEqual([[2, 3, H], [6, 3, H], [6, 2, H]]);
    expect(P.cables[0]!.segments).toHaveLength(2);
  });

  it('leaves the other points with `keep`, also when the key is pressed in the middle, and goes back without a trace', () => {
    const P = scene(dev('b'), ceil(4, 2), ceil(4, 5)), was = structuredClone(P.cables);
    const g = move(P, 'b', { y: 3 });
    followDevice(P, g, true);
    expect(P.cables).toEqual(was);
    followDevice(P, g);
    expect(trace(P)[1]).toEqual([4, 3, H]);
    P.devices[0]!.y = 2; followDevice(P, g);
    expect(P.cables).toEqual(was);
  });

  it('leaves the other points when the device goes to the other face', () => {
    const P = scene(dev('wb'), wall(2, H), ceil(2, 3));
    move(P, 'wb', { t: 0.3, side: -1 });
    expect(trace(P)).toEqual([[3, 0, 2], [2, 0, H], [2, 3, H]]);
  });

  it('keeps every Участък with its points in the sample flat, whichever device moves', () => {
    for (const { id } of sampleProject().devices) {
      const P = sampleProject(), d = P.devices.find((x) => x.id === id)!;
      move(P, id, d.wallId ? { t: d.t! + 0.02, z: d.z! + 0.1 } : { x: d.x! + 0.3, y: d.y! + 0.2 });
      for (const c of P.cables) {
        expect(c.segments).toHaveLength(c.points.length - 1);
        for (const p of trace(P, P.cables.indexOf(c)).flat()) expect(Number.isFinite(p)).toBe(true);
      }
    }
  });
});

describe('Кабелите следват Лампа и ЛЕД лента', () => {
  const ceiling = (P: Project) => { const c = { id: 't', name: 'ОТ1', pts: [[0, 0.06], [8, 0.06], [8, 4], [0, 4]] as [number, number][], h: 2.3, insulation: false }; P.ceilings.push(c); return c; };

  it('follows a Луна under an Окачен таван, also when it goes under it or from under it', () => {
    const P = scene(dev('b'), ceil(4, 2), ceil(4, 5)), c = ceiling(P);
    P.devices[0] = { id: 'b', type: 'light', kind: 'downlight', name: 'Л1', wallId: null, x: 2, y: 2, z: null, power: 7, ip: 'IP20', group: null };
    move(P, 'b', { x: 1, y: 3 });
    expect(trace(P)).toEqual([[1, 3, 2.3], [4, 3, H], [4, 5, H]]);
    c.pts = [[0, 0.06], [8, 0.06], [8, 3.5], [0, 3.5]];
    move(P, 'b', { y: 4 });
    expect(trace(P)).toEqual([[1, 4, H], [4, 4, H], [4, 5, H]]);
  });

  describe('в Профил', () => {
    const strip = (P: Project): ProfileStrip => { const s = placeStrip(P, [[2, 3], [5, 3]])!; P.cables[0]!.points[0] = dev(s.id); return s; };
    const lit = () => { const P = scene(dev('b'), ceil(2, 5), ceil(6, 5)); return { P, s: strip(P) }; };

    it('follows its захранен край when the whole of it moves, or stays with `keep`', () => {
      const { P, s } = lit(), g = grabDevice(P, s.id);
      shiftStrip(s, 1, 0.5); followDevice(P, g);
      expect(trace(P)).toEqual([[3, 3.5, H], [3, 5, H], [6, 5, H]]);
      followDevice(P, g, true);
      expect(trace(P)).toEqual([[3, 3.5, H], [2, 5, H], [6, 5, H]]);
    });

    it('follows the handle of the захранен край, and stays with that of the other', () => {
      const { P, s } = lit(), was = structuredClone(P.cables), g = grabDevice(P, s.id);
      dragStripPoint(P, s, 1, { x: 5, y: 4 }, null); followDevice(P, g);
      expect(P.cables).toEqual(was);
      dragStripPoint(P, s, 0, { x: 3, y: 3 }, null); followDevice(P, g);
      expect(trace(P)).toEqual([[3, 3, H], [3, 5, H], [6, 5, H]]);
    });

    it('is not followed by „Обърни“: only the point in it goes to the other край', () => {
      const { P, s } = lit(); flipStrip(s);
      expect(trace(P)).toEqual([[5, 3, H], [2, 5, H], [6, 5, H]]);
    });
  });

  describe('в Ниша', () => {
    /** two ленти along the край by С1, захранени at 1 and at 5 m, 0,1 m from the face of the wall */
    function niches(points: (a: string, b: string) => CablePoint[]): { P: Project; a: NicheStrip; b: NicheStrip } {
      const P = scene(dev('b'), dev('l')), c = ceiling(P), a = placeNiche(P, c, 0, 1, 3), b = placeNiche(P, c, 0, 5, 7), cable = P.cables[0]!;
      cable.points = points(a.id, b.id); cable.segments = cable.points.slice(1).map(() => ({ place: 'cavity', conduit: false }));
      return { P, a, b };
    }
    /** the край goes 1 m into the room, and the wall with it, for the Ниша to stay by it */
    const pull = (P: Project) => { const c = P.ceilings[0]!; c.pts[0] = [0, 1.06]; c.pts[1] = [8, 1.06]; Object.assign(P.layout.walls[0]!, { y1: 1, y2: 1 }); };

    it('follows a лента that slides along its край', () => {
      const { P, a } = niches((id) => [dev(id), ceil(1, 3), ceil(6, 3)]), g = grabDevice(P, a.id);
      a.from += 0.125; a.to += 0.125; followDevice(P, g);
      expect(trace(P)).toEqual([[2, 0.16, 2.3], [2, 3, H], [6, 3, H]]);
    });

    it('follows every лента of a таван that moves, each Кабел once for all of them', () => {
      const { P, a, b } = niches((x, y) => [dev(x), dev(y), ceil(5, 3), ceil(6, 3)]), was = structuredClone(P.cables);
      const g = [a, b].map((s) => grabDevice(P, s.id));
      for (let i = 0; i < 2; i++) {
        pull(P); followDevices(P, g);
        expect(trace(P)).toEqual([[1, 1.16, 2.3], [5, 1.16, 2.3], [5, 3, H], [6, 3, H]]);
        expect(P.cables[0]!.segments).toHaveLength(3);
      }
      followDevices(P, g, true);
      expect(P.cables).toEqual(was);
    });
  });
});
