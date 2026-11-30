import { describe, expect, it } from 'vitest';
import { rilaProject } from './rila.ts';

describe('Рила', () => {
  it('passes the schema with its 41 walls and 7 Стаи', () => {
    const P = rilaProject();
    expect(P.layout.walls).toHaveLength(41);
    expect(P.layout.rooms).toHaveLength(7);
  });
});
