import { describe, expect, it } from 'vitest';
import { chain } from './chain.ts';

const at = (id: string, x: number, y = 0) => ({ id, x, y, z: 0 });
const ids = (keys: ReturnType<typeof at>[], lamps: ReturnType<typeof at>[]) => chain(keys, lamps).map((p) => p.id).join(' ');

describe('the line of „Нощна схема“ through a група', () => {
  it('goes from one Клавиш through the лампи to the other, whatever their order in the Project', () => {
    expect(ids([at('Кл1', 0), at('Кл2', 4)], [at('Л3', 3), at('Л1', 1), at('Л2', 2)])).toBe('Кл1 Л1 Л2 Л3 Кл2');
  });
  it('ends at the last лампа with one Клавиш', () => {
    expect(ids([at('Кл1', 0)], [at('Л2', 2), at('Л1', 1)])).toBe('Кл1 Л1 Л2');
  });
  it('has the two farthest Клавиши at its ends and the others on the way', () => {
    expect(ids([at('Кл1', 0), at('Кл2', 2), at('Кл3', 5)], [at('Л1', 1), at('Л2', 4)])).toBe('Кл1 Л1 Кл2 Л2 Кл3');
  });
  it('does not go back over its way, where the nearest one each time would', () => {
    // from 0 the nearest are 1, -1.5, 3: with the end free it is shorter to begin with -1.5
    expect(ids([at('Кл1', 0)], [at('Л1', 1), at('Л2', -1.5), at('Л3', 5)])).toBe('Кл1 Л2 Л1 Л3');
  });
  it('is empty without a Клавиш or without a лампа', () => {
    expect([chain([], [at('Л1', 1)]), chain([at('Кл1', 0), at('Кл2', 1)], [])]).toEqual([[], []]);
  });
});
