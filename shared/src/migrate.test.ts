import { describe, expect, it } from 'vitest';
import { readProject } from './migrate.ts';

describe('readProject', () => {
  it('fills the fields a stored Project lacks with the empty defaults', () => {
    const p = readProject({ name: 'Стар', walls: [{ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 }] });
    expect(p).toEqual({
      v: 3, name: 'Стар', H: 2.6,
      walls: [{ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 1, y2: 0, th: 0.12 }],
      doors: [], rooms: [], furniture: [], devices: [], cables: [], seq: {},
    });
  });

  it('keeps the values the stored Project has', () => {
    const p = readProject({ v: 3, name: 'Рила', H: 2.7, walls: [], seq: { wall: 41 } });
    expect(p?.H).toBe(2.7);
    expect(p?.seq).toEqual({ wall: 41 });
  });

  it('rejects anything without a walls array', () => {
    expect(readProject(null)).toBeNull();
    expect(readProject('x')).toBeNull();
    expect(readProject({ name: 'x' })).toBeNull();
    expect(readProject({ walls: {} })).toBeNull();
  });
});
