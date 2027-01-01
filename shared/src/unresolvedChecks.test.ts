// A guard for UNRESOLVED_FIELDS[].checks (§11 т. 3): a value without possibilities silences only the
// Проверки listed for its field, so every Проверка that reads the field must be listed. Each field of each
// object of a flat that exercises those Проверки is set to unusual values, and every finding that changes
// must be of a listed Проверка. A new Проверка that reads I_n, сечение, мощност or another field and is not
// added to the list makes this test fail.
import { describe, expect, it } from 'vitest';
import { BREAKER_FIELDS, emptyProject, SECTIONS, type Breaker, type Device, type Project } from './index.ts';
import { validate } from './validate.ts';
import { FIELDS_OF, UNRESOLVED_FIELDS, withValues, type UnresolvedField, type UnresolvedRef } from './unresolved.ts';

/** Values that cross every threshold of the Проверки: the сечения of the table, I_n from 1 to 1000 A, мощност over 500 W and 2 kW. */
const PROBES: Record<UnresolvedField, readonly (number | string)[]> = {
  In: [1, 6, 10, 16, 20, 25, 32, 63, 1000],
  curve: ['B', 'C'],
  idn: [10, 30, 100, 300],
  section: SECTIONS,
  cores: [2, 3, 4, 5],
  power: [0, 1, 300, 501, 1999, 2001, 3500, 100000],
};

/**
 * A flat with a Табло and three Вериги: осветителна (Q1: a lamp and a Аспиратор on a Извод, in one група),
 * контактна behind an RCBO (Q2: a Рамка with a Пералня and an empty гнездо, and two Рамки with 4 гнезда
 * more: 10 контакта, В8 on 1,5 mm²) and специална behind an RCBO under a ДТЗ (Q3: a Бойлер on a Извод,
 * with a lamp beside it; В10б), with 1,5 mm² in the изолация of an Окачен таван. The Cables of Q2 and Q3
 * run 3 m side by side, 8,5 cm apart at the far end: in one трасе (В10а) for the first 0,9 m and more,
 * by the diameter of the Кабели. Q1 feeds the подтабло Т2 with an автомат as big as its own (В10г).
 */
function flat(): Project {
  const P = emptyProject();
  const at = { wallId: null, x: 0, y: 0, z: null };
  const outlet = (id: string, appliance: string, group: string | null = null): Device => ({ ...at, id, name: id, type: 'outlet', ip: 'IP20', group, appliance });
  P.groups.push({ id: 'g', name: 'Хол' });
  P.devices.push(
    { ...at, id: 't', name: 'Т1', type: 'panel' },
    { ...at, id: 'l1', name: 'Л1', type: 'light', kind: 'pendant', power: 15, ip: 'IP20', group: 'g' },
    outlet('i1', 'u1', 'g'),
    { ...at, id: 'k1', name: 'К1', type: 'frame', x: 3, y: 0.085, slots: 2, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko', appliance: 'u2' }, { kind: 'socket', size: 1, socket: 'schuko' }] },
    ...['k2', 'k3'].map((id): Device => ({ ...at, id, name: id, type: 'frame', x: 3, y: 0.085, slots: 4, ip: 'IP20', orient: 'h', modules: Array.from({ length: 4 }, () => ({ kind: 'socket' as const, size: 1, socket: 'schuko' as const })) })),
    { ...outlet('i3', 'u3'), x: 3 } as Device,
    { ...at, id: 't2', name: 'Т2', type: 'panel', feed: 'V1' },
    { ...at, id: 'l3', name: 'Л3', type: 'light', kind: 'pendant', power: 15, ip: 'IP20', group: null },
  );
  P.appliances.push(
    { id: 'u1', name: 'Аспиратор', template: 'ac', power: 300 },
    { id: 'u2', name: 'Пералня', template: 'washer', power: 2200 },
    { id: 'u3', name: 'Бойлер', template: 'boiler', power: 3000 },
  );
  const brk = (id: string, kind: Breaker['kind'], parentId: string | null = null): Breaker => ({ id, panelId: 't', parentId, kind, name: id, In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
  P.breakers.push(brk('Q0', 'main'), brk('Q1', 'mcb', 'Q0'), brk('Q2', 'rcbo', 'Q0'), brk('F3', 'rcd', 'Q0'), brk('Q3', 'rcbo', 'F3'), { ...brk('Q5', 'mcb'), panelId: 't2' });
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: '', kc: null }, { id: 'V2', breakerId: 'Q2', name: '', kc: null }, { id: 'V3', breakerId: 'Q3', name: '', kc: null });
  P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]], h: 2.4, insulation: true });
  const cable = (id: string, a: string, b: string, circuitId: string) => P.cables.push({
    id, name: id, kind: 'СВТ', cores: 3, section: 1.5, segments: [{ place: 'insulation', conduit: false }], color: '', circuitId,
    points: [{ kind: 'device', deviceId: a }, { kind: 'device', deviceId: b }],
  });
  cable('c1', 't', 'l1', 'V1'); cable('c2', 'l1', 'i1', 'V1'); cable('c3', 't', 'k1', 'V2'); cable('c4', 't', 'i3', 'V3'); cable('c5', 'i3', 'l3', 'V3');
  cable('c6', 'k1', 'k2', 'V2'); cable('c7', 'k1', 'k3', 'V2'); cable('c8', 't', 't2', 'V1');
  // a Кабел through an Отвор of Ø 18 mm in a стоманобетонна стена far off: its outer diameter fills it (К7)
  P.layout.walls.push({ id: 'w', name: 'С1', x1: 6, y1: -1, x2: 6, y2: 1, th: 0.2, material: 'concrete' });
  P.holes.push({ id: 'o', name: 'О1', host: 'wall', hostId: 'w', t: 0.5, z: 2.4, dia: 0.018, status: 'existing', reason: '' });
  P.cables.push({ id: 'c9', name: 'c9', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '', circuitId: null, points: [{ kind: 'ceiling', x: 5, y: 0 }, { kind: 'hole', holeId: 'o' }, { kind: 'ceiling', x: 7, y: 0 }] });
  return P;
}

/** Every field of the flat that may be unresolved: of each Апарат those of its kind, of each Кабел and Уред all. */
function refs(P: Project): UnresolvedRef[] {
  return [
    ...P.breakers.flatMap((b) => BREAKER_FIELDS[b.kind].map((field): UnresolvedRef => ({ owner: 'breaker', id: b.id, field }))),
    ...P.cables.flatMap((c) => FIELDS_OF.cable.map((field): UnresolvedRef => ({ owner: 'cable', id: c.id, field }))),
    ...P.appliances.flatMap((a) => FIELDS_OF.appliance.map((field): UnresolvedRef => ({ owner: 'appliance', id: a.id, field }))),
  ];
}

/** The findings that change with a field, of a Проверка not in `listed` for it: „power u3=2001 → В9“. */
function unlisted(P: Project, listed: (field: UnresolvedField) => readonly string[]): string[] {
  const key = (f: ReturnType<typeof validate>[number]) => `${f.check}|${f.sel?.id ?? f.name}|${f.detail ?? ''}`;
  const base = new Set(validate(P).map(key)), out = new Set<string>();
  for (const ref of refs(P)) for (const v of PROBES[ref.field]) {
    const now = new Set(withValues(P, [ref], [v], () => validate(P)).map(key));
    for (const k of [...base, ...now]) {
      if (base.has(k) === now.has(k)) continue;
      const check = k.split('|')[0]!;
      if (!listed(ref.field).includes(check)) out.add(`${ref.field} ${ref.id}=${v} → ${check}`);
    }
  }
  return [...out];
}

describe('the Проверки that read a field that may be unresolved (§11 т. 3)', () => {
  it('the flat fails something with each listed Проверка, so the probes reach them', () => {
    const P = flat(), seen = new Set<string>();
    for (const ref of refs(P)) for (const v of PROBES[ref.field]) for (const f of withValues(P, [ref], [v], () => validate(P))) seen.add(f.check);
    expect([...new Set(Object.values(UNRESOLVED_FIELDS).flatMap((f) => f.checks))].filter((c) => !seen.has(c))).toEqual([]);
  });

  it('are all in UNRESOLVED_FIELDS[].checks', () => {
    expect(unlisted(flat(), (f) => UNRESOLVED_FIELDS[f].checks)).toEqual([]);
  });

  it('a Проверка left out of the list is found', () => {
    const without = (f: UnresolvedField) => (f === 'power' ? UNRESOLVED_FIELDS.power.checks.filter((c) => c !== 'В9') : UNRESOLVED_FIELDS[f].checks);
    expect(unlisted(flat(), without).some((x) => x.endsWith('→ В9'))).toBe(true);
  });
});
