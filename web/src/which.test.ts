import { describe, expect, it } from 'vitest';
import { emptyProject } from '@electro/shared';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { whichItem } from './which.ts';

describe('a row of „Кое?“', () => {
  const S = emptyProject();
  S.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  S.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  S.devices.push({ id: 'd2', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 2, z: null, power: 15, ip: 'IP20', group: null });
  S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [] });
  S.layout.rooms.push({ id: 'r1', name: '', pts: [], kind: null } as unknown as (typeof S.layout.rooms)[number]);
  S.beams.push({ id: 'b1', name: 'Г1', x1: 0, y1: 1, x2: 4, y2: 1, w: 0.25, depth: 0.35 } as unknown as (typeof S.beams)[number]);

  it('names the object as the panel does, with the icon of its tool', () => {
    expect(whichItem(S, { kind: 'device', id: 'd2' })).toMatchObject({ name: 'Пендел Л1' });
    expect(whichItem(S, { kind: 'device', id: 'd1' }).name).toMatch(/^Рамка .* К1$/);
    expect(whichItem(S, { kind: 'cable', id: 'c1' })).toMatchObject({ name: 'Кабел Каб1' });
    expect(whichItem(S, { kind: 'wall', id: 'w1' })).toMatchObject({ name: 'Стена С1' });
    expect(whichItem(S, { kind: 'room', id: 'r1' })).toMatchObject({ name: 'Стая 1' });
    expect(whichItem(S, { kind: 'beam', id: 'b1' })).toMatchObject({ name: 'Греда Г1' });
    expect(whichItem(S, { kind: 'cable', id: 'c1' }).icon).toMatch(/^M/);
  });
});
