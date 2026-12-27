import { describe, expect, it } from 'vitest';
import { emptyProject, type Breaker, type Project } from '@electro/shared';
import { plus } from '@electro/shared/boards.ts';
import { renderFront } from './frontSvg.ts';

/**
 * The Табло T with a главен прекъсвач Q1 and, under it, a ДТЗ for each count in `groups` with that many автомати.
 * Its Корпус is chosen, 3×12, unless `auto`.
 */
function board(groups: number[], auto = false): { P: Project; main: Breaker; rcds: Breaker[] } {
  const P = emptyProject();
  P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null, ...(auto ? {} : { enclosure: { count: 1, rows: 3, modules: 12 } }) });
  const main = plus(P, { kind: 'panel', id: 'T' }) as Breaker;
  const rcds = groups.map((n) => {
    const rcd = plus(P, { kind: 'breaker', id: main.id }) as Breaker;
    for (let i = 0; i < n; i++) plus(P, { kind: 'breaker', id: rcd.id });
    return rcd;
  });
  return { P, main, rcds };
}
const named = (P: Project, name: string) => P.breakers.find((b) => b.name === name)!;

describe('the Изглед отпред drawn', () => {
  const colors = { paper: '#fff', gm: '#eee', gM: '#ddd', fg: '#000', muted: '#888', wall: '#333', wall3: '#333', acc: '#00f', dev: '#fafafa', floor: '#fff', bad: '#f00', warn: '#fa0', font: 'sans', mono: 'mono' };
  const draw = (P: Project, sel: { kind: 'breaker' | 'circuit' | 'device'; id: string } | null) => renderFront({ S: P, view: { s: 30, ox: 0, oy: 0 }, W: 800, H: 600, colors, sel });
  const lit = (svg: string) => [...svg.matchAll(/class="ap sel" data-breaker="([^"]+)"/g)].map((m) => m[1]);

  it('lights the Апарат selected in the tree, and the автомат of a selected Верига', () => {
    const { P } = board([2]);
    const q2 = named(P, 'Q2');
    const v = plus(P, { kind: 'breaker', id: q2.id })!;
    expect(lit(draw(P, { kind: 'breaker', id: named(P, 'F1').id }))).toEqual([named(P, 'F1').id]);
    expect(lit(draw(P, { kind: 'circuit', id: v.id }))).toEqual([q2.id]);
    expect(draw(P, { kind: 'device', id: 'T' })).toContain('class="enclosure sel"');
  });

  it('draws the rows outside the Корпус in a red frame „извън Корпуса“', () => {
    const { P } = board([10, 10, 10, 10]);
    const svg = draw(P, null);
    expect(svg).toContain('class="outside"');
    expect(svg).toContain('извън Корпуса');
  });
});
