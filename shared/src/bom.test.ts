import { describe, expect, it } from 'vitest';
import { emptyProject, num, type Breaker, type Cable, type CablePoint, type Device, type Project } from './index.ts';
import { bom, bomConsumers, type BomLine } from './bom.ts';

/**
 * Two Стаи side by side, „Хол“ from x 0 to 4 and „Кухня“ from 4 to 8, 3 m deep, with the brick walls
 * С1 along y = 0 and С2 between them at x = 4. The Табло Т1 is on С1 at x 1 (in the Хол), 1,5 m high.
 */
function flat(): Project {
  const P = emptyProject();
  P.layout.walls.push(
    { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 8, y2: 0, th: 0.12, material: 'brick' },
    { id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.12, material: 'brick' },
  );
  P.layout.rooms.push(
    { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0], [4, 0], [4, 3], [0, 3]] },
    { id: 'r2', name: 'Кухня', kind: 'kitchen', bonding: false, pts: [[4, 0], [8, 0], [8, 3], [4, 3]] },
  );
  P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: 'w1', t: 1 / 8, side: 1, z: 1.5 });
  return P;
}
/** A Рамка with one шуко on С1 at `x`, 30 cm high. */
function frame(P: Project, id: string, x: number, extra: Partial<Extract<Device, { type: 'frame' }>> = {}): void {
  P.devices.push({ id, type: 'frame', name: id, wallId: 'w1', t: x / 8, side: 1, z: 0.3, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }], ...extra });
}
const at = (id: string): CablePoint => ({ kind: 'device', deviceId: id });
const wall = (x: number, z: number): CablePoint => ({ kind: 'wall', wallId: 'w1', t: x / 8, z, side: 1 });
/** A Кабел СВТ 3×2,5 along `points`, every Участък „в мазилка“ in a тръба. */
function cable(P: Project, id: string, points: CablePoint[], extra: Partial<Cable> = {}): Cable {
  const c: Cable = { id, name: id, kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#000', circuitId: null, points, ...extra };
  P.cables.push(c);
  return c;
}
/** The lines of the сметка as „ключ: количество“, of the group `title` (the only one, when „обща“). */
function lines(P: Project, by: 'room' | 'circuit' | 'total' = 'total', title?: string): string[] {
  const g = bom(P, by).find((x) => title === undefined || x.title === title);
  return (g?.lines ?? []).map((l: BomLine) => `${l.key}: ${num(l.qty.value, 1).replace(/,0$/, '')}`);
}
const line = (P: Project, key: string, by: 'room' | 'circuit' | 'total' = 'total') => bom(P, by).flatMap((g) => g.lines).find((l) => l.key === key)!;

describe('the Кабел in the сметка', () => {
  it('is its length on the Трасе with the reserve at each end and the запас, each Кабел up to 0,1 m and the Позиция up to a whole metre', () => {
    const P = flat();
    frame(P, 'К1', 3);
    // Т1 at x 1, 1,5 m → up to 2,5 m → along to x 3 → down to the Рамка at 30 cm: 1 + 2 + 2,2 = 5,2 m
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')]);
    // (5,2 + 0,5 at the Табло + 0,3 at the Рамка) × 1,1 = 6,6 m → 7 m
    expect(line(P, 'cable:СВТ:3x2.5').qty.value).toBe(7);
    cable(P, 'Каб2', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')]);
    // 6,6 + 6,6 = 13,2 → 14 m
    expect(line(P, 'cable:СВТ:3x2.5').qty.value).toBe(14);
    expect(line(P, 'cable:СВТ:3x2.5').name).toBe('Кабел СВТ 3×2,5 mm²');
    expect(line(P, 'cable:СВТ:3x2.5').unit).toBe('м');
  });

  it('takes the reserves and the запас from the Настройки на Проекта', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')]);
    P.settings.panelReserve = 1; P.settings.endReserve = 0.3; P.settings.margin = 0;
    // 5,2 + 1 + 0,3 = 6,5 → 7 m (0,3 m is also the default)
    expect(line(P, 'cable:СВТ:3x2.5').qty.value).toBe(7);
    P.settings.margin = 0.5;
    // 6,5 × 1,5 = 9,75 → 9,8 → 10 m
    expect(line(P, 'cable:СВТ:3x2.5').qty.value).toBe(10);
  });

  it('has the reserve at every end, a free point too; a Табло keeps its own', () => {
    const P = flat();
    // Т1 at x 1, 1,5 m → up to 2,5 m → along to x 3: 1 + 2 = 3 m, ending at a free point on the wall
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5)]);
    // (3 + 0,5 at the Табло + 0,3 at the free end) × 1,1 = 4,18 → 4,2 → 5 m
    expect(line(P, 'cable:СВТ:3x2.5').qty.derivation.inputs[0]!.source.label)
      .toBe('L = 3 м по Трасето + 0,5 м (Табло Т1) + 0,3 м (свободен край) = 3,8 м; × 1,1 = 4,18 м; нагоре до 0,1 м → 4,2 м');
    // two free ends: 2 + 0,3 + 0,3 = 2,6 × 1,1 = 2,86 → 2,9 m
    cable(P, 'Каб2', [wall(1, 2.5), wall(3, 2.5)]);
    expect(line(P, 'cable:СВТ:3x2.5').qty.derivation.inputs[1]!.value).toBe('2,9 м');
  });

  it('keeps Кабели of another вид, Жила or сечение apart', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')]);
    cable(P, 'Каб2', [at('T'), at('К1')], { section: 1.5 });
    cable(P, 'Каб3', [at('T'), at('К1')], { kind: 'NYM', cores: 5 });
    expect(lines(P).filter((l) => l.startsWith('cable:'))).toEqual(['cable:NYM:5x2.5: 5', 'cable:СВТ:3x1.5: 5', 'cable:СВТ:3x2.5: 5']);
  });

  it('is counted in the Стая where it ends, and in its Верига', () => {
    const P = flat();
    frame(P, 'К1', 6);
    P.breakers.push({ id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
    P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null });
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(6, 2.5), at('К1')], { circuitId: 'V1' });
    expect(bom(P, 'room').find((g) => g.title === 'Кухня')!.lines.map((l) => l.key)).toContain('cable:СВТ:3x2.5');
    expect(bom(P, 'room').find((g) => g.title === 'Хол')?.lines.map((l) => l.key) ?? []).not.toContain('cable:СВТ:3x2.5');
    expect(bom(P, 'circuit').find((g) => g.title === 'Q1 Контакти')!.lines.map((l) => l.key)).toContain('cable:СВТ:3x2.5');
  });

  it('explains the quantity with each Кабел, its reserves and the settings, and ends in the shown number', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')]);
    const d = line(P, 'cable:СВТ:3x2.5').qty.derivation;
    expect(d.calc).toBe('⌈6,6⌉ = 7 м');
    expect(d.inputs.map((i) => [i.name, i.value])).toEqual([
      ['Каб1', '6,6 м'],
      ['Резерв на край при Табло', '0,5 м'],
      ['Резерв на край', '0,3 м'],
      ['Запас за кабел и гофре', '10 %'],
    ]);
    expect(d.inputs[0]!.source.label).toBe('L = 5,2 м по Трасето + 0,5 м (Табло Т1) + 0,3 м (Рамка К1) = 6 м; × 1,1 = 6,6 м; нагоре до 0,1 м → 6,6 м');
  });
});

describe('the гофре in the сметка', () => {
  it('is the Участъци in тръба with the запас, without the reserve at the ends, Ø20 for one Кабел 3×2,5, обикновено in мазилка', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')], { segments: [{ place: 'plaster', conduit: true }, { place: 'plaster', conduit: true }, { place: 'plaster', conduit: false }] });
    // 1 + 2 = 3 m × 1,1 = 3,3 → 4 m
    expect(lines(P).filter((l) => l.startsWith('conduit:'))).toEqual(['conduit:plain:20: 4']);
    expect(line(P, 'conduit:plain:20').name).toBe('Гофре Ø20, обикновено');
  });

  it('takes Ø16 for 3×1,5, Ø25 for 3×4, and the diameter set by hand', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { section: 1.5 });
    cable(P, 'Каб2', [at('T'), wall(1, 2.5), at('К1')], { section: 4 });
    cable(P, 'Каб3', [at('T'), wall(1, 2), at('К1')], { segments: [{ place: 'plaster', conduit: true, conduitDia: 32 }, { place: 'plaster', conduit: true }] });
    expect(lines(P).filter((l) => l.startsWith('conduit:')).map((l) => l.split(':').slice(0, 3).join(':'))).toEqual(['conduit:plain:16', 'conduit:plain:20', 'conduit:plain:25', 'conduit:plain:32']);
  });

  it('counts a тръба two Кабела share once, as Ø25', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')]);
    cable(P, 'Каб2', [at('T'), wall(1, 2.5), wall(3, 2.5), at('К1')], { section: 1.5 });
    // the whole Трасе is shared: 5,2 × 1,1 = 5,72 → 5,8 → 6 m, all of it Ø25
    expect(lines(P).filter((l) => l.startsWith('conduit:'))).toEqual(['conduit:plain:25: 6']);
    expect(line(P, 'conduit:plain:25').qty.derivation.inputs[0]!.source.label).toContain('обща тръба с Каб2, броена веднъж');
  });

  it('is негоримо in the cavity of an Окачен таван', () => {
    const P = flat();
    P.ceilings.push({ id: 'oc', name: 'ОТ1', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], h: 2.4, insulation: false });
    P.devices.push({ id: 'L', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: null });
    cable(P, 'Каб1', [at('T'), wall(1, 2.6), { kind: 'ceiling', x: 1, y: 1.5 }, at('L')]);
    expect(lines(P).filter((l) => l.startsWith('conduit:')).map((l) => l.split(':').slice(0, 2).join(':'))).toContain('conduit:fr');
  });
});

describe('the кутии in the сметка', () => {
  it('has a конзолна кутия Ø68 for each place of a Рамка, за кухи стени on гипсокартон or behind an Обшивка', () => {
    const P = flat();
    frame(P, 'К1', 3, { slots: 3 });
    frame(P, 'К2', 6, { slots: 2 });
    P.linings.push({ id: 'ob', name: 'Об1', wallId: 'w1', side: 1, t1: 5 / 8, t2: 7 / 8, depth: 0.05, insulation: false });
    expect(lines(P).filter((l) => l.startsWith('box:'))).toEqual(['box:flush:hollow: 2', 'box:flush:masonry: 3']);
    P.layout.walls[0]!.material = 'drywall';
    expect(lines(P).filter((l) => l.startsWith('box:'))).toEqual(['box:flush:hollow: 5']);
  });

  it('has a разклонителна кутия by where it is, 100×100, and a ревизионен капак for one „с ревизионен отвор“', () => {
    const P = flat();
    P.ceilings.push({ id: 'oc', name: 'ОТ1', pts: [[4, 0], [8, 0], [8, 3], [4, 3]], h: 2.4, insulation: false });
    P.devices.push(
      { id: 'b1', type: 'box', name: 'РК1', wallId: null, x: 2, y: 1, z: null },
      { id: 'b2', type: 'box', name: 'РК2', wallId: null, x: 6, y: 1, z: null, access: true },
      { id: 'b3', type: 'box', name: 'РК3', wallId: null, x: 1, y: 2, z: null },
    );
    expect(lines(P).filter((l) => l.startsWith('box:'))).toEqual(['box:junction:ceiling:100x100: 1', 'box:junction:plaster:100x100: 2', 'box:cover: 1']);
    expect(line(P, 'box:junction:ceiling:100x100').name).toBe('Разклонителна кутия 100×100, в окачен таван');
  });
});

describe('the Рамки and the Модули in the сметка', () => {
  it('counts the Рамки by their places, the гнезда by вид and each empty place as a заглушка', () => {
    const P = flat();
    frame(P, 'К1', 3, { slots: 3, modules: [{ kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'socket', size: 1, socket: 'usb' }] });
    frame(P, 'К2', 6, { slots: 2, modules: [{ kind: 'socket', size: 2, socket: 'schuko-ip44' }] });
    frame(P, 'К3', 7);
    expect(lines(P).filter((l) => /^(frame|module):/.test(l))).toEqual([
      'frame:1: 1', 'frame:2: 1', 'frame:3: 1',
      'module:socket:schuko: 2', 'module:socket:schuko-ip44: 1', 'module:socket:usb: 1',
      'module:blank: 1',
    ]);
  });

  it('counts a LAN розетка as a Позиция of its own, not as a заглушка', () => {
    const P = flat();
    frame(P, 'К1', 3, { slots: 4, modules: [{ kind: 'lan', size: 1 }, { kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'lan', size: 1 }] });
    expect(lines(P).filter((l) => /^(frame|module|box):/.test(l))).toEqual(['box:flush:masonry: 4', 'frame:4: 1', 'module:socket:schuko: 1', 'module:lan: 2', 'module:blank: 1']);
    expect(line(P, 'module:lan').name).toBe('LAN розетка');
  });

  it('counts the ключове by their computed вид: обикновен, сериен, девиаторен, кръстат and двоен', () => {
    const P = flat();
    const sw = (keys: (string | null)[]) => ({ kind: 'switch' as const, size: 1, keys: keys.map((group) => ({ group })) });
    P.groups.push({ id: 'g1', name: 'А' }, { id: 'g2', name: 'Б' }, { id: 'g3', name: 'В' }, { id: 'g4', name: 'Г' });
    // g1 from one place; g2 and g3 from one place, on one двуклавишен ключ; g4 from four places, К4 to К8
    frame(P, 'К1', 1, { modules: [sw(['g1'])] });
    frame(P, 'К2', 2, { modules: [sw(['g2', 'g3'])] });
    frame(P, 'К4', 3, { modules: [sw(['g4'])] });
    frame(P, 'К5', 4, { modules: [sw(['g4', null])] });
    frame(P, 'К6', 5, { modules: [sw(['g4'])] });
    frame(P, 'К7', 6, { modules: [sw([null])] });
    frame(P, 'К8', 7, { modules: [sw(['g4'])] });
    // К4 and К8 are the ends of g4: девиаторни; К6 between them кръстат; К5 has a кръстат and an обикновен Клавиш
    expect(lines(P).filter((l) => l.startsWith('module:'))).toEqual([
      'module:switch:cross: 1', 'module:switch:deviator: 2', 'module:switch:double:cross+simple: 1', 'module:switch:series: 1', 'module:switch:simple: 2',
    ]);
  });

  it('names a двуклавишен ключ by what its Клавиши are, in one order, so equal ones sum', () => {
    const P = flat();
    const sw = (keys: (string | null)[]) => ({ kind: 'switch' as const, size: 1, keys: keys.map((group) => ({ group })) });
    P.groups.push({ id: 'g5', name: 'Д' }, { id: 'g6', name: 'Е' }, { id: 'g7', name: 'Ж' }, { id: 'g8', name: 'З' });
    // g5 and g6 from К1 and К2, both on two Клавиша: двоен девиаторен twice
    frame(P, 'К1', 1, { modules: [sw(['g5', 'g6'])] });
    frame(P, 'К2', 2, { modules: [sw(['g6', 'g5'])] });
    // g7 from К3 and К4: девиаторен + обикновен, written either way round
    frame(P, 'К3', 3, { modules: [sw(['g7', null])] });
    frame(P, 'К4', 4, { modules: [sw([null, 'g7'])] });
    // g8 from К5, К6 and К7: on К6, between them, кръстат + обикновен
    frame(P, 'К5', 5, { modules: [sw(['g8'])] });
    frame(P, 'К6', 6, { modules: [sw(['g8', null])] });
    frame(P, 'К7', 7, { modules: [sw(['g8'])] });
    const names = bom(P, 'total')[0]!.lines.filter((l) => l.kind === 'module-switch').map((l) => `${l.name}: ${l.qty.value}`);
    expect(names).toEqual(['Ключ девиаторен: 2', 'Ключ двоен: кръстат + обикновен: 1', 'Ключ двоен девиаторен: 2', 'Ключ двоен: девиаторен + обикновен: 2']);
  });
});

/** The Табло Т1 of `flat` with a главен прекъсвач, a ДТЗ and under it two автомата B16 and one C10, each with a Верига. */
function board(P: Project): void {
  const b = (id: string, kind: Breaker['kind'], parentId: string | null, extra: Partial<Breaker> = {}): Breaker =>
    ({ id, panelId: 'T', parentId, kind, name: id, In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: kind === 'mcb' ? 1 : 2, ...extra });
  P.breakers.push(b('Q0', 'main', null, { In: 40, poles: '2P' }), b('F1', 'rcd', 'Q0', { In: 40, poles: '2P' }), b('Q1', 'mcb', 'F1'), b('Q2', 'mcb', 'F1'), b('Q3', 'mcb', 'F1', { In: 10, curve: 'C' }));
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null }, { id: 'V2', breakerId: 'Q2', name: 'Кухня', kc: null }, { id: 'V3', breakerId: 'Q3', name: 'Осветление', kc: null });
}

describe('the Модули by Верига', () => {
  it('puts a гнездо in the Верига of its Кабел and a ключ in the Верига of its група; the Рамка and its кутии stay with the first Кабел', () => {
    const P = flat();
    board(P);
    P.groups.push({ id: 'g1', name: 'Хол' });
    P.devices.push({ id: 'L', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: 'g1' });
    frame(P, 'К1', 2, { slots: 2, modules: [{ kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'switch', size: 1, keys: [{ group: 'g1' }] }] });
    // the first Кабел of К1 is the one to the lamp, on the осветителна Верига; the гнездо is fed by Каб2 on V1
    cable(P, 'Каб1', [at('К1'), at('L')], { circuitId: 'V3', segments: [{ place: 'plaster', conduit: false }] });
    cable(P, 'Каб2', [at('T'), at('К1')], { circuitId: 'V1', segments: [{ place: 'plaster', conduit: false }] });
    const keys = (title: string) => lines(P, 'circuit', title).filter((l) => !l.startsWith('cable:') && !l.startsWith('breaker:'));
    expect(keys('Q1 Контакти')).toEqual(['module:socket:schuko: 1']);
    expect(keys('Q3 Осветление')).toEqual(['box:flush:masonry: 2', 'frame:2: 1', 'module:switch:simple: 1']);
  });
});

describe('a LAN розетка by Верига', () => {
  it('is in no Верига, though its Рамка is in the one of its Кабел', () => {
    const P = flat();
    board(P);
    frame(P, 'К1', 2, { slots: 2, modules: [{ kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'lan', size: 1 }] });
    cable(P, 'Каб1', [at('T'), at('К1')], { circuitId: 'V1' });
    const where = (key: string) => bom(P, 'circuit').filter((g) => g.lines.some((l) => l.key === key)).map((g) => g.title);
    expect(where('module:lan')).toEqual(['Без Верига']);
    expect(where('module:socket:schuko')).toEqual(['Q1 Контакти']);
  });
});

describe('the Табла in the сметка', () => {
  it('counts the Апарати by вид and parameters, the Корпус of the Табло and one комплект for it', () => {
    const P = flat();
    board(P);
    // 2 + 2 + 3 × 1 = 7 модула with 20 % free → the automatic Корпус 1×12
    expect(lines(P)).toEqual([
      'breaker:main:40:2P: 1', 'breaker:rcd:40:30:A:2P: 1', 'breaker:mcb:B16:1P+N: 2', 'breaker:mcb:C10:1P+N: 1',
      'enclosure:flush:1x12: 1', 'kit:12: 1',
    ]);
    expect(bom(P, 'total')[0]!.lines.map((l) => l.name)).toEqual([
      'Главен прекъсвач 40 A, 2P', 'ДТЗ 40 A, 30 mA, тип A, 2P', 'Автомат B16, 1P+N', 'Автомат C10, 1P+N',
      'Табло за вграждане, Корпус 1×12, 12 DIN модула', 'Комплект за табло 12 DIN модула',
    ]);
  });

  it('takes the Корпус chosen in the properties of the Табло, one for each Корпус side by side', () => {
    const P = flat();
    board(P);
    const panel = P.devices[0] as Extract<Device, { type: 'panel' }>;
    panel.enclosure = { count: 2, rows: 3, modules: 12 };
    expect(lines(P).filter((l) => /^(enclosure|kit):/.test(l))).toEqual(['enclosure:flush:3x12: 2', 'kit:72: 1']);
  });

  it('puts the Апарати and the Табло in no Стая, each автомат in its Верига and the rest of each Табло in a group of its own', () => {
    const P = flat();
    board(P);
    P.devices.push({ id: 'T2', type: 'panel', name: 'Т2', wallId: 'w1', t: 6 / 8, side: 1, z: 1.5 });
    P.breakers.push({ id: 'Q9', panelId: 'T2', parentId: null, kind: 'main', name: 'Q9', In: 25, curve: 'B', idn: 30, rcdType: 'A', poles: '2P', width: 2 });
    // a Кабел with no Верига is the only thing left „Без Верига“
    cable(P, 'Каб1', [at('T'), at('T2')]);
    expect(bom(P, 'room').map((g) => g.title)).toEqual(['Кухня', 'Без Стая']);
    expect(lines(P, 'circuit', 'Q1 Контакти')).toEqual(['breaker:mcb:B16:1P+N: 1']);
    expect(bom(P, 'circuit').map((g) => g.title)).toEqual(['Q1 Контакти', 'Q2 Кухня', 'Q3 Осветление', 'Табло Т1', 'Табло Т2', 'Без Верига']);
    expect(lines(P, 'circuit', 'Табло Т1')).toEqual(['breaker:main:40:2P: 1', 'breaker:rcd:40:30:A:2P: 1', 'enclosure:flush:1x12: 1', 'kit:12: 1']);
    expect(lines(P, 'circuit', 'Табло Т2')).toEqual(['breaker:main:25:2P: 1', 'enclosure:flush:1x4: 1', 'kit:4: 1']);
    expect(lines(P, 'circuit', 'Без Верига').map((l) => l.split(':')[0])).toEqual(['cable', 'conduit']);
  });
});

describe('the rows that hang on a Нерешена стойност', () => {
  it('are the Кабел with a нерешено сечение, its гофре, and the Апарат with a нерешено I_n', () => {
    const P = flat();
    board(P);
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { unresolved: { section: { options: [2.5, 4], note: '' } } });
    cable(P, 'Каб2', [at('T'), at('К1')], { section: 1.5, segments: [{ place: 'plaster', conduit: false }] });
    P.breakers.find((b) => b.id === 'Q3')!.unresolved = { In: { options: [10, 16], note: '' } };
    const lines = bom(P, 'total')[0]!.lines, yellow = lines.filter((l) => l.unresolved);
    expect(yellow.map((l) => l.key)).toEqual(['cable:СВТ:3x2.5/3x4:нерешено', 'conduit:plain:20/25:нерешено', 'breaker:mcb:C10/C16:1P+N:нерешено']);
    // a click on a yellow row leads to where the value is resolved; the other rows have nowhere to lead
    const каб1 = P.cables.find((c) => c.name === 'Каб1')!.id;
    expect(yellow.map((l) => l.fix)).toEqual([{ kind: 'cable', id: каб1 }, { kind: 'cable', id: каб1 }, { kind: 'breaker', id: 'Q3' }]);
    expect(lines.filter((l) => !l.unresolved).every((l) => l.fix === null)).toBe(true);
  });

  it('is a row of its own „за уточняване“, named with every possibility, apart from the same Позиция that is resolved', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { segments: [{ place: 'plaster', conduit: false }] });
    cable(P, 'Каб2', [at('T'), at('К1')], { segments: [{ place: 'plaster', conduit: false }], unresolved: { section: { options: [2.5, 4], note: 'според пералнята' } } });
    const resolved = line(P, 'cable:СВТ:3x2.5'), open = line(P, 'cable:СВТ:3x2.5/3x4:нерешено');
    expect([resolved.unresolved, resolved.qty.value, resolved.unresolvedWords]).toEqual([false, 5, '']);
    // „Кабел 3×2,5 / 3×4: 5 m“ (§12 т. 8): the length does not hang on the сечение
    expect([open.name, open.qty.value, open.unresolved]).toEqual(['Кабел СВТ 3×2,5 / 3×4 mm²', 5, true]);
    expect(open.unresolvedWords).toBe('Кабел Каб2: сечение 2,5 mm² | 4 mm² (според пералнята)');
  });

  it('without possibilities has „?“ for the value and the note', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { segments: [{ place: 'plaster', conduit: false }], unresolved: { section: { options: [], note: 'според пералнята' }, cores: { options: [3, 5], note: '' } } });
    const open = line(P, 'cable:СВТ:3x?/5x?:нерешено');
    expect(open.name).toBe('Кабел СВТ 3×? / 5×? mm²');
    expect(open.unresolvedWords).toBe('Кабел Каб1: сечение без възможности (според пералнята); брой Жила 3 Жила | 5 Жила');
  });

  it('names an Апарат with every possibility of its нерешени fields', () => {
    const P = flat();
    board(P);
    P.breakers.find((b) => b.id === 'Q1')!.unresolved = { In: { options: [10, 16], note: '' }, curve: { options: ['B', 'C'], note: '' } };
    const open = bom(P, 'total')[0]!.lines.find((l) => l.unresolved)!;
    expect([open.key, open.name]).toEqual(['breaker:mcb:B10/B16/C10/C16:1P+N:нерешено', 'Автомат B10 / B16 / C10 / C16, 1P+N']);
    expect(open.unresolvedWords).toBe('Апарат Q1: I_n 10 A | 16 A; характеристика B | C');
  });

  it('leaves the гофре resolved when every possibility gives the same diameter', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { unresolved: { section: { options: [4, 6], note: '' } } });
    expect(line(P, 'conduit:plain:25').unresolved).toBe(false);
  });

  it('comes after the resolved rows of its kind', () => {
    const P = flat();
    frame(P, 'К1', 3);
    cable(P, 'Каб1', [at('T'), at('К1')], { segments: [{ place: 'plaster', conduit: false }], unresolved: { section: { options: [1.5, 2.5], note: '' } } });
    cable(P, 'Каб2', [at('T'), at('К1')], { segments: [{ place: 'plaster', conduit: false }], section: 4 });
    expect(lines(P).filter((l) => l.startsWith('cable:')).map((l) => l.split(': ')[0])).toEqual(['cable:СВТ:3x4', 'cable:СВТ:3x1.5/3x2.5:нерешено']);
  });
});

describe('the list „Консуматори“', () => {
  it('has each lamp and each Уред with its Стая, мощност and Верига, a нерешена мощност in yellow', () => {
    const P = flat();
    board(P);
    P.devices.push(
      { id: 'L', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: null },
      { id: 'I', type: 'outlet', name: 'И1', wallId: 'w1', t: 6 / 8, side: 1, z: 1.8, ip: 'IP44', appliance: 'a1', group: null },
    );
    P.appliances.push({ id: 'a1', name: 'Бойлер', template: 'boiler', power: 3000, unresolved: { power: { options: [2000, 3000], note: '' } } });
    cable(P, 'Каб1', [at('T'), at('L')], { circuitId: 'V3' });
    cable(P, 'Каб2', [at('T'), at('I')], { circuitId: 'V2' });
    expect(bomConsumers(P).map((r) => [r.name, r.room, r.power, r.circuit, r.unresolved])).toEqual([
      ['Пендел Л1', 'Хол', '15 W', 'Q3 Осветление', false],
      ['Бойлер', 'Кухня', `${num(2000, 0)} W | ${num(3000, 0)} W`, 'Q2 Кухня', true],
    ]);
  });
});

