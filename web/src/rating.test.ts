import { describe, expect, it } from 'vitest';
import { emptyProject, type Cable, type CableSegment, type Project } from '@electro/shared';
import { cableIZ, circuitIZ, minSection, protection, wrappedHint } from './rating.ts';
import { cableSegments, dropPoints, reversePoints } from './segments.ts';

const pt = (x: number) => ({ kind: 'ceiling' as const, x, y: 0 });
/** A Cable 3 × `section` along `n + 1` points on the ceiling, with the Участъци given. */
function cable(id: string, section: number, segments: Partial<CableSegment>[] = [{}], circuitId: string | null = null, cores = 3): Cable {
  return {
    id, name: id, kind: 'СВТ', cores, section, color: '', circuitId,
    segments: segments.map((s) => ({ place: 'plaster', conduit: true, ...s })),
    points: Array.from({ length: segments.length + 1 }, (_, i) => pt(i)),
  };
}

/** Табло T with автомат Q1 (B16) and the Верига V1, a контактна one: T → Рамка K. */
function board(...cables: Cable[]): Project {
  const P = emptyProject();
  P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null });
  P.breakers.push({ id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: '', kc: null });
  P.cables.push(...cables);
  return P;
}

describe('I_Z на Кабел', () => {
  it('is 23 A for 3×2,5 in a тръба в мазилка (B2), and 19,5 A in the изолация of a кухина without one (A1)', () => {
    expect(cableIZ(cable('c', 2.5, [{ place: 'plaster', conduit: true }])).value).toBe(23);
    expect(cableIZ(cable('c', 2.5, [{ place: 'insulation', conduit: false }])).value).toBe(19.5);
  });

  it('takes the worst Участък', () => {
    const c = cable('Каб1', 2.5, [{ place: 'surface', conduit: false }, { place: 'insulation', conduit: true }, { place: 'surface', conduit: false }]);
    expect(cableIZ(c).value).toBe(18.5);
  });

  it('is C open without a тръба and B2 above the изолация, with or without one', () => {
    expect(cableIZ(cable('c', 1.5, [{ place: 'surface', conduit: false }])).value).toBe(19.5);
    expect(cableIZ(cable('c', 1.5, [{ place: 'cavity', conduit: false }])).value).toBe(16.5);
  });

  it('counts 2 loaded Жила whatever the Жила of the Cable: 5×2,5 in a тръба в мазилка is 23 A too', () => {
    expect(cableIZ(cable('c', 2.5, [{}], null, 5)).value).toBe(23);
  });

  it('explains itself with the method of each Участък, the сечение and the table it comes from', () => {
    const { derivation: d } = cableIZ(cable('Каб1', 2.5, [{}, { place: 'insulation', conduit: false }, {}]));
    expect(d.what).toBe('I_Z на Кабел Каб1');
    expect(d.calc).toBe('I_Z = min(B2 → 23 A; A1 → 19,5 A) = 19,5 A');
    expect(d.inputs.map((i) => [i.name, i.value, i.source.kind])).toEqual([
      ['Сечение', '2,5 mm²', 'field'],
      ['Натоварени Жила', '2', 'standard'],
      ['Участъци 1, 3', 'в мазилка или в стена, в тръба → B2', 'field'],
      ['Участък 2', 'в кухина, в изолацията, без тръба → A1', 'field'],
      ['Таблица', '2,5 mm², 2 натоварени Жила: B2 23 A, A1 19,5 A', 'standard'],
    ]);
    expect(d.guide).toBe('tabla-i-verigi#i_z');
  });
});

describe('I_Z на Верига', () => {
  it('is the least I_Z of its Cables, and none without Cables', () => {
    const P = board(cable('c1', 2.5, [{}], 'V1'), cable('c2', 1.5, [{}], 'V1'), cable('c3', 1.5, [{ conduit: false }]));
    const iz = circuitIZ(P, P.circuits[0]!);
    expect(iz?.value).toBe(16.5);
    expect(iz?.derivation.calc).toBe('I_Z = min(c1 23 A; c2 16,5 A) = 16,5 A');
    expect(circuitIZ(board(), board().circuits[0]!)).toBeNull();
  });

  it('holds I_B ≤ I_n ≤ I_Z, and says what breaks it', () => {
    const P = board(cable('c1', 2.5, [{}], 'V1'));
    expect(protection(P, P.circuits[0]!)).toMatchObject({ holds: true, IZ: 23, In: 16 });
    P.breakers[0]!.In = 25;
    expect(protection(P, P.circuits[0]!)).toMatchObject({ holds: false, detail: 'I_n 25 A > I_Z 23 A' });
    expect(protection(P, P.circuits[0]!).derivation.calc).toBe('0 A ≤ 25 A ≤ 23 A → не е изпълнено: I_n 25 A > I_Z 23 A');
  });
});

describe('Участъци', () => {
  it('fills a missing Участък with „в мазилка“ in a тръба and leaves out those past the last point', () => {
    const c = cable('c', 2.5, [{}, {}]);
    expect(cableSegments({ ...c, segments: [{ place: 'surface', conduit: false }] })).toEqual([{ place: 'surface', conduit: false }, { place: 'plaster', conduit: true }]);
    expect(cableSegments({ ...c, segments: [...c.segments, { place: 'cavity', conduit: true }] })).toHaveLength(2);
  });

  it('turns over with the points', () => {
    const c = cable('c', 2.5, [{ place: 'surface' }, {}, { place: 'insulation' }]);
    reversePoints(c);
    expect(c.points.map((p) => p.kind === 'ceiling' && p.x)).toEqual([3, 2, 1, 0]);
    expect(c.segments.map((s) => s.place)).toEqual(['insulation', 'plaster', 'surface']);
  });

  it('keeps the Участък before a point that goes, and drops the one of a lost end', () => {
    const c = cable('c', 2.5, [{ place: 'surface' }, { place: 'cavity' }, { place: 'insulation' }]);
    dropPoints(c, (p) => !(p.kind === 'ceiling' && (p.x === 1 || p.x === 3)));
    expect(c.points.map((p) => p.kind === 'ceiling' && p.x)).toEqual([0, 2]);
    expect(c.segments.map((s) => s.place)).toEqual(['surface']);
  });
});

describe('минимално сечение', () => {
  it('is 2,5 mm² on a контактна Верига and 1,5 mm² else', () => {
    const P = board(cable('c1', 1.5, [{}], 'V1'));
    P.devices.push({ id: 'K', type: 'frame', name: 'К1', wallId: null, x: 1, y: 0, z: null, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }] });
    P.cables[0]!.points = [{ kind: 'device', deviceId: 'T' }, { kind: 'device', deviceId: 'K' }];
    expect(minSection(P, P.cables[0]!).value).toBe(2.5);
    expect(minSection(P, cable('c2', 1.5)).value).toBe(1.5);
  });
});

describe('подсказка за обвит Кабел', () => {
  it('gives 0,5 × I_Z at C by BS 7671 only for a Cable with a Участък in the изолация', () => {
    expect(wrappedHint(cable('c', 2.5))).toBeNull();
    expect(wrappedHint(cable('c', 2.5, [{ place: 'insulation' }]))).toContain('0,5 × 27 A = 13,5 A');
  });
});
