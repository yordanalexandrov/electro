import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from './index.ts';
import { frameFromTemplate } from './frames.ts';
import {
  APPLIANCE_TEMPLATES, applianceEndpoint, connectAppliance, endpointAppliance, endpointLabel, makeAppliance, outletDefaults,
  removeAppliance, unconnectedAppliances,
} from './appliances.ts';

/** A Стая 4 × 3 m with an Извод И1 (Бойлер У1), a Рамка К1 with two гнезда (Пералня У2 on the first) and a Уред У3 connected to nothing. */
function flat(): Project {
  const P = emptyProject();
  P.layout.rooms.push({ id: 'r1', name: 'Баня', kind: 'bathroom', bonding: true, pts: [[0, 0], [4, 0], [4, 3], [0, 3]] });
  const outlet: Device = { id: 'i1', name: 'И1', type: 'outlet', wallId: null, x: 1, y: 1, z: null, ip: 'IP44', appliance: 'u1', group: null };
  const frame: Device = { id: 'k1', name: 'К1', type: 'frame', wallId: null, x: 2, y: 1, z: 1.1, ...frameFromTemplate('socket2', null) };
  if (frame.type === 'frame' && frame.modules[0]!.kind === 'socket') frame.modules[0]!.appliance = 'u2';
  P.devices.push(outlet, frame);
  P.appliances.push(
    { id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 },
    { id: 'u2', name: 'Пералня', template: 'washer', power: 2200 },
    { id: 'u3', name: 'Фурна', template: 'oven', power: 3500 },
  );
  return P;
}

describe('Шаблони на Уреди', () => {
  it('are the table of §7 т. 5 with their defaults', () => {
    expect(APPLIANCE_TEMPLATES.map((t) => [t.label, t.power, t.connection, t.z, t.ip])).toEqual([
      ['Котлон', 7000, 'direct', 0.2, 'IP20'],
      ['Фурна', 3500, 'direct', 0.2, 'IP20'],
      ['Бойлер', 3000, 'direct', 1.8, 'IP44'],
      ['Климатик', 1500, 'direct', 2.2, 'IP20'],
      ['Пералня', 2200, 'socket', 1.1, 'IP44'],
      ['Съдомиялна', 2000, 'socket', 0.3, 'IP20'],
      ['Подово отопление', 0, 'direct', 1.1, 'IP20'],
      ['ЛЕД осветление', 50, 'direct', 2, 'IP20'],
      ['Вентилатор', 20, 'direct', 2.2, 'IP44'],
    ]);
  });

  it('make a Уред with the name and the power of the template', () => {
    expect(makeAppliance('boiler', 'u9')).toEqual({ id: 'u9', name: 'Бойлер', template: 'boiler', power: 3000 });
  });

  it('make подово отопление with its power unresolved, without possibilities, and say what to do (§11)', () => {
    expect(makeAppliance('floorHeating', 'u9')).toMatchObject({ power: 0, unresolved: { power: { options: [], note: 'въведи мощността; зоните идват с #114' } } });
    expect(APPLIANCE_TEMPLATES.find((t) => t.id === 'floorHeating')!.note).toBe('въведи мощността; зоните идват с #114');
  });

  it('give a Извод за кабел the height and IP of the template of its Уред, at least IP44 in a баня', () => {
    const P = flat(), out = { wallId: null, x: 9, y: 9 }, bath = { wallId: null, x: 1, y: 1 };
    expect(outletDefaults(P, out, 'boiler')).toEqual({ z: 1.8, ip: 'IP44' });
    expect(outletDefaults(P, out, 'ac')).toEqual({ z: 2.2, ip: 'IP20' });
    expect(outletDefaults(P, out, null)).toEqual({ z: 1.1, ip: 'IP20' });
    expect(outletDefaults(P, bath, 'ac')).toEqual({ z: 2.2, ip: 'IP44' });
    expect(outletDefaults(P, bath, null)).toEqual({ z: 1.1, ip: 'IP44' });
    expect(outletDefaults(P, bath, 'led')).toEqual({ z: 2, ip: 'IP44' });
  });
});

describe('Уред и Крайна точка', () => {
  it('finds the Крайна точка of a Уред: a Извод, a гнездо of a Рамка, or none', () => {
    const P = flat();
    expect(applianceEndpoint(P, 'u1')).toEqual({ deviceId: 'i1' });
    expect(applianceEndpoint(P, 'u2')).toEqual({ deviceId: 'k1', module: 0 });
    expect(applianceEndpoint(P, 'u3')).toBeNull();
  });

  it('shows the Уред of a Извод and of a гнездо', () => {
    const P = flat();
    expect(endpointAppliance(P, { deviceId: 'i1' })?.name).toBe('Бойлер');
    expect(endpointAppliance(P, { deviceId: 'k1', module: 0 })?.name).toBe('Пералня');
    expect(endpointAppliance(P, { deviceId: 'k1', module: 1 })).toBeUndefined();
  });

  it('names a Крайна точка: the Извод, or the гнездо in its Рамка', () => {
    const P = flat();
    expect(endpointLabel(P, { deviceId: 'i1' })).toBe('Извод за кабел И1');
    expect(endpointLabel(P, { deviceId: 'k1', module: 1 })).toBe('гнездо 2 на Рамка К1');
  });

  it('leaves the Уред unconnected when its Крайна точка is deleted', () => {
    const P = flat();
    P.devices = P.devices.filter((d) => d.id !== 'i1');
    expect(applianceEndpoint(P, 'u1')).toBeNull();
    expect(P.appliances.map((a) => a.id)).toContain('u1');
  });

  it('leaves the Уред unconnected when its гнездо is taken out of the Рамка', () => {
    const P = flat(), k = P.devices[1]!;
    if (k.type === 'frame') k.modules.splice(0, 1);
    expect(applianceEndpoint(P, 'u2')).toBeNull();
  });

  it('connects a Уред to a Крайна точка, taking it from where it was, and the Уред there before is left unconnected', () => {
    const P = flat();
    connectAppliance(P, { deviceId: 'k1', module: 1 }, 'u2');
    expect(applianceEndpoint(P, 'u2')).toEqual({ deviceId: 'k1', module: 1 });
    expect(endpointAppliance(P, { deviceId: 'k1', module: 0 })).toBeUndefined();
    connectAppliance(P, { deviceId: 'i1' }, 'u3');
    expect(applianceEndpoint(P, 'u3')).toEqual({ deviceId: 'i1' });
    expect(applianceEndpoint(P, 'u1')).toBeNull();
  });

  it('gives a Извод on a wall the height and IP of the template of a Уред connected to it, new or unconnected, unless they were set by hand', () => {
    const P = flat();
    P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 5, x2: 4, y2: 5, th: 0.12, material: 'brick' });
    P.devices.push({ id: 'i2', name: 'И2', type: 'outlet', wallId: 'w1', t: 0.5, side: 1, z: 1.1, ip: 'IP20', group: null });
    P.appliances.push({ id: 'u4', name: 'Климатик', template: 'ac', power: 1500 });
    connectAppliance(P, { deviceId: 'i2' }, 'u3');
    expect(P.devices[2]).toMatchObject({ z: 0.2, ip: 'IP20' });
    connectAppliance(P, { deviceId: 'i1' }, null); connectAppliance(P, { deviceId: 'i2' }, 'u1');
    expect(P.devices[2]).toMatchObject({ z: 1.8, ip: 'IP44' });
    const i2 = P.devices[2]!; i2.z = 1.5;
    connectAppliance(P, { deviceId: 'i2' }, 'u4');
    expect(P.devices[2]).toMatchObject({ z: 1.5, ip: 'IP20' });
  });

  it('disconnects a Уред and keeps it', () => {
    const P = flat();
    connectAppliance(P, { deviceId: 'i1' }, null);
    expect(applianceEndpoint(P, 'u1')).toBeNull();
    expect(P.appliances).toHaveLength(3);
  });

  it('lists the unconnected Уреди of a connection: директно or on its own контакт', () => {
    const P = flat();
    connectAppliance(P, { deviceId: 'k1', module: 0 }, null);
    expect(unconnectedAppliances(P, 'direct').map((a) => a.id)).toEqual(['u3']);
    expect(unconnectedAppliances(P, 'socket').map((a) => a.id)).toEqual(['u2']);
  });

  it('deletes a Уред and its connection', () => {
    const P = flat();
    removeAppliance(P, 'u1'); removeAppliance(P, 'u2');
    expect(P.appliances.map((a) => a.id)).toEqual(['u3']);
    expect(endpointAppliance(P, { deviceId: 'i1' })).toBeUndefined();
    expect(endpointAppliance(P, { deviceId: 'k1', module: 0 })).toBeUndefined();
  });
});
