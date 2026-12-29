import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from './index.ts';
import { focusIds, showExists } from './focus.ts';
import { frameFromTemplate } from './frames.ts';

/**
 * Т → кутия Б → ключ S (g1) and lamps L1 → L2 (g1); from Б also кутия Б2 → lamp L3 (g2); all on the Верига V1.
 * On V2, Т → a контакт K. A lamp L4 has no Кабел.
 */
function flat(): Project {
  const P = emptyProject(), at = { wallId: null, x: 0, y: 0, z: null };
  const lamp = (id: string, group: string | null): Device => ({ ...at, id, name: id, type: 'light', kind: 'pendant', power: 15, ip: 'IP20', group });
  const s = { ...at, id: 'S', name: 'S', z: 1, type: 'frame', ...frameFromTemplate('switch1', null) } as Device;
  if (s.type === 'frame' && s.modules[0]!.kind === 'switch') s.modules[0]!.keys[0]!.group = 'g1';
  P.groups.push({ id: 'g1', name: 'Хол', color: '#e6194b' }, { id: 'g2', name: 'Кухня', color: '#3cb44b' });
  P.devices.push({ ...at, id: 'T', name: 'T', type: 'panel', z: 1.5 } as Device, { ...at, id: 'B', name: 'B', type: 'box' } as Device, { ...at, id: 'B2', name: 'B2', type: 'box' } as Device,
    s, lamp('L1', 'g1'), lamp('L2', 'g1'), lamp('L3', 'g2'), lamp('L4', null), { ...at, id: 'K', name: 'K', z: 0.3, type: 'frame', ...frameFromTemplate('socket1', null) } as Device);
  for (const [i, id] of ['V1', 'V2'].entries()) {
    P.breakers.push({ id: 'Q' + i, panelId: 'T', parentId: null, kind: 'mcb', name: 'Q' + i, In: 10, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
    P.circuits.push({ id, name: '', breakerId: 'Q' + i, kc: null });
  }
  const cable = (a: string, b: string, circuitId: string) => P.cables.push({ id: a + b, name: a + b, kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId, points: [a, b].map((deviceId) => ({ kind: 'device' as const, deviceId })) });
  cable('T', 'B', 'V1'); cable('B', 'S', 'V1'); cable('B', 'L1', 'V1'); cable('L1', 'L2', 'V1'); cable('B', 'B2', 'V1'); cable('B2', 'L3', 'V1'); cable('T', 'K', 'V2');
  return P;
}
const ids = (P: Project, show: Parameters<typeof focusIds>[1]) => [...focusIds(P, show)!].sort();

describe('„Покажи“', () => {
  it('leaves everything as it is on „Покажи всичко“, and for a Верига or a група that is gone', () => {
    expect(focusIds(flat(), 'all')).toBeNull();
    expect(focusIds(flat(), 'g:няма')).toBeNull();
    expect([showExists(flat(), 'c:V1'), showExists(flat(), 'c:g1')]).toEqual([true, false]);
  });
  it('on a Вид keeps the Кабели of its Вериги with all they join, and for the lighting the lamps with no Кабел too', () => {
    expect(ids(flat(), 'socket')).toEqual(['K', 'T', 'TK']);
    expect(ids(flat(), 'lighting')).toEqual(['B', 'B2', 'B2L3', 'BB2', 'BL1', 'BS', 'L1', 'L1L2', 'L2', 'L3', 'L4', 'S', 'T', 'TB']);
  });
  it('on a Верига keeps its Кабели and what they join', () => {
    expect(ids(flat(), 'c:V2')).toEqual(['K', 'T', 'TK']);
  });
  it('on a група keeps the way from the Табло to its ключ and lamps, not the branches to other lamps', () => {
    expect(ids(flat(), 'g:g1')).toEqual(['B', 'BL1', 'BS', 'L1', 'L1L2', 'L2', 'S', 'T', 'TB']);
    expect(ids(flat(), 'g:g2')).toEqual(['B', 'B2', 'B2L3', 'BB2', 'L3', 'T', 'TB']);
  });
  it('goes from кутия to кутия, not through a Рамка of another група that joins them', () => {
    const P = flat(), cable = (x: string, y: string) => P.cables.push({ ...P.cables[1]!, id: x + y, points: [x, y].map((deviceId) => ({ kind: 'device' as const, deviceId })) });
    // the ключ of g1 has a Кабел from both кутии, and Б2 one of its own from the Табло
    cable('B2', 'S'); cable('T', 'B2');
    expect(ids(P, 'g:g2')).toEqual(['B2', 'B2L3', 'L3', 'T', 'TB2']);
    expect(ids(P, 'g:g1')).toEqual(['B', 'BL1', 'BS', 'L1', 'L1L2', 'L2', 'S', 'T', 'TB']);
  });
  it('on a група with no Кабел keeps its lamps', () => {
    const P = flat(); P.cables = [];
    expect(ids(P, 'g:g1')).toEqual(['L1', 'L2', 'S']);
  });
});
