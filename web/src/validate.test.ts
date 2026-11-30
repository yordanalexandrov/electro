import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from '@electro/shared';
import { validate } from './validate.ts';

const dev = (id: string, type: Device['type'], name: string): Device => ({ id, type, name, wallId: null, x: 0, y: 0, z: null });
const link = (P: Project, id: string, a: string, b: string) =>
  P.cables.push({ id, name: id, type: '3x2.5', color: '', points: [{ kind: 'device', deviceId: a }, { kind: 'device', deviceId: b }] });
const msgs = (P: Project) => validate(P).map((w) => w.msg);

describe('Проверки', () => {
  it('pass for a panel feeding a box that feeds two sockets', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('k1', 'socket', 'К1'), dev('k2', 'socket', 'К2'));
    link(P, 'Каб1', 't', 'b'); link(P, 'Каб2', 'b', 'k1'); link(P, 'Каб3', 'b', 'k2');
    expect(validate(P)).toEqual([]);
  });

  it('report a Project without a panel', () => {
    expect(validate(emptyProject())).toEqual([{ msg: 'Няма електрическо табло.', sel: null }]);
  });

  it('report a cable with an open end and point at it', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'));
    P.cables.push({ id: 'c1', name: 'Каб1', type: '3x2.5', color: '', points: [{ kind: 'device', deviceId: 't' }, { kind: 'ceiling', x: 1, y: 1 }] });
    expect(validate(P)).toContainEqual({ msg: 'Каб1: има отворен край, не стига до елемент.', sel: { kind: 'cable', id: 'c1' } });
  });

  it('report a cable where neither end is a panel or a box', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('k', 'socket', 'К1'), dev('s', 'switch', 'Кл1'));
    link(P, 'c1', 'k', 's');
    expect(msgs(P)).toContain('c1: нито единият край не е табло или кутия.');
  });

  it('report unconnected devices, a box with a single cable and a panel without outgoing cables', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('l', 'light', 'Л1'), dev('k', 'socket', 'К1'));
    link(P, 'c1', 'b', 'l');
    expect(msgs(P)).toEqual([
      'Табло Т1 няма изходящи кабели.',
      'Кутия РК1 има само един кабел.',
      'Контакт К1 не е свързан с кабел.',
    ]);
  });
});
