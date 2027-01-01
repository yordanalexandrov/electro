import { describe, expect, it } from 'vitest';
import { removeStructure } from './devices.ts';
import { emptyProject, type Project } from './index.ts';
import {
  beamDetours, beamEnd, columnCorners, columnPlace, dragBeamEnd, dragColumnCorner, hitStructure, hitStructureAll, markBeam, markColumn,
  dropHoles, newHole, holePos, outsideSolids, selectableIn, setWallMaterial, structureEditableIn,
} from './structure.ts';

// A 4 m wall along the x axis and a 3 m one down the y axis, ceiling at 2.6 m.
function flat(): Project {
  const p = emptyProject();
  p.layout.walls.push(
    { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' },
    { id: 'w2', name: 'С2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.2, material: 'concrete' },
  );
  return p;
}
const close = (v: { x: number; y: number }) => ({ x: Math.round(v.x * 1000) / 1000, y: Math.round(v.y * 1000) / 1000 });

describe('Режими', () => {
  it('in „Конструкция“ selects the Конструкция, the walls and the Стаи, but not the Кабели and the устройства', () => {
    expect(['beam', 'column', 'hole', 'wall', 'room'].every((k) => selectableIn('construction', k as never))).toBe(true);
    expect(selectableIn('construction', 'cable')).toBe(false);
    expect(selectableIn('construction', 'device')).toBe(false);
  });

  it('in „Трасе“ selects everything, but the Конструкция is only read there', () => {
    expect(['beam', 'column', 'hole', 'wall', 'room', 'cable', 'device'].every((k) => selectableIn('route', k as never))).toBe(true);
    expect(structureEditableIn('route')).toBe(false);
    expect(structureEditableIn('construction')).toBe(true);
  });
});

describe('Греда', () => {
  it('runs at 0 or 90° to the walls from its first point, on the 10 cm grid', () => {
    const p = flat();
    expect(close(beamEnd(p, { x: 1, y: 1 }, 3.04, 1.3, true))).toEqual({ x: 3, y: 1 });
    expect(close(beamEnd(p, { x: 1, y: 1 }, 1.2, 2.47, true))).toEqual({ x: 1, y: 2.5 });
  });

  it('goes where the pointer is, to the centimetre, without snapping', () => {
    expect(beamEnd(flat(), { x: 1, y: 1 }, 3.041, 1.304, false)).toEqual({ x: 3.04, y: 1.3 });
  });

  it('is marked on a wall along its axis, as long and as wide as the wall', () => {
    const p = flat();
    expect(markBeam(p.layout.walls[0]!)).toEqual({ x1: 0, y1: 0, x2: 4, y2: 0, w: 0.2, off: 0, depth: 0.35 });
  });

  it('moves the dragged end at 0 or 90° to the other one', () => {
    const p = flat(); const b = { id: 'b1', name: 'Г1', ...markBeam(p.layout.walls[0]!) };
    dragBeamEnd(p, b, 2, 3.5, 0.32, true);
    expect(close({ x: b.x2, y: b.y2 })).toEqual({ x: 3.5, y: 0 });
    expect([b.x1, b.y1]).toEqual([0, 0]);
  });
});

describe('Колона', () => {
  it('stands on the grid, square to the plan, away from the walls', () => {
    expect(columnPlace(flat(), 2.04, 1.52, 0.1)).toEqual({ x: 2, y: 1.5, a: 0 });
  });

  it('stands close up to a wall it is clicked by, on the side of the click, turned with it', () => {
    // wall С1 is 0.2 thick: its face is at y = 0.1, the Колона of 0.3 has its centre 0.15 further
    const at = columnPlace(flat(), 2.04, 0.25, 0.2);
    expect({ ...close(at), a: at.a }).toEqual({ x: 2, y: 0.25, a: 0 });
    const below = columnPlace(flat(), 2, -0.2, 0.2);
    expect(close(below)).toEqual({ x: 2, y: -0.25 });
  });

  it('is marked on a wall over its whole footprint', () => {
    const c = markColumn(flat().layout.walls[1]!);
    expect({ ...close(c), w: c.w, d: c.d, a: Math.round(c.a * 1000) / 1000 }).toEqual({ x: 0, y: 1.5, w: 3, d: 0.2, a: 1.571 });
  });

  it('has its corners around its centre, turned with it', () => {
    const corners = columnCorners({ id: 'k', name: 'К1', x: 1, y: 1, w: 0.4, d: 0.2, a: 0 }).map(close);
    expect(corners).toEqual([{ x: 0.8, y: 0.9 }, { x: 1.2, y: 0.9 }, { x: 1.2, y: 1.1 }, { x: 0.8, y: 1.1 }]);
  });

  it('keeps the opposite corner where it was when a corner is dragged', () => {
    const c = { id: 'k', name: 'К1', x: 1, y: 1, w: 0.4, d: 0.2, a: 0 };
    dragColumnCorner(c, 2, 1.5, 1.3);
    expect(columnCorners(c).map(close)[0]).toEqual({ x: 0.8, y: 0.9 });
    expect({ w: Math.round(c.w * 100) / 100, d: Math.round(c.d * 100) / 100 }).toEqual({ w: 0.7, d: 0.4 });
  });
});

describe('Отвор', () => {
  it('goes through a Греда in the middle of its height, at the place along it', () => {
    const p = flat(); p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 1, x2: 3, y2: 1, w: 0.25, off: 0, depth: 0.4 });
    const o = newHole(p, { host: 'beam', hostId: 'b1' }, 1.5, 1.1, null);
    expect(o).toMatchObject({ host: 'beam', hostId: 'b1', t: 0.25, z: 2.4, status: 'existing' });
    expect(close(holePos(p, { id: 'o1', name: 'О1', ...o! }))).toEqual({ x: 1.5, y: 1 });
  });

  it('goes into a стоманобетонна стена at the height clicked, and not into a brick one', () => {
    const p = flat();
    expect(newHole(p, { host: 'wall', hostId: 'w2' }, 0, 1.5, 1.2)).toMatchObject({ host: 'wall', t: 0.5, z: 1.2 });
    expect(newHole(p, { host: 'wall', hostId: 'w1' }, 2, 0, 1.2)).toBeNull();
  });

  it('goes through a Колона at the place across its width', () => {
    const p = flat(); p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 2, w: 0.4, d: 0.3, a: 0 });
    const o = newHole(p, { host: 'column', hostId: 'k1' }, 2.1, 2, 1);
    expect(o?.t).toBeCloseTo(0.75, 9);
    expect(o?.z).toBe(1);
  });
});

describe('Материал на стена', () => {
  it('changes, unless a стоманобетонна стена with Отвори would stop being one', () => {
    const p = flat(); const w2 = p.layout.walls[1]!;
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w2', t: 0.5, z: 1, dia: 0.05, status: 'existing', reason: '' });
    expect(setWallMaterial(p, w2, 'brick')).toMatch(/Отвори/);
    expect(w2.material).toBe('concrete');
    expect(setWallMaterial(p, p.layout.walls[0]!, 'drywall')).toBeNull();
    expect(p.layout.walls[0]!.material).toBe('drywall');
  });
});

describe('избор и изтриване', () => {
  it('finds an Отвор before its Греда, and a Колона by its area', () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 1, x2: 3, y2: 1, w: 0.25, off: 0, depth: 0.35 });
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 2, w: 0.4, d: 0.3, a: 0 });
    p.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    expect(hitStructure(p, 2, 1.02, 0.1)).toEqual({ kind: 'hole', id: 'o1' });
    expect(hitStructure(p, 1.2, 1.1, 0.05)).toEqual({ kind: 'beam', id: 'b1' });
    expect(hitStructure(p, 2.15, 2.1, 0.05)).toEqual({ kind: 'column', id: 'k1' });
    expect(hitStructure(p, 3.5, 2.5, 0.05)).toBeNull();
  });

  it('lists a Отвор, a Колона and a Греда one over another, for „Кое?“', () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 1, x2: 3, y2: 1, w: 0.25, off: 0, depth: 0.35 });
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 1, w: 0.4, d: 0.4, a: 0 });
    p.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    expect(hitStructureAll(p, 2, 1.02, 0.1)).toEqual([{ kind: 'hole', id: 'o1' }, { kind: 'column', id: 'k1' }, { kind: 'beam', id: 'b1' }]);
  });

  it('takes the Отвори of a deleted Греда, Колона or стена with it', () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 1, y1: 1, x2: 3, y2: 1, w: 0.25, off: 0, depth: 0.35 });
    p.holes.push(
      { id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' },
      { id: 'o2', name: 'О2', host: 'wall', hostId: 'w2', t: 0.5, z: 1, dia: 0.05, status: 'existing', reason: '' },
    );
    removeStructure(p, { kind: 'beam', id: 'b1' });
    expect([p.beams, p.holes.map((o) => o.id)]).toEqual([[], ['o2']]);
    dropHoles(p, 'w2');
    expect(p.holes).toEqual([]);
  });
});

describe('таванно трасе през Греда', () => {
  it('follows the side, the bottom and the side of every Греда it crosses', () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
    const d = beamDetours(p, { x: 1, y: 1 }, { x: 3, y: 1 });
    expect(d.map((x) => ({ id: x.beam.id, extra: x.extra, s: x.s }))).toEqual([{ id: 'b1', extra: 0.7, s: 0.5 }]);
    expect(beamDetours(p, { x: 1, y: 1 }, { x: 1.9, y: 1 })).toEqual([]);
  });

  it('goes round only a Греда that is over the run, not past its end', () => {
    const p = flat();
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 1.5, w: 0.25, off: 0, depth: 0.35 });
    expect(beamDetours(p, { x: 1, y: 2 }, { x: 3, y: 2 })).toEqual([]);
    expect(beamDetours(p, { x: 1, y: 1 }, { x: 3, y: 1 })).toHaveLength(1);
  });

  it('crosses a Греда beside its axis where it is', () => {
    const p = flat();
    // the axis is on x = 2; moved by 0.5 to the side of its normal it hangs over x = 1.5
    p.beams.push({ id: 'b1', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0.5, depth: 0.35 });
    const [d] = beamDetours(p, { x: 0, y: 1 }, { x: 4, y: 1 });
    expect(d && Math.round(d.s * 4 * 100) / 100).toBe(1.5);
  });
});

describe('контури в 3D', () => {
  const column = { x: 2, y: 0, a: 0, w: 0.4, d: 0.2, z0: 0, z1: 2.6 };
  const spans = (y: number, z: number, solids = [column]) => outsideSolids({ x: 0, y, z }, { x: 4, y, z }, solids)
    .map(([a, b]) => [Math.round(a.x * 100) / 100, Math.round(b.x * 100) / 100]);

  it('cuts the edge of a wall where a Колона stands in it, also along its surface', () => {
    expect(spans(0, 1)).toEqual([[0, 1.8], [2.2, 4]]);
    expect(spans(0.1, 2.6)).toEqual([[0, 1.8], [2.2, 4]]);
  });

  it('leaves an edge that passes beside, over or under it', () => {
    expect(spans(0.2, 1)).toEqual([[0, 4]]);
    expect(spans(0, 1, [{ ...column, z0: 2.25 }])).toEqual([[0, 4]]);
  });

  it('goes by the turn of the solid, and leaves nothing of an edge all inside', () => {
    expect(spans(0, 1, [{ ...column, a: Math.PI / 2 }])).toEqual([[0, 1.9], [2.1, 4]]);
    expect(spans(0, 1, [{ ...column, w: 5 }])).toEqual([]);
  });
});
