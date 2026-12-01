import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from '@electro/shared';
import { frameFromTemplate } from './frames.ts';
import { circuitIB, circuitKind, deviceCircuits, newCableCircuit, rcdOf } from './circuits.ts';

/** A device of `type` at (x, 0); a Рамка holds one гнездо, or a ключ with `tpl` 'switch1'. */
function dev(id: string, type: Device['type'], x = 0, tpl: 'socket1' | 'socket2' | 'switch1' = 'socket1'): Device {
  const at = { id, name: id, wallId: null, x, y: 0.5, z: null };
  if (type === 'frame') return { ...at, type, ...frameFromTemplate(tpl, null) };
  if (type === 'light') return { ...at, type, power: 15 };
  return { ...at, type };
}
const link = (P: Project, id: string, a: string, b: string, circuitId: string | null) =>
  P.cables.push({ id, name: id, type: '3x2.5', color: '', circuitId, points: [{ kind: 'device', deviceId: a }, { kind: 'device', deviceId: b }] });

/**
 * Табло T: главен прекъсвач Q0 → ДТЗ F1 → автомат Q1 with the Верига V1; and автомат Q2 right
 * under Q0 with V2. V1: T → РК B → Рамка K (2 гнезда) and лампа L. V2: T → лампи L2, L3.
 */
function board(): Project {
  const P = emptyProject();
  P.devices.push(dev('T', 'panel'), dev('B', 'box'), dev('K', 'frame', 1, 'socket2'), dev('L', 'light', 2), dev('L2', 'light', 3), dev('L3', 'light', 4));
  P.breakers.push(
    { id: 'Q0', panelId: 'T', parentId: null, kind: 'main', name: 'Q0', In: 40, curve: 'C', idn: 30, rcdType: 'A', poles: '2P', width: 2 },
    { id: 'F1', panelId: 'T', parentId: 'Q0', kind: 'rcd', name: 'F1', In: 40, curve: 'B', idn: 30, rcdType: 'A', poles: '2P', width: 2 },
    { id: 'Q1', panelId: 'T', parentId: 'F1', kind: 'mcb', name: 'Q1', In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 },
    { id: 'Q2', panelId: 'T', parentId: 'Q0', kind: 'mcb', name: 'Q2', In: 10, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 },
  );
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Хол', kc: null }, { id: 'V2', breakerId: 'Q2', name: 'Осветление', kc: null });
  link(P, 'c1', 'T', 'B', 'V1'); link(P, 'c2', 'B', 'K', 'V1'); link(P, 'c3', 'B', 'L', 'V1');
  link(P, 'c4', 'T', 'L2', 'V2'); link(P, 'c5', 'L2', 'L3', 'V2');
  return P;
}
const circuit = (P: Project, id: string) => P.circuits.find((c) => c.id === id)!;
const device = (P: Project, id: string) => P.devices.find((d) => d.id === id)!;

describe('Вид на Верига', () => {
  it('is осветителна with only lamps', () => {
    expect(circuitKind(board(), circuit(board(), 'V2')).value).toBe('lighting');
  });

  it('is контактна with lamps and гнезда together, and says why', () => {
    const P = board(), k = circuitKind(P, circuit(P, 'V1'));
    expect(k.value).toBe('socket');
    expect(k.derivation.calc).toBe('лампи и гнезда заедно → контактна');
    expect(k.derivation.inputs.map((i) => i.name)).toEqual(['K', 'L']);
  });

  it('is контактна with only гнезда', () => {
    const P = board(); P.cables = P.cables.filter((c) => c.id !== 'c3');
    expect(circuitKind(P, circuit(P, 'V1')).value).toBe('socket');
  });

  it('is none without consumers: a ключ alone is not one', () => {
    const P = board(); P.devices.push(dev('S', 'frame', 5, 'switch1')); P.cables = P.cables.filter((c) => c.circuitId !== 'V2'); link(P, 'c6', 'T', 'S', 'V2');
    expect(circuitKind(P, circuit(P, 'V2')).value).toBeNull();
  });
});

describe('I_B', () => {
  it('is ΣP × Kс / 230 V with 15 W a lamp, 300 W a гнездо and Kс 0,6 for a контактна Верига', () => {
    const P = board(), ib = circuitIB(P, circuit(P, 'V1'));
    // (2 × 300 + 15) W × 0,6 / 230 V
    expect(ib.value).toBeCloseTo(1.604, 3);
    expect(ib.derivation.calc).toBe('I_B = 615 W × 0,6 / 230 V = 1,60 A');
    expect(ib.derivation.inputs.map((i) => `${i.name} ${i.value}`)).toEqual(['K 600 W', 'L 15 W', 'Kс 0,6', 'U 230 V']);
  });

  it('takes Kс 1,0 for an осветителна Верига', () => {
    const P = board();
    expect(circuitIB(P, circuit(P, 'V2')).value).toBeCloseTo(30 / 230, 6);
  });

  it('takes the Kс set on the Верига over the default of its Вид', () => {
    const P = board(); circuit(P, 'V1').kc = 1;
    const ib = circuitIB(P, circuit(P, 'V1'));
    expect(ib.value).toBeCloseTo(615 / 230, 6);
    expect(ib.derivation.inputs.find((i) => i.name === 'Kс')!.source.kind).toBe('field');
  });

  it('counts a lamp once though two Cables of the Верига reach it', () => {
    const P = board(); link(P, 'c6', 'L2', 'L3', 'V2');
    expect(circuitIB(P, circuit(P, 'V2')).value).toBeCloseTo(30 / 230, 6);
  });
});

describe('Веригата на устройството', () => {
  it('comes from the Вериги of its Cables', () => {
    const P = board(), v = deviceCircuits(P, device(P, 'K'));
    expect(v.value.map((c) => c.id)).toEqual(['V1']);
    expect(v.derivation.calc).toBe('c2 → Q1 Хол = Q1 Хол');
  });

  it('is every Верига of a кутия, and none for a device whose Cables have none', () => {
    const P = board(); link(P, 'c6', 'B', 'L2', 'V2'); P.devices.push(dev('X', 'light', 6)); link(P, 'c7', 'B', 'X', null);
    expect(deviceCircuits(P, device(P, 'B')).value.map((c) => c.id)).toEqual(['V1', 'V2']);
    expect(deviceCircuits(P, device(P, 'X')).value).toEqual([]);
  });
});

describe('ДТЗ над Веригата', () => {
  it('is the ДТЗ or RCBO above it in the tree, or none', () => {
    const P = board();
    expect(rcdOf(P, circuit(P, 'V1'))?.id).toBe('F1');
    expect(rcdOf(P, circuit(P, 'V2'))).toBeNull();
    P.breakers.find((b) => b.id === 'Q2')!.kind = 'rcbo';
    expect(rcdOf(P, circuit(P, 'V2'))?.id).toBe('Q2');
  });
});

describe('the Верига of a new Cable', () => {
  it('is the Верига of the device it starts from', () => {
    expect(newCableCircuit(board(), 'K')).toEqual({ circuitId: 'V1' });
  });

  it('is none from a device without one, or from a point that is not a device', () => {
    const P = board(); P.devices.push(dev('X', 'light', 6));
    expect(newCableCircuit(P, 'X')).toEqual({ circuitId: null });
    expect(newCableCircuit(P, null)).toEqual({ circuitId: null });
  });

  it('is asked for from a кутия with several Вериги and from a Табло with several', () => {
    const P = board(); link(P, 'c6', 'B', 'L2', 'V2');
    expect(newCableCircuit(P, 'B')).toEqual({ ask: ['V1', 'V2'] });
    expect(newCableCircuit(P, 'T')).toEqual({ ask: ['V1', 'V2'] });
  });

  it('is the one Верига of a Табло that has one', () => {
    const P = board(); P.circuits = P.circuits.filter((c) => c.id !== 'V2'); P.cables.forEach((c) => { if (c.circuitId === 'V2') c.circuitId = null; });
    expect(newCableCircuit(P, 'T')).toEqual({ circuitId: 'V1' });
  });
});
