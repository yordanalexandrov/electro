import { describe, expect, it } from 'vitest';
import { emptyProject, num, type Device, type Project } from '@electro/shared';
import { canAccept, checkMarks, checkReport, circuitProtection, MAX_COMBINATIONS, validate, type CheckReport } from './validate.ts';
import { cableIZ, protection } from './rating.ts';
import { sectionColour } from './constants.ts';
import { makeAppliance } from './appliances.ts';
import { packageSheets } from './package.ts';
import { breakerLabel, circuitIB } from './circuits.ts';
import { optionText, parseOptions, resolveValue, setUnresolved, unresolvedDots, unresolvedReach, unresolvedValues, type UnresolvedRef } from './unresolved.ts';

/**
 * Табло Т1 feeds the Лампа Л1 on V (Q1, B16) with Каб1, 3 × 1,5 mm², over an Окачен таван with
 * вата and without a тръба: in the изолация, A1, I_Z 14,5 A. A B10 passes, a B16 does not. The lamp is
 * in no Осветителна група, so Л5 is turned off.
 */
function lamp(): Project {
  const P = emptyProject();
  const at = { wallId: null, x: 0, y: 0, z: null };
  P.devices.push({ ...at, id: 't', name: 'Т1', type: 'panel' }, { ...at, id: 'l', name: 'Л1', type: 'light', power: 15, ip: 'IP20', group: null });
  // Q1 first, as the tests read it; above it a ДТЗ 30 mA, and a SPD beside, so В5 and В10в pass
  const brk = { panelId: 't', curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 };
  P.breakers.push(
    { ...brk, id: 'Q1', parentId: 'F1', kind: 'mcb', name: 'Q1', In: 16 },
    { ...brk, id: 'Q0', parentId: null, kind: 'main', name: 'Q0', In: 40 }, { ...brk, id: 'F9', parentId: 'Q0', kind: 'spd', name: 'F9', In: 40 }, { ...brk, id: 'F1', parentId: 'Q0', kind: 'rcd', name: 'F1', In: 40 },
  );
  P.circuits.push({ id: 'V', breakerId: 'Q1', name: '', kc: null });
  P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]], h: 2.4, insulation: true });
  P.cables.push({
    id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [{ place: 'insulation', conduit: false }], color: '', circuitId: 'V',
    points: [{ kind: 'device', deviceId: 't' }, { kind: 'device', deviceId: 'l' }],
  });
  P.settings.disabledWarnings = ['Л5'];
  return P;
}
const In: UnresolvedRef = { owner: 'breaker', id: 'Q1', field: 'In' };
/** A row of the report as the panel reads it: the Проверка, the object and the value against the norm. */
const rows = (r: CheckReport, group: 'errors' | 'warnings') => r[group].map((x) => [x.check.id, x.name, x.detail]);

describe('Нерешени стойности (§11)', () => {
  it('the lamp of the tests fails В2 with a B16 and passes with a B10', () => {
    const P = lamp();
    expect(validate(P).map((f) => [f.check, f.detail])).toEqual([['В2', 'I_n 16 A > I_Z 14,5 A'], ['Л5', undefined]]);
    P.breakers[0]!.In = 10;
    expect(validate(P).map((f) => f.check)).toEqual(['Л5']);
  });

  it('I_n „B10 | B16“ on 1,5 mm² gives a Предупреждение „B16 не минава“ in place of the Грешка, even with the Предупреждения off', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: 'според доставчика' });
    P.settings.disabledWarnings = ['Л5', 'В2', 'В9'];
    const r = checkReport(P);
    expect(r.errors).toEqual([]);
    expect(rows(r, 'warnings')).toEqual([['В2', 'Верига Q1 Осветление', 'B16 не минава: I_n 16 A > I_Z 14,5 A']]);
    expect(r.warnings[0]!.unresolved).toEqual(['B16']);
  });

  it('a Предупреждение turned off for the Project shows when it fails with only some possibilities: the мощност of a Уред and В9', () => {
    const P = lamp();
    P.devices.push({ id: 'i', name: 'И1', type: 'outlet', wallId: null, x: 0, y: 0, z: null, ip: 'IP20', group: null, appliance: 'u1' } as Device);
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 });
    P.cables.push({ ...P.cables[0]!, id: 'c2', name: 'Каб2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'device', deviceId: 'i' }] });
    P.settings.disabledWarnings.push('В9');
    expect(checkReport(P).warnings.filter((w) => w.check.id === 'В9')).toEqual([]);
    setUnresolved(P, { owner: 'appliance', id: 'u1', field: 'power' }, { options: [1500, 3000], note: '' });
    expect(rows(checkReport(P), 'warnings').filter(([id]) => id === 'В9')).toEqual([
      ['В9', 'Извод за кабел И1', `${num(3000, 0)} W не минава: Бойлер 3,0 kW > 2 kW, а на Веригата има и Л1`],
    ]);
  });

  it('gives the Грешка as usual when no possibility passes, and nothing when all pass', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [16, 20], note: '' });
    expect(rows(checkReport(P), 'errors')).toEqual([['В2', 'Верига Q1 Осветление', 'I_n 16 A > I_Z 14,5 A']]);
    expect(checkReport(P).warnings.filter((w) => w.check.id === 'В2')).toEqual([]);
    setUnresolved(P, In, { options: [6, 10], note: '' });
    expect(checkReport(P).errors).toEqual([]);
    expect(checkReport(P).warnings).toEqual([]);
  });

  it('names only the value the outcome turns on, with two Нерешени стойности', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    setUnresolved(P, { owner: 'breaker', id: 'Q1', field: 'curve' }, { options: ['B', 'C'], note: '' });
    // no Проверка reads the характеристика, so only I_n is gone through; it reads without one while that is unresolved
    expect(rows(checkReport(P), 'warnings')).toEqual([['В2', 'Верига Q1 Осветление', '16 A не минава: I_n 16 A > I_Z 14,5 A']]);
    // both values matter: 1,5 mm² with a B16 fails, 2,5 mm² (A1, 19,5 A) passes
    setUnresolved(P, { owner: 'cable', id: 'c1', field: 'section' }, { options: [1.5, 2.5], note: '' });
    expect(rows(checkReport(P), 'warnings')).toEqual([['В2', 'Верига Q1 Осветление', '16 A с 1,5 mm² не минава: I_n 16 A > I_Z 14,5 A']]);
  });

  it('without possibilities does not run the Проверки that read the field, and says „не може да се провери“', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [], note: 'B10 или B16, според доставчика' });
    const r = checkReport(P);
    expect(r.errors).toEqual([]);
    expect(r.unresolved).toEqual([{
      value: { ...In, options: [], note: 'B10 или B16, според доставчика' }, name: 'Апарат Q1', field: 'I_n', options: [],
      sel: { kind: 'breaker', id: 'Q1' }, unchecked: 'empty',
    }]);
  });

  it('keeps an acceptance whose Проверка is not run while the value has no possibilities', () => {
    const P = lamp();
    P.accepted.push({ check: 'В2', objectId: 'V', reason: 'временно' });
    setUnresolved(P, In, { options: [], note: '' });
    expect(checkReport(P).keep).toEqual(P.accepted);
  });

  it('an acceptance of the Грешка does not hide the Предупреждение once the value is unresolved', () => {
    const P = lamp();
    P.accepted.push({ check: 'В2', objectId: 'V', reason: 'временно' });
    setUnresolved(P, In, { options: [10, 16], note: '' });
    const r = checkReport(P);
    expect(rows(r, 'warnings')).toEqual([['В2', 'Верига Q1 Осветление', 'B16 не минава: I_n 16 A > I_Z 14,5 A']]);
    expect(r.accepted).toEqual([]);
    expect(r.keep).toEqual(P.accepted);
  });

  it('a finding that fails with only some possibilities cannot be accepted: it goes once the value is resolved', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    expect(canAccept(checkReport(P).warnings[0]!, 'причина')).toBe(false);
  });

  it('lists every Нерешена стойност with its possibilities in words and its note', () => {
    const P = lamp();
    P.devices.push({ id: 'i', name: 'И1', type: 'outlet', wallId: null, x: 0, y: 0, z: null, ip: 'IP20', group: null, appliance: 'u1' } as Device);
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 });
    setUnresolved(P, In, { options: [10, 16], note: 'B10 или B16' });
    setUnresolved(P, { owner: 'cable', id: 'c1', field: 'cores' }, { options: [3, 5], note: '' });
    setUnresolved(P, { owner: 'appliance', id: 'u1', field: 'power' }, { options: [2000, 3000], note: 'според бойлера' });
    expect(checkReport(P).unresolved.map((u) => [u.name, u.field, u.options.join(' | '), u.value.note, u.sel?.id])).toEqual([
      ['Апарат Q1', 'I_n', 'B10 | B16', 'B10 или B16', 'Q1'],
      ['Кабел Каб1', 'брой Жила', '3 Жила | 5 Жила', '', 'c1'],
      ['Уред Бойлер', 'мощност', `${num(2000, 0)} W | ${num(3000, 0)} W`, 'според бойлера', 'i'],
    ]);
    // the Табло of the Апарат, the Кабел and the Крайна точка of the Уред get the yellow dot
    expect([...unresolvedDots(P)].sort()).toEqual(['c1', 'i', 't']);
  });

  it('past the most combinations, the values left are not checked, as those without possibilities', () => {
    const P = lamp();
    const many = Array.from({ length: MAX_COMBINATIONS + 1 }, (_, i) => i + 1);
    setUnresolved(P, In, { options: many, note: '' });
    const r = checkReport(P);
    expect(r.unresolved[0]!.unchecked).toBe('many');
    expect(r.errors).toEqual([]);
  });

  it('resolving the сечение changes the colour of the Кабел with it, unless the colour was set by hand', () => {
    const P = lamp(), section = { owner: 'cable' as const, id: 'c1', field: 'section' as const }, c = P.cables[0]!;
    c.color = sectionColour(1.5);
    setUnresolved(P, section, { options: [1.5, 2.5], note: '' });
    resolveValue(P, section, 2.5);
    expect([c.section, c.color]).toEqual([2.5, sectionColour(2.5)]);
    c.color = '#123456';
    setUnresolved(P, section, { options: [4], note: '' });
    resolveValue(P, section, 4);
    expect([c.section, c.color]).toEqual([4, '#123456']);
  });

  it('without possibilities, the мощност of a Уред is not checked by В9 on the other devices of its Верига either', () => {
    // Т1 feeds Л1 and the Изводи И1 (Бойлер, 3 kW) and И2 (Климатик, unresolved) on V: В9 on И1 counts И2 only with a power
    const P = lamp();
    const outlet = (id: string, name: string, appliance: string) => ({ id, name, type: 'outlet', wallId: null, x: 0, y: 0, z: null, ip: 'IP20', group: null, appliance }) as Device;
    P.devices.push(outlet('i1', 'И1', 'u1'), outlet('i2', 'И2', 'u2'));
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 }, { id: 'u2', name: 'Климатик', template: 'ac', power: 0 });
    P.cables = [P.cables[0]!, ...['i1', 'i2'].map((d, n) => ({ ...P.cables[0]!, id: 'k' + n, name: 'К' + n, points: [{ kind: 'device' as const, deviceId: 't' }, { kind: 'device' as const, deviceId: d }] }))];
    P.cables[0]!.points[1] = { kind: 'device', deviceId: 'i1' };
    P.cables[1]!.points[0] = { kind: 'device', deviceId: 'i1' }; P.cables[1]!.points[1] = { kind: 'device', deviceId: 'l' };
    // with 0 W the empty Климатик does not count, so only the lamp shares the Верига: В9 on И1 either way
    expect(validate(P).filter((f) => f.check === 'В9').map((f) => f.sel?.id)).toEqual(['i1']);
    setUnresolved(P, { owner: 'appliance', id: 'u2', field: 'power' }, { options: [], note: 'според модела' });
    expect(checkReport(P).warnings.filter((w) => w.check.id === 'В9')).toEqual([]);
    expect(unresolvedReach(P, { owner: 'appliance', id: 'u2', field: 'power' }).has('i1')).toBe(true);
  });

  it('a click on a possibility resolves the value: the field takes it and is no longer unresolved', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    resolveValue(P, In, 10);
    expect(P.breakers[0]!.In).toBe(10);
    expect(P.breakers[0]).not.toHaveProperty('unresolved');
    expect(unresolvedValues(P)).toEqual([]);
    expect(checkReport(P)).toMatchObject({ errors: [], warnings: [], unresolved: [] });
  });

  it('checking the combinations leaves the Project as it was', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 20], note: '' });
    const before = JSON.stringify(P);
    checkReport(P);
    expect(JSON.stringify(P)).toBe(before);
  });

  it('marks the Верига of a finding that fails with some possibilities in yellow, as a Предупреждение', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    expect(checkMarks(checkReport(P), null, true).get('V')).toBe('warning');
  });

  it('reaches the Вериги of an Апарат, the Верига of a Кабел, and the Крайна точка, Вериги and Кабели of a Уред', () => {
    const P = lamp();
    expect([...unresolvedReach(P, In)]).toEqual(['Q1', 'V']);
    expect([...unresolvedReach(P, { owner: 'cable', id: 'c1', field: 'section' })]).toEqual(['c1', 'V']);
  });
});

describe('the possibilities in place of the last value (§11)', () => {
  it('an Апарат reads with its possibilities', () => {
    const P = lamp(), b = P.breakers[0]!;
    expect(breakerLabel(b)).toBe('Q1 · автомат B16');
    setUnresolved(P, In, { options: [10, 16], note: '' });
    expect(breakerLabel(b)).toBe('Q1 · автомат B10 | B16');
    setUnresolved(P, { owner: 'breaker', id: 'Q1', field: 'curve' }, { options: ['B', 'C'], note: '' });
    expect(breakerLabel(b)).toBe('Q1 · автомат B | C 10 | 16 A');
    setUnresolved(P, In, { options: [], note: '' });
    expect(breakerLabel(b)).toBe('Q1 · автомат B | C нерешено A');
  });

  it('I_B ≤ I_n ≤ I_Z of a Верига shows each possibility and the verdict of „Проверки“: never the last value', () => {
    const P = lamp(), V = P.circuits[0]!;
    P.breakers[0]!.In = 20; // the last value, not among the possibilities
    setUnresolved(P, In, { options: [10, 16], note: '' });
    const p = circuitProtection(P, checkReport(P), V);
    expect(p.text).toBe('0,07 A ≤ 10 A | 16 A ≤ 14,5 A');
    expect([p.verdict, p.detail]).toEqual(['partial', 'B16 не минава: I_n 16 A > I_Z 14,5 A']);
    expect(p.derivation.calc).toContain('B10: ');
    expect(p.derivation.calc).toContain('B16: ');
    expect(p.derivation.calc).not.toContain('20 A');
    setUnresolved(P, In, { options: [], note: '' });
    expect(circuitProtection(P, checkReport(P), V)).toMatchObject({ text: '0,07 A ≤ нерешено I_n ≤ 14,5 A', verdict: 'unchecked', detail: 'нерешено I_n' });
  });

  it('the sheet of the Верига in the Пакет says what „Проверки“ says', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    const checks = checkReport(P);
    const html = packageSheets({ S: P, checks, sections: new Set(['circuits']), version: 'Версия', date: '01.12.2026', unresolved: 1 }).map((s) => s.html).join('');
    expect(html).toContain('0,07 A ≤ 10 A | 16 A ≤ 14,5 A');
    expect(html).toContain('<span class="unresolved">⚠ B16 не минава: I_n 16 A &gt; I_Z 14,5 A</span>');
    expect(html).not.toContain('✗');
  });
});

describe('подово отопление (§11, #46)', () => {
  it('comes with its мощност unresolved: „не може да се провери“ in place of Л19, until the мощност is entered', () => {
    const P = lamp();
    P.devices.push({ id: 'i', name: 'И1', type: 'outlet', wallId: null, x: 0, y: 0, z: null, ip: 'IP20', group: null, appliance: 'u1' } as Device);
    P.appliances.push(makeAppliance('floorHeating', 'u1'));
    P.cables.push({ ...P.cables[0]!, id: 'c2', name: 'Каб2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'device', deviceId: 'i' }] });
    const r = checkReport(P);
    expect(r.warnings.filter((w) => w.check.id === 'Л19')).toEqual([]);
    expect(r.unresolved.map((u) => [u.name, u.field, u.unchecked, u.value.note])).toEqual([['Уред Подово отопление', 'мощност', 'empty', 'въведи мощността; зоните идват с #114']]);
    resolveValue(P, { owner: 'appliance', id: 'u1', field: 'power' }, 1200);
    expect(checkReport(P).unresolved).toEqual([]);
  });
});

describe('the Обяснение of a value that is unresolved', () => {
  it('names its possibilities and note where the field is an input: I_n in I_B ≤ I_n ≤ I_Z, the сечение in I_Z, the мощност in I_B', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: 'според доставчика' });
    setUnresolved(P, { owner: 'cable', id: 'c1', field: 'section' }, { options: [], note: 'ще се мери' });
    const input = (d: { inputs: { name: string; source: { label: string } }[] }, name: string) => d.inputs.find((i) => i.name === name)!.source.label;
    expect(input(protection(P, P.circuits[0]!).derivation, 'I_n')).toBe('I_n на Апарат Q1; нерешено: B10 | B16 (според доставчика)');
    expect(input(cableIZ(P.cables[0]!).derivation, 'Сечение')).toBe('Сечението на Кабел Каб1; нерешено: без възможности (ще се мери)');
    P.devices.push({ id: 'i', name: 'И1', type: 'outlet', wallId: null, x: 0, y: 0, z: null, ip: 'IP20', group: null, appliance: 'u1' } as Device);
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000, unresolved: { power: { options: [2000, 3000], note: '' } } });
    P.cables.push({ ...P.cables[0]!, id: 'c2', name: 'Каб2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'device', deviceId: 'i' }] });
    expect(input(circuitIB(P, P.circuits[0]!).derivation, 'И1')).toBe(`Мощност на Уред Бойлер; нерешено: ${num(2000, 0)} W | ${num(3000, 0)} W`);
  });
});

describe('possibilities typed in by hand', () => {
  it('reads „B10 | B16“ as I_n 10 and 16 A, and a decimal comma in a сечение', () => {
    const P = lamp(), f = (field: UnresolvedRef['field']) => ({ ...In, owner: field === 'section' || field === 'cores' ? 'cable' as const : 'breaker' as const, id: field === 'section' || field === 'cores' ? 'c1' : 'Q1', field });
    expect(parseOptions(P, In, 'B10 | B16')).toEqual({ options: [10, 16], bad: [] });
    expect(parseOptions(P, f('section'), '1,5; 2,5, 4')).toEqual({ options: [1.5, 2.5, 4], bad: [] });
    expect(parseOptions(P, f('curve'), 'b, C, D')).toEqual({ options: ['B', 'C'], bad: ['D'] });
    expect(parseOptions(P, f('cores'), '3 5 7')).toEqual({ options: [3, 5], bad: ['7'] });
    expect(parseOptions(P, f('section'), '3')).toEqual({ options: [], bad: ['3'] });
  });

  it('reads back the possibilities as the dialog writes them, with a space between the thousands: „1 500 W | 3 000 W“', () => {
    const P = lamp();
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 });
    const power = { owner: 'appliance' as const, id: 'u1', field: 'power' as const };
    const text = [1500, 3000, 12000].map((v) => optionText(P, power, v)).join(' | ');
    expect(parseOptions(P, power, text)).toEqual({ options: [1500, 3000, 12000], bad: [] });
    expect(parseOptions(P, power, '1 500 | 2000 3000')).toEqual({ options: [1500, 2000, 3000], bad: [] });
    const section = { owner: 'cable' as const, id: 'c1', field: 'section' as const };
    expect(parseOptions(P, section, [1.5, 2.5].map((v) => optionText(P, section, v)).join(' | '))).toEqual({ options: [1.5, 2.5], bad: [] });
    expect(parseOptions(P, In, [10, 16].map((v) => optionText(P, In, v)).join(' | '))).toEqual({ options: [10, 16], bad: [] });
  });

  it('does not take „C16“ as I_n of an Апарат with характеристика B: the характеристика is a field of its own', () => {
    expect(parseOptions(lamp(), In, 'B10 | C16 | 20')).toEqual({ options: [10, 20], bad: ['C16'] });
  });

  it('names a possibility as the button shows it', () => {
    const P = lamp();
    expect(optionText(P, In, 16)).toBe('B16');
    expect(optionText(P, { owner: 'cable', id: 'c1', field: 'section' }, 2.5)).toBe('2,5 mm²');
  });
});
