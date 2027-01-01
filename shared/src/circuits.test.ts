import { describe, expect, it } from 'vitest';
import { amps, emptyProject, num, type Circuit, type Device, type Project } from './index.ts';
import { frameFromTemplate } from './frames.ts';
import { plus, remove } from './boards.ts';
import { circuitColour, circuitIB, circuitKind, circuitName, deviceCircuits, feedCycle, isConsumer, isFedFrom, newCableCircuit, panelIB, rcdOf, rcdsAbove, rcdsAboveBreaker } from './circuits.ts';

/** A device of `type` at (x, 0); a Рамка holds one гнездо, or a ключ with `tpl` 'switch1'. */
function dev(id: string, type: Device['type'], x = 0, tpl: 'socket1' | 'socket2' | 'switch1' = 'socket1'): Device {
  const at = { id, name: id, wallId: null, x, y: 0.5, z: null };
  if (type === 'frame') return { ...at, type, ...frameFromTemplate(tpl, null) };
  if (type === 'light') return { ...at, type, kind: 'pendant', power: 15, ip: 'IP20', group: null };
  if (type === 'outlet') return { ...at, type, ip: 'IP20', group: null };
  return { ...at, type };
}
const link = (P: Project, id: string, a: string, b: string, circuitId: string | null) =>
  P.cables.push({ id, name: id, kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId, points: [{ kind: 'device', deviceId: a }, { kind: 'device', deviceId: b }] });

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

  it('is the same, and so is I_B, with a LAN розетка in its Рамки: it is not a consumer', () => {
    const P = board(), K = device(P, 'K');
    const all = () => ['V1', 'V2'].map((id) => [circuitKind(P, circuit(P, id)).value, circuitIB(P, circuit(P, id)).value]);
    const before = all();
    if (K.type === 'frame') { K.slots = 3; K.modules.unshift({ kind: 'lan', size: 1 }); }
    const lan = { ...dev('N', 'frame'), slots: 1, modules: [{ kind: 'lan', size: 1 }] } as Device;
    P.devices.push(lan); link(P, 'c6', 'L3', 'N', 'V2');
    expect(all()).toEqual(before);
    expect([isConsumer(lan), isConsumer(K)]).toEqual([false, true]);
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

/**
 * The Табло of `board()` with a подтабло T2 fed by V3 (автомат Q3 right under Q0, Kс 0,8 set on it).
 * T2: автомат Q5 with V5 to a Рамка K2 with 2 гнезда, and автомат Q6 with V6 to a лампа L4.
 */
function subBoard(): Project {
  const P = board();
  P.devices.push({ ...dev('T2', 'panel', 6), feed: 'V3' } as Device, dev('K2', 'frame', 7, 'socket2'), dev('L4', 'light', 8));
  const mcb = (id: string, panelId: string, parentId: string | null, In = 16) => ({ id, panelId, parentId, kind: 'mcb' as const, name: id, In, curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 });
  P.breakers.push(mcb('Q3', 'T', 'Q0', 25), mcb('Q5', 'T2', null), mcb('Q6', 'T2', null, 10));
  P.circuits.push({ id: 'V3', breakerId: 'Q3', name: '', kc: 0.8 }, { id: 'V5', breakerId: 'Q5', name: '', kc: null }, { id: 'V6', breakerId: 'Q6', name: '', kc: null });
  link(P, 'c8', 'T', 'T2', 'V3'); link(P, 'c9', 'T2', 'K2', 'V5'); link(P, 'c10', 'T2', 'L4', 'V6');
  return P;
}

describe('Подтабло', () => {
  // V5: 2 × 300 W × 0,6 / 230 V = 1,5652 A; V6: 15 W × 1,0 / 230 V = 0,0652 A
  const SUB = 360 / 230 + 15 / 230;

  it('has the I_B of its Вериги together, with each of them in the Обяснение', () => {
    const P = subBoard(), ib = panelIB(P, 'T2');
    expect(ib.value).toBeCloseTo(SUB, 6);
    expect(ib.derivation.calc).toBe('I_B = 1,57 A + 0,07 A = 1,63 A');
    expect(ib.derivation.inputs.map((i) => i.name)).toEqual(['Q5', 'Q6']);
  });

  it('gives its захранваща Верига the whole I_B of the подтабло: its Вериги have their Kс already', () => {
    const P = subBoard(), ib = circuitIB(P, circuit(P, 'V3'));
    expect(ib.value).toBeCloseTo(SUB, 6);
    expect(ib.derivation.formula).toBe('I_B = ΣP × Kс / 230 V + ΣI_B на подтаблата');
    expect(ib.derivation.calc).toBe('I_B = 0 W × 0,8 / 230 V + 1,63 A = 1,63 A');
    expect(ib.derivation.inputs.map((i) => `${i.name} ${i.value}`)).toEqual(['Kс 0,8', 'U 230 V', 'Табло T2 1,63 A']);
  });

  it('takes the Kс of the захранваща Верига for its own consumers only', () => {
    const P = subBoard(); P.devices.push(dev('K3', 'frame', 9, 'socket1')); link(P, 'c11', 'T', 'K3', 'V3');
    // one гнездо on V3: 300 W × 0,8 / 230 V, and the подтабло in full
    expect(circuitIB(P, circuit(P, 'V3')).value).toBeCloseTo(300 * 0.8 / 230 + SUB, 6);
  });

  it('does not go round a cycle in the feeding: the cycle is found, and the I_B stays finite', () => {
    const P = subBoard();
    (device(P, 'T') as Device & { feed?: string }).feed = 'V5';
    expect(feedCycle(P, 'T')).toEqual(['T', 'T2', 'T']);
    expect(feedCycle(P, 'T2')).toEqual(['T2', 'T', 'T2']);
    expect(Number.isFinite(circuitIB(P, circuit(P, 'V3')).value)).toBe(true);
    expect(Number.isFinite(panelIB(P, 'T').value)).toBe(true);
  });

  it('counts the own load of a Верига once though the cycle comes back to it', () => {
    const P = subBoard();
    (device(P, 'T') as Device & { feed?: string }).feed = 'V5';
    // V5 feeds T, whose V3 feeds T2 again: V5 carries its 2 гнезда and T, but not itself a second time
    const v5 = circuitIB(P, circuit(P, 'V5')).value, t = panelIB(P, 'T', new Set(['T2'])).value;
    expect(v5).toBeCloseTo(600 * 0.6 / 230 + t, 6);
  });

  it('is fed from every Табло up its захранващи Вериги, and from itself', () => {
    const P = subBoard();
    expect([isFedFrom(P, 'T2', 'T'), isFedFrom(P, 'T2', 'T2'), isFedFrom(P, 'T', 'T2')]).toEqual([true, true, false]);
    (device(P, 'T') as Device & { feed?: string }).feed = 'V5';
    expect(isFedFrom(P, 'T', 'T2')).toBe(true);
  });

  it('has no cycle while it is fed from a Входно Табло', () => {
    expect(feedCycle(subBoard(), 'T2')).toBeNull();
  });

  it('never finds a ДТЗ below as above, though a cycle in the feeding comes back to its Табло', () => {
    const P = subBoard();
    // T2: ДТЗ F5 at the top, the RCBO Q5 under it; T is fed from Q5, and T feeds T2 back (Л4)
    P.breakers.push({ id: 'F5', panelId: 'T2', parentId: null, kind: 'rcd', name: 'F5', In: 40, curve: 'B', idn: 30, rcdType: 'A', poles: '2P', width: 2 });
    Object.assign(P.breakers.find((b) => b.id === 'Q5')!, { parentId: 'F5', kind: 'rcbo' });
    (device(P, 'T') as Device & { feed?: string }).feed = 'V5';
    const f5 = P.breakers.find((b) => b.id === 'F5')!;
    expect(rcdsAboveBreaker(P, f5).map((b) => b.id)).toEqual([]);
  });

  it('is protected by the ДТЗ above its захранваща Верига in the other Табло', () => {
    const P = subBoard();
    expect(rcdOf(P, circuit(P, 'V5'))).toBeNull();
    circuit(P, 'V3').breakerId = 'Q1'; P.circuits = P.circuits.filter((c) => c.id !== 'V1');
    P.breakers.find((b) => b.id === 'Q5')!.kind = 'rcbo';
    expect(rcdsAbove(P, circuit(P, 'V5')).map((b) => b.id)).toEqual(['Q5', 'F1']);
    expect(rcdOf(P, circuit(P, 'V6'))?.id).toBe('F1');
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

describe('the colour of a Верига', () => {
  it('is kept on it and does not change when another Верига is deleted', () => {
    const P = board(); P.circuits = []; P.breakers = P.breakers.slice(0, 2);
    const made = [1, 2, 3].map(() => {
      const mcb = plus(P, { kind: 'breaker', id: 'F1' })!;
      return plus(P, { kind: 'breaker', id: mcb.id }) as Circuit;
    });
    const before = made.map((c) => circuitColour(P, c));
    expect(new Set(before).size).toBe(3);
    remove(P, { kind: 'circuit', id: made[0]!.id });
    expect(made.slice(1).map((c) => circuitColour(P, c))).toEqual(before.slice(1));
  });

  it('comes from its id when none is kept, so it does not depend on the other Вериги', () => {
    const P = board(), v2 = circuit(P, 'V2');
    const colour = circuitColour(P, v2);
    P.circuits = P.circuits.filter((c) => c.id !== 'V1');
    expect(circuitColour(P, v2)).toBe(colour);
    expect(colour).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('the name of a Верига', () => {
  /** Хол over x 0–2.5 and Кухня over x 2.5–5: K and L are in the Хол, L2 and L3 in the Кухня. */
  function withRooms(): Project {
    const P = board();
    P.layout.rooms.push(
      { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0], [2.5, 0], [2.5, 1], [0, 1]] },
      { id: 'r2', name: 'Кухня', kind: 'kitchen', bonding: false, pts: [[2.5, 0], [5, 0], [5, 1], [2.5, 1]] },
    );
    P.circuits.forEach((c) => { c.name = ''; });
    return P;
  }

  it('is the one given to it', () => {
    const P = board(), n = circuitName(P, circuit(P, 'V1'));
    expect(n.value).toBe('Хол');
    expect(n.derivation.inputs[0]!.source.kind).toBe('field');
  });

  it('is by default from its Вид and the Стая of its consumers', () => {
    const P = withRooms();
    expect(circuitName(P, circuit(P, 'V1')).value).toBe('Контакти Хол');
    expect(circuitName(P, circuit(P, 'V2')).value).toBe('Осветление Кухня');
  });

  it('names the Стаи with the most consumers first, and says why', () => {
    const P = withRooms(); link(P, 'c6', 'B', 'L2', 'V1');
    const n = circuitName(P, circuit(P, 'V1'));
    expect(n.value).toBe('Контакти Хол, Кухня');
    expect(n.derivation.calc).toBe('контактна → Контакти; Хол (2), Кухня (1) = Контакти Хол, Кухня');
  });

  it('is only the Вид without consumers in a Стая', () => {
    const P = board(); circuit(P, 'V2').name = '';
    expect(circuitName(P, circuit(P, 'V2')).value).toBe('Осветление');
  });
});

describe('Настройки на Проекта for I_B', () => {
  it('take the power of a гнездо and Kс of a Вид from the settings', () => {
    const P = board(); P.settings.socketPower = 200; P.settings.kc.socket = 0.5;
    const ib = circuitIB(P, circuit(P, 'V1'));
    expect(ib.value).toBeCloseTo((400 + 15) * 0.5 / 230, 6);
    expect(ib.derivation.inputs.map((i) => `${i.name} ${i.value} ${i.source.kind}`)).toEqual(['K 400 W setting', 'L 15 W field', 'Kс 0,5 setting', 'U 230 V standard']);
  });

  it('leave a Kс set on the Верига over the setting', () => {
    const P = board(); P.settings.kc.socket = 0.5; circuit(P, 'V1').kc = 0.9;
    expect(circuitIB(P, circuit(P, 'V1')).value).toBeCloseTo(615 * 0.9 / 230, 6);
  });
});

describe('Уреди in a Верига', () => {
  /** V2 of the board without its lamps: T → Извод И (Бойлер 3 kW), and V1 with Пералня 2,2 kW on the first гнездо of K. */
  function withAppliances(): Project {
    const P = board();
    P.cables = P.cables.filter((c) => c.circuitId !== 'V2');
    P.devices.push({ id: 'I', name: 'I', type: 'outlet', wallId: null, x: 3, y: 0.5, z: null, ip: 'IP44', appliance: 'u1', group: null });
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 }, { id: 'u2', name: 'Пералня', template: 'washer', power: 2200 });
    const k = device(P, 'K'); if (k.type === 'frame' && k.modules[0]!.kind === 'socket') k.modules[0]!.appliance = 'u2';
    link(P, 'c4', 'T', 'I', 'V2');
    return P;
  }

  it('puts the power of the Уред of a Извод into I_B, and the Верига is специална', () => {
    const P = withAppliances(), ib = circuitIB(P, circuit(P, 'V2'));
    expect(circuitKind(P, circuit(P, 'V2')).value).toBe('special');
    expect(ib.value).toBeCloseTo(3000 / 230, 6);
    expect(ib.derivation.inputs[0]).toEqual({ name: 'I', value: num(3000, 0) + ' W', source: { kind: 'field', label: 'Мощност на Уред Бойлер' } });
  });

  it('says in the Вид of the Верига the power of the Уред and the threshold of a small one', () => {
    const P = withAppliances(), k = circuitKind(P, circuit(P, 'V2'));
    expect(k.derivation.inputs).toEqual([
      { name: 'I', value: 'Извод за кабел, Бойлер ' + num(3000, 0) + ' W', source: { kind: 'field', label: 'Мощност на Уред Бойлер' } },
      { name: 'Малък Уред', value: 'до 500 W', source: { kind: 'standard', label: 'Л6: Уред над 500 W в Осветителна група е Предупреждение' } },
    ]);
  });

  it('is специална with a big Уред alone on its гнездо, with Kс 1,0: a пералня of 2,2 kW gives 9,6 A, and says why', () => {
    const P = withAppliances();
    P.cables = P.cables.filter((c) => c.id !== 'c3');
    const k = device(P, 'K'); if (k.type === 'frame') { k.modules.pop(); k.slots = 1; }
    const kind = circuitKind(P, circuit(P, 'V1'));
    expect(kind.value).toBe('special');
    expect(kind.derivation.calc).toBe('Уред над 500 W на Извод или гнездо → специална');
    expect(kind.derivation.inputs[0]).toEqual({ name: 'K', value: 'гнездо, Пералня ' + num(2200, 0) + ' W', source: { kind: 'field', label: 'Мощност на Уред Пералня' } });
    expect(circuitIB(P, circuit(P, 'V1')).value).toBeCloseTo(2200 / 230, 6);
    expect(amps(circuitIB(P, circuit(P, 'V1')).value)).toBe(amps(9.565));
  });

  it('stays контактна when the гнездо of a big Уред shares its Рамка with an empty one', () => {
    const P = withAppliances(); P.cables = P.cables.filter((c) => c.id !== 'c3');
    expect(circuitKind(P, circuit(P, 'V1')).value).toBe('socket');
  });

  it('puts the power of the Уред of a гнездо in place of the Мощност на гнездо', () => {
    const P = withAppliances(), ib = circuitIB(P, circuit(P, 'V1'));
    // (2200 + 300 + 15) W × 0,6 / 230 V
    expect(ib.value).toBeCloseTo(2515 * 0.6 / 230, 6);
    expect(ib.derivation.inputs.slice(0, 2)).toEqual([
      { name: 'K · Пералня', value: num(2200, 0) + ' W', source: { kind: 'field', label: 'Мощност на Уред Пералня' } },
      { name: 'K', value: '300 W', source: { kind: 'setting', label: '1 × Мощност на гнездо (300 W)' } },
    ]);
  });

  it('counts a Извод without a Уред with 0 W, and says so', () => {
    const P = withAppliances(); const i = device(P, 'I'); if (i.type === 'outlet') delete i.appliance;
    const ib = circuitIB(P, circuit(P, 'V2'));
    expect(ib.value).toBe(0);
    expect(ib.derivation.inputs[0]).toEqual({ name: 'I', value: '0 W', source: { kind: 'calc', label: 'Изводът няма Уред, затова 0 W' } });
    expect(circuitKind(P, circuit(P, 'V2')).value).toBe('special');
  });

  it('is осветителна with lamps and a small Уред on a Извод, специална with a big one, and контактна with гнезда', () => {
    const P = withAppliances(); link(P, 'c5', 'I', 'L2', 'V2');
    expect(circuitKind(P, circuit(P, 'V2')).value).toBe('special');
    P.appliances[0]!.power = 60;
    expect(circuitKind(P, circuit(P, 'V2')).value).toBe('lighting');
    link(P, 'c6', 'I', 'K', 'V2');
    expect(circuitKind(P, circuit(P, 'V2')).value).toBe('socket');
  });

  it('is осветителна with only ЛЕД осветление or with a small Уред beside it, специална with a вентилатор alone or a big ЛЕД', () => {
    const P = withAppliances(), kind = () => circuitKind(P, circuit(P, 'V2'));
    P.appliances[0] = { id: 'u1', name: 'ЛЕД', template: 'led', power: 50 };
    expect(kind().value).toBe('lighting');
    expect(kind().derivation.calc).toBe('само ЛЕД осветление на Изводи → осветителна');
    expect(circuitIB(P, circuit(P, 'V2')).value).toBeCloseTo(50 / 230, 3);
    P.devices.push({ id: 'I2', name: 'I2', type: 'outlet', wallId: null, x: 3, y: 1, z: null, ip: 'IP44', appliance: 'u3', group: null });
    P.appliances.push({ id: 'u3', name: 'Вентилатор', template: 'fan', power: 20 });
    link(P, 'c5', 'I', 'I2', 'V2');
    expect(kind().value).toBe('lighting');
    P.appliances[0].power = 600;
    expect(kind().value).toBe('special');
    P.appliances[0] = { id: 'u1', name: 'Вентилатор 2', template: 'fan', power: 20 };
    expect(kind().value).toBe('special');
  });
});
