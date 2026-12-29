import { describe, expect, it } from 'vitest';
import type { CheckRow } from '@electro/shared/validate.ts';
import { nearestBadge, rowsOfObject } from './marks.ts';

describe('the badge under a click', () => {
  const badges = [{ id: 'd1', x: 100, y: 100 }, { id: 'c1', x: 110, y: 100 }];
  it('is the nearest one', () => {
    expect(nearestBadge(badges, 103, 100, 'mouse')).toBe('d1');
    expect(nearestBadge(badges, 107, 100, 'mouse')).toBe('c1');
  });
  it('is none away from them, and a finger reaches further than a mouse', () => {
    expect(nearestBadge(badges, 100, 115, 'mouse')).toBeNull();
    expect(nearestBadge(badges, 100, 115, 'touch')).toBe('d1');
  });
  it('is the one drawn on top when two are in one place', () => {
    expect(nearestBadge([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 0, y: 0 }], 0, 0, 'mouse')).toBe('b');
  });
});

describe('the rows of an object', () => {
  const row = (check: string, id?: string) => ({ check: { id: check }, sel: id ? { kind: 'device', id } : null }) as unknown as CheckRow;
  const ids = (rows: CheckRow[]) => rows.map((r) => r.check.id);
  it('are its Грешки, then its Предупреждения, without those of others', () => {
    expect(ids(rowsOfObject({ errors: [row('Р3', 'd1'), row('Р3', 'd2'), row('Л1')], warnings: [row('Л18', 'd1')], accepted: [row('Р5', 'd1')] }, 'd1'))).toEqual(['Р3', 'Л18']);
  });
  it('are its Приети отклонения when nothing else is left', () => {
    expect(ids(rowsOfObject({ errors: [], warnings: [], accepted: [row('Р5', 'd1')] }, 'd1'))).toEqual(['Р5']);
  });
});
