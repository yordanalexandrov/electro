import { describe, expect, it } from 'vitest';
import { checkById, emptyProject as newProject, readProject, sampleProject, type Breaker, type Device, type PointLamp, type Project } from './index.ts';
import { bomConsumers } from './bom.ts';
import { makeAppliance } from './appliances.ts';
import { consumers, deviceCircuits } from './circuits.ts';
import { frameFromTemplate } from './frames.ts';
import { acceptDeviation, checkMarks, checkReport, setWarningOff, validate } from './validate.ts';

/** A device of `type` at the origin; a Рамка holds one гнездо, or a ключ with `tpl` 'switch1', 30 cm high. */
function dev(id: string, type: Device['type'], name: string, tpl: 'socket1' | 'switch1' = 'socket1'): Device {
  const at = { id, name, wallId: null, x: 0, y: 0, z: null };
  if (type === 'frame') return { ...at, z: 0.3, type, ...frameFromTemplate(tpl, null) };
  if (type === 'light') return { ...at, type, kind: 'pendant', power: 15, ip: 'IP20', group: null };
  if (type === 'outlet') return { ...at, type, ip: 'IP20', group: null };
  return { ...at, type };
}
/** `d` in the Осветителна група `group`: a lamp or a Извод, or a Рамка with every Клавиш in it. */
function inGroup(d: Device, group: string): Device {
  if (d.type === 'frame') for (const m of d.modules) if (m.kind === 'switch') for (const k of m.keys) k.group = group;
  if (d.type === 'light' || d.type === 'outlet') d.group = group;
  return d;
}
/** The Извод `d` with a Уред of `template` in `P`. */
function withUred(P: Project, d: Device, template: 'led' | 'fan'): Device {
  const a = makeAppliance(template, 'u-' + d.id);
  P.appliances.push(a);
  if (d.type === 'outlet') d.appliance = a.id;
  return d;
}
/** An Апарат of `kind` in the Табло `panelId`; B16, or 40 A for a главен прекъсвач and a ДТЗ 30 mA тип A. */
const breaker = (id: string, kind: Breaker['kind'], parentId: string | null, panelId = 't') =>
  ({ id, panelId, parentId, kind, name: id, In: kind === 'mcb' || kind === 'rcbo' ? 16 : 40, curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 });
/**
 * An empty Project whose Табло `t` (not placed yet) has главен прекъсвач Q0 with a SPD F9 and a ДТЗ F1 under it,
 * and under F1 the автомати Q1 and Q2 with the Вериги V and V2.
 */
function emptyProject(): Project {
  const P = newProject();
  P.breakers.push(breaker('Q0', 'main', null), breaker('F9', 'spd', 'Q0'), breaker('F1', 'rcd', 'Q0'), breaker('Q1', 'mcb', 'F1'), breaker('Q2', 'mcb', 'F1'));
  P.circuits.push({ id: 'V', breakerId: 'Q1', name: '', kc: null }, { id: 'V2', breakerId: 'Q2', name: '', kc: null });
  return P;
}
const link = (P: Project, id: string, a: string, b: string, circuitId: string | null = 'V') =>
  P.cables.push({ id, name: id, kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId, points: [{ kind: 'device', deviceId: a }, { kind: 'device', deviceId: b }] });
/** The автомат Q1, on which the Верига V hangs. */
const q1 = (P: Project) => P.breakers.find((b) => b.id === 'Q1')!;
const found = (P: Project) => validate(P).map((f) => `${f.check} ${f.name}`);
/** The same Project with a LAN розетка more in every Рамка, before its other Модули. */
function withLan(P: Project): Project {
  const Q = structuredClone(P);
  for (const d of Q.devices) if (d.type === 'frame') { d.slots++; d.modules.unshift({ kind: 'lan', size: 1 }); }
  return Q;
}

/** A panel, a box with one cable (Л16), and a Рамка without a cable (Л15). */
function twoFindings(): Project {
  const P = emptyProject();
  P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('k', 'frame', 'К1'));
  link(P, 'c1', 't', 'b');
  return P;
}

describe('Проверки', () => {
  it('pass for a panel feeding a box that feeds two sockets', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('k1', 'frame', 'К1'), dev('k2', 'frame', 'К2'));
    link(P, 'Каб1', 't', 'b'); link(P, 'Каб2', 'b', 'k1'); link(P, 'Каб3', 'b', 'k2');
    expect(validate(P)).toEqual([]);
  });

  it('report a Project without a panel, for no object', () => {
    expect(validate(emptyProject())).toEqual([{ check: 'Л13', sel: null, name: 'Проект' }]);
  });

  it('report a cable with an open end and point at it', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'));
    P.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId: 'V', points: [{ kind: 'device', deviceId: 't' }, { kind: 'ceiling', x: 1, y: 1 }] });
    expect(validate(P)).toContainEqual({ check: 'Л1', sel: { kind: 'cable', id: 'c1' }, name: 'Каб1' });
  });

  it('report a Cable without a Верига as hanging (Л1)', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('k1', 'frame', 'К1'), dev('k2', 'frame', 'К2'));
    link(P, 'c1', 't', 'b'); link(P, 'c2', 'b', 'k1'); link(P, 'c3', 'b', 'k2', null);
    expect(found(P)).toEqual(['Л1 c3']);
  });

  it('report a Cable whose Верига does not reach its Табло along Cables of the same Верига (Л1)', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('k1', 'frame', 'К1'), dev('k2', 'frame', 'К2'), dev('t2', 'panel', 'Т2'));
    // V2 reaches the box, but V does not: К1 hangs on V from the box
    link(P, 'c1', 't', 'b', 'V2'); link(P, 'c2', 'b', 'k1', 'V'); link(P, 'c3', 'b', 'k2', 'V2');
    // V from another Табло is not V from its own
    link(P, 'c4', 't2', 'k2', 'V');
    // Т2 is a Входно Табло without a SPD (В10в), which is not looked at here
    expect(found(P).filter((f) => !f.startsWith('В10в'))).toEqual(['Л1 c2', 'Л1 c4', 'Л2 Рамка К2']);
  });

  describe('сечение и защита (В1, В2, В3)', () => {
    /** Т1 → Рамка К1 on V (Q1, B16), a Cable 3 × `section` in a тръба в мазилка. */
    function socket(section: number): Project {
      const P = emptyProject();
      P.devices.push(dev('t', 'panel', 'Т1'), dev('k', 'frame', 'К1'));
      link(P, 'c1', 't', 'k');
      P.cables[0]!.section = section;
      return P;
    }
    const detail = (P: Project, check: string) => validate(P).filter((f) => f.check === check).map((f) => [f.name, f.detail]);

    it('pass for 2,5 mm² in a тръба behind a B16', () => {
      expect(validate(socket(2.5))).toEqual([]);
    });

    it('find 1,5 mm² to a контакт (В1), and I_n over I_Z (В2) on the Верига', () => {
      const P = socket(1.5);
      expect(detail(P, 'В1')).toEqual([['c1', '1,5 mm² < 2,5 mm²']]);
      P.cables[0]!.section = 2.5; q1(P).In = 25;
      expect(validate(P)).toEqual([{ check: 'В2', sel: { kind: 'circuit', id: 'V' }, name: 'Верига Q1 Контакти', detail: 'I_n 25 A > I_Z 23 A' }]);
    });

    it('find I_n over I_Z when one Участък of a Cable is in the изолация without a тръба (В2)', () => {
      const P = socket(2.5);
      // the Участък runs over an Окачен таван with вата: in the изолация unless „над изолацията“ is kept
      P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]], h: 2.4, insulation: true });
      P.cables[0]!.segments = [{ place: 'insulation', conduit: false }];
      q1(P).In = 20;
      expect(detail(P, 'В2')).toEqual([['Верига Q1 Контакти', 'I_n 20 A > I_Z 19,5 A']]);
    });

    it('find an осветителна Верига over 16 A (В3)', () => {
      const P = emptyProject();
      P.devices.push(dev('t', 'panel', 'Т1'), dev('l', 'light', 'Л1'));
      link(P, 'c1', 't', 'l');
      q1(P).In = 20;
      expect(detail(P, 'В3')).toEqual([['Верига Q1 Осветление', '20 A > 16 A']]);
    });
  });

  it('report a consumer on two Вериги (Л2), but not a ключ or a кутия', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('l', 'light', 'Л1'), dev('s', 'frame', 'Кл1', 'switch1'));
    link(P, 'c1', 't', 'b', 'V'); link(P, 'c2', 't', 'b', 'V2');
    link(P, 'c3', 'b', 'l', 'V'); link(P, 'c4', 'b', 'l', 'V2');
    link(P, 'c5', 'b', 's', 'V'); link(P, 'c6', 'b', 's', 'V2');
    expect(validate(P).filter((f) => f.check !== 'Л5')).toEqual([{ check: 'Л2', sel: { kind: 'device', id: 'l' }, name: 'Лампа Л1' }]);
  });

  it('find every Cable of the sample flat on its Верига and no consumer on two', () => {
    expect(found(sampleProject()).filter((f) => /^Л[12] /.test(f))).toEqual([]);
  });

  describe('Осветителни групи', () => {
    /** Табло Т on V and V2: РК1 on V feeds the lamps Л1, Л2 and the ключ Кл1; РК2 on V2 feeds Л3 and Кл2. */
    function lit(): Project {
      const P = emptyProject();
      P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('b2', 'box', 'РК2'), dev('l1', 'light', 'Л1'), dev('l2', 'light', 'Л2'), dev('l3', 'light', 'Л3'), dev('s1', 'frame', 'Кл1', 'switch1'), dev('s2', 'frame', 'Кл2', 'switch1'));
      link(P, 'c1', 't', 'b'); link(P, 'c2', 'b', 'l1'); link(P, 'c3', 'b', 'l2'); link(P, 'c4', 'b', 's1');
      link(P, 'c5', 't', 'b2', 'V2'); link(P, 'c6', 'b2', 'l3', 'V2'); link(P, 'c7', 'b2', 's2', 'V2');
      P.groups.push({ id: 'g1', name: 'Хол' }, { id: 'g2', name: 'Кухня' });
      put(P, 'l1', 'g1'); put(P, 'l2', 'g1'); put(P, 'l3', 'g2'); key(P, 's1', 'g1'); key(P, 's2', 'g2');
      return P;
    }
    const put = (P: Project, id: string, g: string | null) => { const d = P.devices.find((x) => x.id === id); if (d?.type === 'light') d.group = g; };
    const key = (P: Project, id: string, g: string | null) => { const d = P.devices.find((x) => x.id === id); if (d?.type === 'frame' && d.modules[0]!.kind === 'switch') d.modules[0]!.keys[0]!.group = g; };

    it('pass when every lamp is in a група with a Клавиш, on one Верига', () => {
      expect(validate(lit())).toEqual([]);
    });

    it('report a група with elements on different Вериги (Л3), with the Вериги', () => {
      const P = lit(); put(P, 'l3', 'g1'); key(P, 's2', 'g1');
      expect(validate(P)).toContainEqual({ check: 'Л3', sel: { kind: 'group', id: 'g1' }, name: 'Група Хол', detail: 'Q1 Осветление, Q2 Осветление' });
      // a ключ on another Верига than its lamps counts too
      const Q = lit(); key(Q, 's2', 'g1'); key(Q, 's1', 'g2');
      expect(found(Q)).toEqual(['Л3 Група Хол', 'Л3 Група Кухня']);
    });

    it('name a група „Група …“ once, also one named „Група 1“', () => {
      const P = lit(); key(P, 's2', null); P.groups[1]!.name = 'Група 1';
      expect(found(P)).toEqual(['Л5 Група 1']);
    });

    it('report a едноклавишен ключ on another Верига too, even when it is also on the група\'s (Л3)', () => {
      // Кл1 is on V (its own Cable) and on V2: only a двуклавишен ключ may serve групи on two Вериги
      const P = lit(); link(P, 'c8', 'b2', 's1', 'V2');
      expect(found(P)).toEqual(['Л3 Група Хол']);
    });

    it('let a двуклавишен ключ serve two групи on different Вериги (Л3)', () => {
      const P = lit();
      const s = P.devices.find((d) => d.id === 's1'); if (s?.type === 'frame' && s.modules[0]!.kind === 'switch') s.modules[0]!.keys.push({ group: 'g2' });
      key(P, 's2', 'g2'); link(P, 'c8', 'b2', 's1', 'V2');
      expect(found(P)).toEqual([]);
    });

    it('report a ключ whose two Клавиша switch the same група (Л21)', () => {
      const P = lit();
      const s = P.devices.find((d) => d.id === 's1'); if (s?.type === 'frame' && s.modules[0]!.kind === 'switch') s.modules[0]!.keys.push({ group: 'g1' });
      expect(validate(P)).toEqual([{ check: 'Л21', sel: { kind: 'device', id: 's1' }, name: 'Рамка Кл1', detail: 'Група Хол' }]);
      expect(checkById('Л21')?.level).toBe('error');
    });

    it('report a lamp without a група and a група without a Клавиш (Л5)', () => {
      const P = lit(); put(P, 'l2', null); key(P, 's2', null);
      expect(found(P)).toEqual(['Л5 Лампа Л2', 'Л5 Група Кухня']);
    });

    it('report a Уред over 500 W on a Извод in a група (Л6), with its power; not a lamp, nor a Извод outside every група', () => {
      const P = lit();
      P.appliances.push({ id: 'u1', name: 'Аспиратор', template: 'ac', power: 600 });
      P.devices.push({ ...dev('i', 'outlet', 'И1'), appliance: 'u1' } as Device);
      link(P, 'c8', 'b', 'i');
      const l6 = () => validate(P).filter((f) => f.check === 'Л6');
      expect(l6()).toEqual([]);
      const i = P.devices.find((d) => d.id === 'i'); if (i?.type === 'outlet') i.group = 'g1';
      expect(l6()).toEqual([{ check: 'Л6', sel: { kind: 'device', id: 'i' }, name: 'Извод за кабел И1', detail: 'Аспиратор: 600 W > 500 W' }]);
      P.appliances[0]!.power = 400;
      expect(l6()).toEqual([]);
      const l = P.devices.find((d) => d.id === 'l1'); if (l?.type === 'light' && l.kind !== 'profile') l.power = 600;
      expect(l6()).toEqual([]);
    });

    it('find every lamp of the sample flat in a група with a Клавиш, on one Верига', () => {
      expect(found(sampleProject()).filter((f) => /^Л[356] /.test(f))).toEqual([]);
    });

    it('have Л3, Л5 and Л6 in the catalog', () => {
      expect(['Л3', 'Л5', 'Л6'].map((id) => checkById(id)?.level)).toEqual(['error', 'warning', 'warning']);
    });
  });

  it('report a cable where neither end is a panel or a box', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('k', 'frame', 'К1'), dev('s', 'frame', 'Кл1'));
    link(P, 'c1', 'k', 's');
    expect(found(P)).toContain('Л14 c1');
  });

  describe('Л14 with an Осветителна група', () => {
    /**
     * A Табло `t`; the ключове `s1` (its Клавиш switches g1) and `s2` (g2); the контакти `k` and `k2`; the lamps `l1` and `l2` in g1,
     * `l3` in g2, `l4` and `l5` in none; in g1 the Извод `i` without a Уред, `e1` and `e2` with ЛЕД and `f` with a вентилатор, and `e3` with ЛЕД in g2. The Cable `c1` goes from `a` to `b`.
     */
    function between(a: string, b: string): string[] {
      const P = emptyProject();
      P.groups.push({ id: 'g1', name: 'Хол', color: '' }, { id: 'g2', name: 'Баня', color: '' });
      P.devices.push(
        dev('t', 'panel', 'Т1'), dev('k', 'frame', 'К1'), dev('k2', 'frame', 'К2'),
        inGroup(dev('s1', 'frame', 'Кл1', 'switch1'), 'g1'), inGroup(dev('s2', 'frame', 'Кл2', 'switch1'), 'g2'),
        inGroup(dev('l1', 'light', 'Л1'), 'g1'), inGroup(dev('l2', 'light', 'Л2'), 'g1'), inGroup(dev('l3', 'light', 'Л3'), 'g2'),
        dev('l4', 'light', 'Л4'), dev('l5', 'light', 'Л5'), inGroup(dev('i', 'outlet', 'И1'), 'g1'),
        withUred(P, inGroup(dev('e1', 'outlet', 'ЛЕД1'), 'g1'), 'led'), withUred(P, inGroup(dev('e2', 'outlet', 'ЛЕД2'), 'g1'), 'led'),
        withUred(P, inGroup(dev('e3', 'outlet', 'ЛЕД3'), 'g2'), 'led'), withUred(P, inGroup(dev('f', 'outlet', 'В1'), 'g1'), 'fan'),
      );
      link(P, 'c1', a, b);
      return found(P).filter((f) => f.startsWith('Л14'));
    }

    it.each([['s1', 'l1'], ['l1', 's1']])('is not for a Cable between a ключ and a lamp its Клавиш switches: %s–%s', (a, b) => {
      expect(between(a, b)).toEqual([]);
    });
    it.each([['s1', 'e1'], ['e1', 's1'], ['l1', 'e1'], ['e1', 'l1'], ['e1', 'e2']])('counts a Извод with ЛЕД осветление as a lamp: not for %s–%s', (a, b) => {
      expect(between(a, b)).toEqual([]);
    });
    it('is not for a Cable between two lamps of one група', () => {
      expect(between('l1', 'l2')).toEqual([]);
    });
    it.each([
      ['lamps of different групи', 'l1', 'l3'], ['lamps without a група', 'l4', 'l5'], ['a lamp with a група and one without', 'l1', 'l4'],
      ['a ключ and a lamp of another група', 's1', 'l3'], ['a ключ and a lamp without a група', 's1', 'l4'],
      ['two ключове', 's1', 's2'], ['two контакта', 'k', 'k2'], ['a контакт and a lamp', 'k', 'l1'], ['a lamp and a Извод of one група', 'l1', 'i'], ['a lamp and a вентилатор of one група', 'l1', 'f'], ['a ключ and its вентилатор', 's1', 'f'],
      ['a ключ and ЛЕД of another група', 's1', 'e3'], ['a lamp and ЛЕД of another група', 'l1', 'e3'],
    ])('is for a Cable between %s', (_, a, b) => {
      expect(between(a, b)).toEqual(['Л14 c1']);
    });
    it('is not for a lamp of either Клавиш of a двуклавишен ключ', () => {
      const P = emptyProject();
      P.groups.push({ id: 'g1', name: 'Хол', color: '' }, { id: 'g2', name: 'Баня', color: '' });
      const s = dev('s', 'frame', 'Кл1', 'switch1'), l = inGroup(dev('l', 'light', 'Л1'), 'g2');
      if (s.type === 'frame') s.modules = [{ kind: 'switch', size: 1, keys: [{ group: 'g1' }, { group: 'g2' }] }];
      P.devices.push(dev('t', 'panel', 'Т1'), s, l);
      link(P, 'c1', 's', 'l');
      expect(found(P).filter((f) => f.startsWith('Л14'))).toEqual([]);
    });
    it('explains both exceptions and the deeper конзола', () => {
      const { why, fix } = checkById('Л14')!;
      expect(why).toMatch(/ключ.*лампа/);
      expect(why).toMatch(/лампи от една Осветителна група/);
      expect(why + fix).toMatch(/по-дълбока конзола/);
    });
  });

  it('ask a група for a Извод with ЛЕД осветление as for a lamp (Л5), not for a вентилатор, and neither is without a Уред (Л18)', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), withUred(P, dev('e', 'outlet', 'И1'), 'led'), withUred(P, dev('f', 'outlet', 'И2'), 'fan'));
    link(P, 'c1', 't', 'b'); link(P, 'c2', 'b', 'e'); link(P, 'c3', 'b', 'f');
    expect(found(P)).toEqual(['Л5 Извод за кабел И1']);
    expect(bomConsumers(P).map((r) => [r.name, r.power])).toEqual([['ЛЕД осветление', '50 W'], ['Вентилатор', '20 W']]);
  });

  it('feed a lamp through its ключ: it is on the Верига, in its load', () => {
    const P = emptyProject();
    P.groups.push({ id: 'g1', name: 'Хол', color: '' });
    const s = inGroup(dev('s', 'frame', 'Кл1', 'switch1'), 'g1'), l = inGroup(dev('l', 'light', 'Л1'), 'g1');
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), s, l);
    link(P, 'c1', 't', 'b'); link(P, 'c2', 'b', 's'); link(P, 'c3', 's', 'l');
    expect(validate(P)).toEqual([]);
    expect(deviceCircuits(P, l).value.map((c) => c.id)).toEqual(['V']);
    expect(consumers(P, P.circuits[0]!).map((k) => [k.d.id, k.power])).toEqual([['l', 15]]);
    expect(bomConsumers(P).map((r) => [r.name, r.power])).toEqual([['Пендел Л1', '15 W']]);
  });

  it('report unconnected devices, a box with a single cable and a panel without outgoing cables', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('b', 'box', 'РК1'), dev('l', 'light', 'Л1'), dev('k', 'frame', 'К1'));
    link(P, 'c1', 'b', 'l');
    expect(found(P)).toEqual(['Л1 c1', 'Л17 Табло Т1', 'Л16 Разклонителна кутия РК1', 'Л15 Рамка К1', 'Л5 Лампа Л1']);
  });

  it('ask no Кабел 230 V for a Рамка only with LAN, and one as before with a гнездо, a ключ or nothing in it (Л15)', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('k1', 'frame', 'К1'), dev('k2', 'frame', 'К2', 'switch1'), dev('k3', 'frame', 'К3'));
    const k3 = P.devices[3]!; if (k3.type === 'frame') k3.modules = [];
    const missing = (Q: Project) => found(Q).filter((f) => f.startsWith('Л15'));
    expect(missing(P)).toEqual(['Л15 Рамка К1', 'Л15 Рамка К2', 'Л15 Рамка К3']);
    // К3 gets a LAN and nothing else
    expect(missing(withLan(P))).toEqual(['Л15 Рамка К1', 'Л15 Рамка К2']);
  });

  it('report a Стая without a Вид, and point at it', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'));
    P.layout.rooms.push(
      { id: 'r1', name: 'Хол', kind: null, bonding: false, pts: [] },
      { id: 'r2', name: '', kind: null, bonding: false, pts: [] },
      { id: 'r3', name: 'Баня', kind: 'bathroom', bonding: true, pts: [] },
    );
    expect(validate(P)).toEqual([
      { check: 'Л7', sel: { kind: 'room', id: 'r1' }, name: 'Стая Хол' },
      { check: 'Л7', sel: { kind: 'room', id: 'r2' }, name: 'Стая 2' },
    ]);
  });

  it('keep the acceptance of Л7 while the Стая has no Вид', () => {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'));
    P.layout.rooms.push({ id: 'r1', name: 'Хол', kind: null, bonding: false, pts: [] });
    P.accepted.push({ check: 'Л7', objectId: 'r1', reason: '' });
    expect(checkReport(P)).toMatchObject({ warnings: [], accepted: [{ name: 'Стая Хол' }], keep: P.accepted });
    P.layout.rooms[0]!.kind = 'living';
    expect(checkReport(P)).toMatchObject({ accepted: [], keep: [] });
  });
});

describe('Проверки за банята (Б1–Б6)', () => {
  /**
   * A баня 3 × 2,5 m with the additional bonding, a вана against the wall W1 from x = 0,15 to 1,85,
   * and a panel in the hall behind W1. Only the Проверки Б are looked at.
   */
  function bathroom(): Project {
    const P = emptyProject();
    P.layout.walls.push({ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 3, y2: 0, th: 0.12, material: 'brick' });
    P.layout.rooms.push(
      { id: 'r1', name: 'Баня', kind: 'bathroom', bonding: true, pts: [[0, 0.06], [3, 0.06], [3, 2.5], [0, 2.5]] },
      { id: 'r2', name: 'Коридор', kind: 'corridor', bonding: false, pts: [[0, -2], [3, -2], [3, -0.06], [0, -0.06]] },
    );
    P.layout.furniture.push({ name: 'Вана', x: 1, y: 0.41, w: 1.7, d: 0.7, h: 0.55 });
    P.devices.push({ ...dev('t', 'panel', 'Т1'), wallId: 'W1', t: 0.5, side: -1, z: 1.5 } as Device);
    return P;
  }
  /** A device on W1 in the баня, `x` m from the start of the wall, at the height `z`. */
  const onW1 = (d: Device, x: number, z: number): Device => ({ ...d, wallId: 'W1', t: x / 3, side: 1, z }) as Device;
  const frame = (id: string, tpl: Parameters<typeof frameFromTemplate>[0], ip: string): Device =>
    ({ id, name: id, wallId: null, z: null, type: 'frame', ...frameFromTemplate(tpl, 'bathroom'), ip });
  const bath = (P: Project) => found(P).filter((f) => f.startsWith('Б'));
  /** A лампа on the ceiling at (x, y). */
  const lamp = (id: string, x: number, y: number, ip = 'IP20'): Device => ({ id, name: id, wallId: null, x, y, z: null, type: 'light', kind: 'pendant', power: 15, ip, group: null });

  it('pass a баня with the bonding and nothing in its zones', () => {
    expect(bath(bathroom())).toEqual([]);
  });

  it('report a device in zone 0 as Б1, and its IP under IPX7 as Б2', () => {
    const P = bathroom();
    P.devices.push(onW1(dev('b', 'box', 'РК1'), 1, 0.3), onW1(frame('К1', 'switch1', 'IPX7'), 1.2, 0.3));
    expect(bath(P)).toEqual(['Б1 Разклонителна кутия РК1', 'Б1 Рамка К1']);
    P.devices.push({ ...onW1(frame('К2', 'switch1', 'IP44'), 1.4, 0.3) });
    expect(bath(P)).toContain('Б2 Рамка К2');
  });

  it('report a лампа under IPX4 in zones 1 and 2 as Б2, and pass it with IP44', () => {
    const P = bathroom();
    P.layout.H = 2.2;
    P.devices.push(lamp('Л1', 1, 0.5), lamp('Л2', 2.2, 0.5), lamp('Л3', 1, 0.5, 'IP44'));
    expect(bath(P)).toEqual(['Б2 Лампа Л1', 'Б2 Лампа Л2']);
  });

  it('report a Извод за кабел under IPX4 in zone 1 as Б2, and pass a бойлер on an IP44 one there', () => {
    const P = bathroom();
    P.layout.H = 2.2;
    P.devices.push(onW1({ ...dev('i1', 'outlet', 'И1'), ip: 'IP20' } as Device, 1, 1.8), onW1({ ...dev('i2', 'outlet', 'И2'), ip: 'IP44' } as Device, 1.2, 1.8));
    expect(bath(P)).toEqual(['Б2 Извод за кабел И1']);
  });

  it('report a ключ or a контакт in zone 1 as Б3, and an IP44 лампа there not', () => {
    const P = bathroom();
    P.layout.H = 2.2;
    P.devices.push(onW1(frame('К1', 'socket1', 'IP44'), 1, 1.2), onW1(frame('Кл1', 'switch1', 'IP44'), 0.5, 1.2), lamp('Л1', 1, 0.5, 'IP44'));
    expect(bath(P)).toEqual(['Б3 Рамка К1', 'Б3 Рамка Кл1']);
  });

  it('report a кутия in zone 1 as Б3 unless it feeds a лампа in the zone', () => {
    const P = bathroom();
    P.layout.H = 2.2;
    P.devices.push(onW1(dev('b', 'box', 'РК1'), 1, 2.0), lamp('l', 1, 0.5, 'IP44'));
    expect(bath(P)).toEqual(['Б3 Разклонителна кутия РК1']);
    link(P, 'c1', 'b', 'l');
    expect(bath(P)).toEqual([]);
  });

  it('report a контакт 230 V in zone 2 as Б4, and pass a ключ and an USB гнездо there', () => {
    const P = bathroom();
    const usb = frame('U1', 'socket1', 'IP44');
    if (usb.type === 'frame') usb.modules = [{ kind: 'socket', size: 1, socket: 'usb' }];
    P.devices.push(onW1(frame('К1', 'socket1', 'IP44'), 2.2, 1.2), onW1(frame('Кл1', 'switch1', 'IP44'), 2.3, 1.2), onW1(usb, 2.4, 1.2));
    expect(bath(P)).toEqual(['Б4 Рамка К1']);
  });

  it('do not take a LAN розетка in zone 2 for a контакт (Б4)', () => {
    const P = bathroom();
    const lan = frame('Р1', 'socket1', 'IP44');
    if (lan.type === 'frame') lan.modules = [{ kind: 'lan', size: 1 }];
    P.devices.push(onW1(frame('К1', 'socket1', 'IP44'), 2.2, 1.2), onW1(lan, 2.4, 1.2));
    expect(bath(P)).toEqual(['Б4 Рамка К1']);
    expect(bath(withLan(P))).toEqual(['Б4 Рамка К1']);
  });

  it('report a panel in a баня as Б5', () => {
    const P = bathroom();
    P.devices.push(onW1(dev('t2', 'panel', 'Т2'), 2.8, 1.5));
    expect(bath(P)).toEqual(['Б5 Табло Т2']);
  });

  it('report a баня without the additional bonding as Б6, for the Стая', () => {
    const P = bathroom();
    P.layout.rooms[0]!.bonding = false;
    expect(validate(P).filter((f) => f.check === 'Б6')).toEqual([{ check: 'Б6', sel: { kind: 'room', id: 'r1' }, name: 'Стая Баня' }]);
  });

  it('report Б2 for a Рамка migrated from v5 (an IP20 гнездо) in zone 1 or 2 of a баня', () => {
    // v5 had no Вид and no IP: the migration to v6 gives the socket IP20 whatever its Стая (#41)
    const v5 = {
      v: 5, name: 'Баня', seq: {}, cables: [], accepted: [], settings: { disabledWarnings: [] },
      layout: {
        H: 2.6,
        walls: [{ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 3, y2: 0, th: 0.12 }],
        rooms: [{ name: 'Баня', pts: [[0, 0.06], [3, 0.06], [3, 2.5], [0, 2.5]] }],
        furniture: [{ name: 'Вана', x: 1, y: 0.41, w: 1.7, d: 0.7, h: 0.55 }],
      },
      devices: [
        { id: 'k1', type: 'socket', name: 'К1', wallId: 'W1', t: 1 / 3, side: 1, z: 1.2 },
        { id: 'k2', type: 'socket', name: 'К2', wallId: 'W1', t: 2.2 / 3, side: 1, z: 1.2 },
      ],
    };
    const read = readProject(v5);
    if (!read.ok) throw new Error(JSON.stringify(read.errors));
    const P = read.project;
    expect(P.devices.map((d) => d.type === 'frame' && d.ip)).toEqual(['IP20', 'IP20']);
    P.layout.rooms[0]!.kind = 'bathroom';
    expect(bath(P)).toEqual(expect.arrayContaining(['Б2 Рамка К1', 'Б2 Рамка К2']));
  });
});

describe('Проверки на Трасето', () => {
  /** A panel at 1.5 m and a box at 2.3 m on one 4 m wall, joined by `points` between them. */
  function onWall(points: Project['cables'][number]['points']): Project {
    const P = emptyProject();
    P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' });
    P.devices.push({ ...dev('t', 'panel', 'Т1'), wallId: 'w1', t: 0.25, side: 1, z: 1.5 } as Device, { ...dev('b', 'box', 'РК1'), wallId: 'w1', t: 0.75, side: 1, z: 2.3 } as Device);
    P.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId: 'V', points: [{ kind: 'device', deviceId: 't' }, ...points, { kind: 'device', deviceId: 'b' }] });
    return P;
  }
  // the box has one Cable (Л16): only the Проверки of the Трасе are looked at here
  const route = (P: Project) => found(P).filter((f) => f.startsWith('Т'));

  it('pass a Cable up from the panel to the belt and along it to the box', () => {
    expect(route(onWall([{ kind: 'wall', wallId: 'w1', t: 0.25, z: 2.3, side: 1 }]))).toEqual([]);
  });

  it('report a slanting run on the wall as Т1, for the Cable', () => {
    expect(validate(onWall([])).filter((f) => f.check.startsWith('Т'))).toEqual([{ check: 'Т1', sel: { kind: 'cable', id: 'c1' }, name: 'Каб1' }]);
  });

  it('report a run outside the belts as Т2 by Наредба № 3 and as Т4 by DIN 18015-3', () => {
    const P = onWall([{ kind: 'wall', wallId: 'w1', t: 0.25, z: 1.5, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 1.5, side: 1 }]);
    expect(route(P)).toEqual(['Т2 Каб1']);
    P.settings.beltProfile = 'din';
    expect(route(P)).toEqual(['Т4 Каб1']);
    expect(checkReport(P).warnings.map((r) => r.check.id)).toContain('Т4');
  });
});

describe('Панел „Проверки“', () => {
  it('groups the findings in Грешки and Предупреждения', () => {
    const r = checkReport(twoFindings());
    expect(r.errors.map((x) => [x.check.id, x.name])).toEqual([['Л15', 'Рамка К1']]);
    expect(r.warnings.map((x) => [x.check.id, x.name])).toEqual([['Л16', 'Разклонителна кутия РК1']]);
    expect(r.accepted).toEqual([]);
  });

  it('leaves out a Предупреждение turned off for the Project, accepted or not, and keeps its acceptance', () => {
    const P = twoFindings();
    P.settings.disabledWarnings.push('Л16');
    expect(checkReport(P).warnings).toEqual([]);
    P.accepted.push({ check: 'Л16', objectId: 'b', reason: '' });
    expect(checkReport(P)).toMatchObject({ accepted: [], keep: P.accepted });
  });

  it('never turns off a Грешка', () => {
    const P = twoFindings();
    P.settings.disabledWarnings.push('Л15');
    expect(checkReport(P).errors.map((x) => x.check.id)).toEqual(['Л15']);
  });

  it('moves an accepted finding to Приети отклонения, with its reason', () => {
    const P = twoFindings();
    P.accepted.push({ check: 'Л15', objectId: 'k', reason: 'Захранва се от съседа.' });
    const r = checkReport(P);
    expect(r.errors).toEqual([]);
    expect(r.accepted.map((x) => [x.check.id, x.accepted?.reason])).toEqual([['Л15', 'Захранва се от съседа.']]);
  });

  it('keeps an acceptance while its Проверка fails and drops it once it passes', () => {
    const P = twoFindings();
    P.accepted.push({ check: 'Л15', objectId: 'k', reason: 'по-късно' }, { check: 'Л16', objectId: 'b', reason: '' });
    expect(checkReport(P).keep).toEqual(P.accepted);
    link(P, 'c2', 'b', 'k'); // the socket gets its cable and the box a second one
    expect(checkReport(P).keep).toEqual([]);
  });

  it('keeps an acceptance of a Проверка it does not know while its object exists', () => {
    const P = twoFindings();
    P.accepted.push({ check: 'Х1', objectId: 'k', reason: 'от по-нова версия' }, { check: 'Х1', objectId: 'няма', reason: '' });
    expect(checkReport(P).keep).toEqual([{ check: 'Х1', objectId: 'k', reason: 'от по-нова версия' }]);
  });

  it('drops an acceptance whose object is gone', () => {
    const P = twoFindings();
    P.accepted.push({ check: 'Л15', objectId: 'k', reason: 'по-късно' });
    P.devices = P.devices.filter((d) => d.id !== 'k');
    expect(checkReport(P).keep).toEqual([]);
  });
});

describe('Прието отклонение', () => {
  it('is not kept for a Грешка without a reason', () => {
    const P = twoFindings();
    const row = checkReport(P).errors[0]!;
    expect(acceptDeviation(P, row, '   ')).toBe(false);
    expect(P.accepted).toEqual([]);
    expect(acceptDeviation(P, row, ' Захранва се отвън. ')).toBe(true);
    expect(P.accepted).toEqual([{ check: 'Л15', objectId: 'k', reason: 'Захранва се отвън.' }]);
  });

  it('is kept for a Предупреждение without a reason', () => {
    const P = twoFindings();
    expect(acceptDeviation(P, checkReport(P).warnings[0]!, '')).toBe(true);
    expect(P.accepted).toEqual([{ check: 'Л16', objectId: 'b', reason: '' }]);
  });

  it('is not made for a finding without an object', () => {
    const P = emptyProject();
    expect(acceptDeviation(P, checkReport(P).errors[0]!, 'няма табло')).toBe(false);
  });
});

describe('Значки и контури (§10 т. 6)', () => {
  /** К1 has a Грешка, РК1 a Предупреждение, Т1 an accepted Предупреждение. */
  function report() {
    const P = twoFindings();
    P.devices.push(dev('t2', 'box', 'РК2'));
    link(P, 'c2', 't', 't2');
    P.accepted.push({ check: 'Л16', objectId: 't2', reason: '' });
    return checkReport(P);
  }

  it('shows only the Грешки by default', () => {
    expect(checkMarks(report(), null, false)).toEqual(new Map([['k', 'error']]));
  });

  it('shows a Предупреждение or an Прието отклонение on the selected object', () => {
    expect(checkMarks(report(), { kind: 'device', id: 'b' }, false)).toEqual(new Map([['k', 'error'], ['b', 'warning']]));
    expect(checkMarks(report(), { kind: 'device', id: 't2' }, false)).toEqual(new Map([['k', 'error'], ['t2', 'accepted']]));
  });

  it('shows all of them with the switch on', () => {
    expect(checkMarks(report(), null, true)).toEqual(new Map([['k', 'error'], ['b', 'warning'], ['t2', 'accepted']]));
  });

  it('shows the most severe one an object has', () => {
    const row = (id: string, level: 'error' | 'warning') => ({ check: { ...checkById(level === 'error' ? 'Л15' : 'Л16')! }, sel: { kind: 'device' as const, id }, name: id });
    const r = { errors: [row('a', 'error')], warnings: [row('a', 'warning'), row('b', 'warning')], accepted: [row('b', 'error'), row('c', 'error')], unresolved: [], keep: [] };
    expect(checkMarks(r, null, true)).toEqual(new Map([['a', 'error'], ['b', 'warning'], ['c', 'accepted']]));
  });
});

describe('Проверки за разположение', () => {
  /** A 4 × 3 m Стая of `kind` with a panel, and the wall С1 along its top side. A Стая „друга“ asks no контакти (Р4). */
  function room(kind: Project['layout']['rooms'][number]['kind'] = 'other'): Project {
    const P = emptyProject();
    P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.1, material: 'brick' });
    P.layout.rooms.push({ id: 'r1', name: 'Хол', kind, bonding: false, pts: [[0, 0], [4, 0], [4, 3], [0, 3]] });
    P.devices.push(dev('t', 'panel', 'Т1'));
    return P;
  }
  /** A Рамка from `tpl` on С1 at `t` along it and `z` high, on the side of the Стая. */
  function frame(P: Project, id: string, tpl: Parameters<typeof frameFromTemplate>[0], t: number, z: number): void {
    P.devices.push({ id, name: id, wallId: 'w1', t, side: 1, z, type: 'frame', ...frameFromTemplate(tpl, null) });
  }
  const placement = (P: Project) => validate(P).filter((f) => f.check.startsWith('Р')).map((f) => `${f.check} ${f.sel?.id} ${f.detail ?? ''}`.trim());

  it('report a контакт below 0,3 m or above 1,5 m as Р1, with its height against the norm', () => {
    const P = room();
    frame(P, 'k1', 'socket2', 0.2, 0.3); frame(P, 'k2', 'socket1', 0.4, 0.2); frame(P, 'k3', 'socket1', 0.6, 1.6);
    expect(placement(P)).toEqual(['Р1 k2 0,2 m < 0,3 m', 'Р1 k3 1,6 m > 1,5 m']);
  });

  it('report a ключ above 1 m as Р2, and pass a ключ + гнездо at 1 m', () => {
    const P = room();
    frame(P, 'k1', 'switch1', 0.2, 1.1); frame(P, 'k2', 'switchSocket', 0.4, 1.0); frame(P, 'k3', 'switch2', 0.6, 0.9);
    expect(placement(P)).toEqual(['Р2 k1 1,1 m > 1 m']);
  });

  it('report Р6 outside 40–120 cm only with the profile „Достъпна среда“ on', () => {
    const P = room();
    frame(P, 'k1', 'socket1', 0.2, 0.3); frame(P, 'k2', 'switch1', 0.4, 1.0); frame(P, 'k3', 'socket2', 0.6, 0.4);
    expect(P.settings.accessible).toBe(false);
    expect(placement(P)).toEqual([]);
    P.settings.accessible = true;
    expect(placement(P)).toEqual(['Р6 k1 0,3 m < 0,4 m']);
  });

  it('report Р4 for a Стая with fewer гнезда than its area and Вид ask, for the Стая', () => {
    // 12 m²: 3 гнезда in a жилищна Стая or one without a Вид, 6 in a кухня, 2 in a коридор
    const P = room('living');
    frame(P, 'k1', 'socket2', 0.2, 0.3); frame(P, 'k2', 'switch1', 0.4, 1.0);
    expect(validate(P).filter((f) => f.check === 'Р4')).toEqual([{ check: 'Р4', sel: { kind: 'room', id: 'r1' }, name: 'Стая Хол', detail: '2 < 3 (12 m² / 4 m²)' }]);
    P.layout.rooms[0]!.kind = null;
    expect(placement(P)).toEqual(['Р4 r1 2 < 3 (12 m² / 4 m²)']);
    P.layout.rooms[0]!.kind = 'kitchen';
    expect(placement(P)).toEqual(['Р4 r1 2 < 6 (12 m² / 2 m²)']);
    P.layout.rooms[0]!.kind = 'corridor';
    expect(placement(P)).toEqual([]);
    P.layout.rooms[0]!.kind = 'bathroom';
    expect(placement(P)).toEqual([]);
  });

  it('take the area of the Стая from the layout when it has one, and count only the гнезда in the Стая', () => {
    const P = room('living');
    P.layout.rooms[0]!.area = 7.5;
    frame(P, 'k1', 'socket1', 0.2, 0.3);
    P.devices.push({ id: 'k2', name: 'k2', wallId: 'w1', t: 0.4, side: -1, z: 0.3, type: 'frame', ...frameFromTemplate('socket2', null) });
    expect(placement(P)).toEqual(['Р4 r1 1 < 2 (7,5 m² / 4 m²)']);
  });

  it('do not take a LAN розетка for a контакт: Р1, Р4 and Р5 are the same with it and without it', () => {
    const P = room('living');
    P.layout.furniture.push({ name: 'Мивка', x: 1, y: 0.35, w: 0.8, d: 0.6, h: 0.9 });
    frame(P, 'k1', 'socket1', 0.4, 1.6); frame(P, 'k2', 'switch1', 0.3, 1.0);
    const before = placement(P);
    expect(before.map((f) => f.slice(0, 5))).toEqual(['Р1 k1', 'Р5 k1', 'Р4 r1']);
    P.devices.push({ id: 'k3', name: 'k3', wallId: 'w1', t: 0.3, side: 1, z: 0.1, type: 'frame', slots: 2, ip: 'IP20', orient: 'h', modules: [] });
    expect(placement(withLan(P))).toEqual(before);
  });

  it('report a контакт nearer a мивка or котлон than the Праг Р5, by the face of the wall', () => {
    const P = room('kitchen');
    P.layout.rooms[0]!.area = 2; // enough гнезда for Р4
    P.layout.furniture.push({ name: 'Мивка', x: 1, y: 0.35, w: 0.8, d: 0.6, h: 0.9 }, { name: 'Шкаф', x: 3, y: 0.35, w: 0.8, d: 0.6, h: 0.9 });
    frame(P, 'k1', 'socket1', 0.4, 1.1); // 1,6 m: 0,2 m from the мивка
    frame(P, 'k2', 'socket1', 0.75, 1.1); // 3 m: by the шкаф
    frame(P, 'k3', 'switch1', 0.3, 1.0);
    expect(placement(P)).toEqual(['Р5 k1 0,2 m < 0,6 m (Мивка)']);
    P.settings.wetDistance = 0.15;
    expect(placement(P)).toEqual([]);
  });

  it('report a ключ by a door on the side of the hinges as Р3', () => {
    // a 0,8 m door at 2–2,8 m on the 4 m wall: the hinges by the nearer end (4 m), the handle at 2 m
    const P = room();
    P.layout.doors.push({ id: 'o1', wallId: 'w1', t: 0.6, w: 0.8, h: 2, kind: 'door', z: 0 });
    frame(P, 'k1', 'switch1', 0.75, 1.0); // 3 m: on the side of the hinges
    frame(P, 'k2', 'socket2', 0.8, 0.3);
    expect(placement(P)).toEqual(['Р3 k1 0,2 m от вратата, откъм пантите']);
    const move = (t: number) => { P.devices[1] = { ...P.devices[1]!, t } as Device; };
    move(0.45); // 1,8 m: on the side of the handle
    expect(placement(P)).toEqual([]);
    move(0.975); // 3,9 m: more than 1 m from the door
    expect(placement(P)).toEqual([]);
  });

  it('leave the windows out of Р3, however high', () => {
    const P = room();
    P.layout.doors.push({ id: 'o1', wallId: 'w1', t: 0.6, w: 0.8, h: 2.2, kind: 'window', z: 0.1 });
    frame(P, 'k1', 'switch1', 0.75, 1.0); // 3 m: on the side of the „hinges“ of the window
    expect(placement(P)).toEqual([]);
    P.layout.doors[0]!.kind = 'door';
    expect(placement(P)).toEqual(['Р3 k1 0,2 m от вратата, откъм пантите']);
  });
});

describe('В9: Уред над 2 kW на отделна Верига', () => {
  /** Табло t: V feeds the Извод И1 with a Бойлер (3 kW), V2 the Рамка К1 with two гнезда, a Пералня (2,2 kW) on the first. */
  function flat(): Project {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), { ...dev('i1', 'outlet', 'И1'), appliance: 'u1' } as Device, dev('k1', 'frame', 'К1'));
    const k = P.devices[2]!;
    if (k.type === 'frame') { k.modules = [{ kind: 'socket', size: 1, socket: 'schuko', appliance: 'u2' }, { kind: 'socket', size: 1, socket: 'schuko' }]; k.slots = 2; }
    P.appliances.push({ id: 'u1', name: 'Бойлер', template: 'boiler', power: 3000 }, { id: 'u2', name: 'Пералня', template: 'washer', power: 2200 });
    link(P, 'c1', 't', 'i1', 'V'); link(P, 'c2', 't', 'k1', 'V2');
    return P;
  }
  const v9 = (P: Project) => validate(P).filter((f) => f.check === 'В9');

  it('passes for a Уред alone on its Верига', () => {
    const P = flat(); const k = P.devices[2]!; if (k.type === 'frame') k.modules.pop();
    expect(v9(P)).toEqual([]);
  });

  it('warns for a Уред over 2 kW that shares its Верига with another consumer, on its Крайна точка', () => {
    const P = flat(); P.devices.push(dev('l1', 'light', 'Л1')); link(P, 'c3', 'i1', 'l1', 'V');
    expect(v9(P)).toEqual([
      { check: 'В9', sel: { kind: 'device', id: 'i1' }, name: 'Извод за кабел И1', detail: 'Бойлер 3,0 kW > 2 kW, а на Веригата има и Л1' },
      { check: 'В9', sel: { kind: 'device', id: 'k1' }, name: 'Рамка К1', detail: 'Пералня 2,2 kW > 2 kW, а на Веригата има и гнездо 2 на Рамка К1' },
    ]);
  });

  it('reaches a Извод за кабел with a Cable as a Рамка: no Л1, Л14 or Л15, and an empty Извод does not count for В9', () => {
    const P = flat(); P.devices.push(dev('i2', 'outlet', 'И2')); link(P, 'c3', 'i1', 'i2', 'V');
    expect(validate(P).filter((f) => ['Л1', 'Л15'].includes(f.check) || f.sel?.id === 'i1')).toEqual([]);
    expect(found(P)).toEqual(['Л14 c3', 'В9 Рамка К1', 'Л20 Рамка К1', 'Л18 Извод за кабел И2']);
  });

  it('gives one finding for a Рамка with two big Уреди, naming both', () => {
    const P = flat(); const k = P.devices[2]!;
    P.appliances.push({ id: 'u3', name: 'Пералня 2', template: 'washer', power: 2500 });
    if (k.type === 'frame' && k.modules[1]!.kind === 'socket') k.modules[1]!.appliance = 'u3';
    expect(v9(P)).toEqual([
      { check: 'В9', sel: { kind: 'device', id: 'k1' }, name: 'Рамка К1', detail: 'Пералня 2,2 kW, Пералня 2 2,5 kW > 2 kW, а на Веригата има и гнездо 1 на Рамка К1, гнездо 2 на Рамка К1' },
    ]);
  });

  it('warns for a Извод without a Уред (Л18), and for a Уред whose power is not entered (Л19)', () => {
    const P = flat(); P.devices.push(dev('i2', 'outlet', 'И2'));
    P.appliances.push({ id: 'u3', name: 'Подово отопление', template: 'floorHeating', power: 0 });
    P.devices.push({ ...dev('i3', 'outlet', 'И3'), appliance: 'u3' } as Device);
    expect(validate(P).filter((f) => f.check === 'Л18' || f.check === 'Л19')).toEqual([
      { check: 'Л18', sel: { kind: 'device', id: 'i2' }, name: 'Извод за кабел И2' },
      { check: 'Л19', sel: { kind: 'device', id: 'i3' }, name: 'Извод за кабел И3', detail: 'Подово отопление: 0 W (въведи мощността; зоните идват с #114)' },
    ]);
  });

  it('warns for a гнездо under the IP of the template of its Уред (Л20), and passes it at that IP', () => {
    const P = flat(); const k = P.devices[2]!;
    expect(validate(P).filter((f) => f.check === 'Л20')).toEqual([
      { check: 'Л20', sel: { kind: 'device', id: 'k1' }, name: 'Рамка К1', detail: 'Пералня иска IP44, а Рамката е IP20' },
    ]);
    if (k.type === 'frame') k.ip = 'IP44';
    expect(validate(P).filter((f) => f.check === 'Л20')).toEqual([]);
  });

  it('passes for a Уред of 2 kW, and for a Крайна точка without a Верига', () => {
    const P = flat(); P.appliances[1]!.power = 2000; P.devices.push(dev('l1', 'light', 'Л1')); link(P, 'c3', 'i1', 'l1', null);
    P.cables.find((c) => c.id === 'c1')!.circuitId = null;
    expect(v9(P)).toEqual([]);
  });
});

describe('Подтабла и ДТЗ (Л4, В1, В4–В8, В10а–В10г)', () => {
  /**
   * Табло t: Q1 (B16 under the ДТЗ F1) feeds the Рамка К1 on V, and Q2 (B16 under F1) feeds on V2 the подтабло t2.
   * t2: the автомат Q5 (B10) right in the Табло, with V5 to the лампа Л1.
   */
  function sub(): Project {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), dev('k', 'frame', 'К1'), { ...dev('t2', 'panel', 'Т2'), feed: 'V2' } as Device, dev('l', 'light', 'Л1'));
    P.breakers.push({ ...breaker('Q5', 'mcb', null, 't2'), In: 10 });
    P.circuits.push({ id: 'V5', breakerId: 'Q5', name: '', kc: null });
    link(P, 'c1', 't', 'k'); link(P, 'c2', 't', 't2', 'V2'); link(P, 'c3', 't2', 'l', 'V5');
    return P;
  }
  const at = (P: Project, check: string) => validate(P).filter((f) => f.check === check).map((f) => [f.name, f.detail ?? '']);
  const b = (P: Project, id: string) => P.breakers.find((x) => x.id === id)!;
  const panel = (P: Project, id: string) => P.devices.find((d) => d.id === id) as Extract<Device, { type: 'panel' }>;

  it('pass for a подтабло fed from under a ДТЗ 30 mA, with the SPD in the Входно Табло', () => {
    // the lamp Л1 is in no Осветителна група (Л5), which is not looked at here
    expect(validate(sub()).filter((f) => f.check !== 'Л5')).toEqual([]);
  });

  it('find a cycle in the feeding on every Табло in it (Л4)', () => {
    const P = sub(); panel(P, 't').feed = 'V5';
    expect(at(P, 'Л4')).toEqual([['Табло Т1', 'Т1 → Т2 → Т1'], ['Табло Т2', 'Т2 → Т1 → Т2']]);
  });

  it('find a захранващ кабел of the Входно Табло under 6 mm² (В1), and pass it at 6 mm² or not entered', () => {
    const P = sub();
    expect(at(P, 'В1')).toEqual([]);
    panel(P, 't').supplySection = 4;
    expect(validate(P).filter((f) => f.check === 'В1')).toEqual([{ check: 'В1', sel: { kind: 'device', id: 't' }, name: 'Табло Т1', detail: '4 mm² < 6 mm²' }]);
    panel(P, 't').supplySection = 6;
    expect(at(P, 'В1')).toEqual([]);
  });

  it('find контакти and подово отопление without a ДТЗ 30 mA (В4), with the ДТЗ that is too coarse', () => {
    const P = sub();
    b(P, 'Q1').parentId = 'Q0';
    expect(at(P, 'В4')).toEqual([['Верига Q1 Контакти', 'контакти: няма ДТЗ']]);
    b(P, 'F1').idn = 100; b(P, 'Q1').parentId = 'F1';
    expect(at(P, 'В4')).toEqual([['Верига Q1 Контакти', 'контакти: ДТЗ F1 100 mA > 30 mA']]);
    P.devices.push({ ...dev('i', 'outlet', 'И1'), appliance: 'u1' } as Device);
    P.appliances.push({ id: 'u1', name: 'Подово отопление', template: 'floorHeating', power: 1000 });
    link(P, 'c4', 't', 'i', 'V2');
    expect(at(P, 'В4')).toEqual([['Верига Q1 Контакти', 'контакти: ДТЗ F1 100 mA > 30 mA'], ['Верига Q2 Специална', 'подово отопление: ДТЗ F1 100 mA > 30 mA']]);
  });

  it('find lighting without a ДТЗ 30 mA as a Предупреждение (В5), also in a подтабло fed from outside every ДТЗ', () => {
    const P = sub();
    b(P, 'Q2').parentId = 'Q0';
    expect(at(P, 'В5')).toEqual([['Верига Q5 Осветление', 'осветление: няма ДТЗ']]);
    expect(at(P, 'В4')).toEqual([]);
  });

  it('find every Верига with a consumer in the баня without a ДТЗ 30 mA (В5)', () => {
    const P = sub();
    b(P, 'Q2').parentId = 'Q0';
    P.layout.rooms.push({ id: 'r1', name: 'Баня', kind: 'bathroom', bonding: true, pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]] });
    expect(at(P, 'В5')).toEqual([['Верига Q5 Осветление Баня', 'осветление, баня: няма ДТЗ']]);
  });

  it('find a ДТЗ of тип AC (В6) on the Апарат', () => {
    const P = sub(); b(P, 'F1').rcdType = 'AC';
    expect(validate(P).filter((f) => f.check === 'В6')).toEqual([{ check: 'В6', sel: { kind: 'breaker', id: 'F1' }, name: 'Апарат F1', detail: 'тип AC' }]);
  });

  it('find over 25 A of I_B behind one ДТЗ (В7), the подтабло counted through its захранваща Верига', () => {
    const P = sub();
    // К1: 1 гнездо × 9 000 W × 0,6 / 230 V = 23,48 A, and Л1 on t2: 15 W → 0,07 A
    P.settings.socketPower = 9000;
    expect(at(P, 'В7')).toEqual([]);
    // Л1 at 4 000 W: 17,39 A more through V2
    (P.devices.find((d) => d.id === 'l') as PointLamp).power = 4000;
    expect(at(P, 'В7')).toEqual([['Апарат F1', '40,87 A > 25 A']]);
  });

  it('leave out of В7 a ДТЗ over 30 mA, which is not there for people', () => {
    const P = sub(); P.settings.socketPower = 9000;
    (P.devices.find((d) => d.id === 'l') as PointLamp).power = 4000;
    b(P, 'F1').idn = 300;
    expect(at(P, 'В7')).toEqual([]);
  });

  it('name the Табло of a ДТЗ in another one (В4)', () => {
    const P = sub(); b(P, 'F1').idn = 100;
    P.devices.push(dev('k5', 'frame', 'К5')); link(P, 'c5', 't2', 'k5', 'V5');
    expect(at(P, 'В4')).toEqual([['Верига Q1 Контакти', 'контакти: ДТЗ F1 100 mA > 30 mA'], ['Верига Q5 Контакти', 'контакти: ДТЗ F1 (Табло Т1) 100 mA > 30 mA']]);
  });

  it('do not count a LAN розетка as a контакт: В4 and В8 are the same with it and without it', () => {
    const P = sub();
    b(P, 'Q1').parentId = 'Q0'; b(P, 'Q2').parentId = 'Q0';
    P.devices.push({ ...dev('k6', 'frame', 'К6'), modules: [] } as Device); link(P, 'c6', 't2', 'k6', 'V5');
    const k = P.devices.find((d) => d.id === 'k') as Extract<Device, { type: 'frame' }>;
    k.slots = 4; k.modules = Array.from({ length: 4 }, () => ({ kind: 'socket', size: 1, socket: 'schuko' }));
    P.devices.push({ ...structuredClone(k), id: 'k2', name: 'К2' }); link(P, 'c7', 'k', 'k2');
    for (const c of P.cables) if (c.circuitId === 'V') c.section = 1.5;
    expect([at(P, 'В4'), at(P, 'В8')]).toEqual([[['Верига Q1 Контакти', 'контакти: няма ДТЗ']], []]);
    expect([at(withLan(P), 'В4'), at(withLan(P), 'В8')]).toEqual([at(P, 'В4'), []]);
  });

  it('find more контакти on a Верига than NF C 15-100 allows (В8), unless В8 is turned off', () => {
    const P = sub();
    for (let i = 2; i <= 5; i++) { P.devices.push(dev('k' + i, 'frame', 'К' + i)); link(P, 'ck' + i, 'k', 'k' + i); }
    for (const d of P.devices) if (d.type === 'frame') { d.slots = 2; d.modules = [{ kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'socket', size: 1, socket: 'schuko' }]; }
    expect(at(P, 'В8')).toEqual([]);
    for (const c of P.cables) if (c.circuitId === 'V') c.section = 1.5;
    expect(at(P, 'В8')).toEqual([['Верига Q1 Контакти', '10 > 8 на 1,5 mm²']]);
    // the setting „В8 по NF C 15-100“ and the list of Предупреждения turn off the same В8, once
    setWarningOff(P, 'В8', true); setWarningOff(P, 'В8', true);
    expect(P.settings.disabledWarnings).toEqual(['В8']);
    expect(checkReport(P).warnings.filter((w) => w.check.id === 'В8')).toEqual([]);
    setWarningOff(P, 'В8', false);
    expect(checkReport(P).warnings.map((w) => w.check.id)).toContain('В8');
  });

  it('find a Входно Табло without a SPD (В10в), but not a подтабло', () => {
    const P = sub(); P.breakers = P.breakers.filter((x) => x.id !== 'F9');
    expect(at(P, 'В10в')).toEqual([['Табло Т1', 'няма SPD']]);
  });

  it('find a подтабло whose захранващ автомат is not over every автомат in it (В10г), apart from the ДТЗ (В10б)', () => {
    const P = sub(); b(P, 'Q5').In = 16;
    expect(at(P, 'В10г')).toEqual([['Табло Т2', 'Q2 (Табло Т1) 16 A ≤ Q5 16 A']]);
    expect(at(P, 'В10б')).toEqual([]);
  });

  it('find a ДТЗ under one that is not S with 3 × its I_Δn (В10б), and pass it under a 100 mA S', () => {
    const P = sub();
    P.breakers.push(breaker('F5', 'rcd', null, 't2')); b(P, 'Q5').parentId = 'F5';
    expect(validate(P).filter((f) => f.check === 'В10б')).toEqual([{ check: 'В10б', sel: { kind: 'breaker', id: 'F5' }, name: 'Апарат F5', detail: 'над нея F1 (Табло Т1) 30 mA, обикновена: нужна е S с I_Δn ≥ 90 mA' }]);
    b(P, 'F1').idn = 300;
    expect(at(P, 'В10б')).toEqual([['Апарат F5', 'над нея F1 (Табло Т1) 300 mA, обикновена: нужна е S с I_Δn ≥ 90 mA']]);
    b(P, 'F1').rcdDelay = 'S'; b(P, 'F1').idn = 60;
    expect(at(P, 'В10б')).toEqual([['Апарат F5', 'над нея F1 (Табло Т1) 60 mA, S: нужна е S с I_Δn ≥ 90 mA']]);
    b(P, 'F1').idn = 100;
    expect(at(P, 'В10б')).toEqual([]);
  });

  /** Табло t feeds Л1 at x = 5 on V (B10) and Л2 at (5, y) on V2 (B16), both 3 × 1,5 mm², D = 8,5 mm. */
  function twoRuns(y: number): Project {
    const P = emptyProject();
    P.devices.push(dev('t', 'panel', 'Т1'), { ...dev('l1', 'light', 'Л1'), x: 5 } as Device, { ...dev('l2', 'light', 'Л2'), x: 5, y } as Device);
    link(P, 'c1', 't', 'l1', 'V'); link(P, 'c2', 't', 'l2', 'V2');
    for (const c of P.cables) c.section = 1.5;
    b(P, 'Q1').In = 10;
    return P;
  }

  it('find Вериги in a common трасе whose автомат is over k × I_Z (В10а): a gap under 2 × D', () => {
    // 2 cm apart at the far end: under D + 2D = 25,5 mm all the way
    // 1,5 mm² in a тръба в мазилка: I_Z 16,5 A (B2); two Вериги: k = 0,8
    expect(at(twoRuns(0.02), 'В10а')).toEqual([['Верига Q2 Осветление', '2 Вериги в общо трасе: I_n 16 A > 0,8 × 16,5 A = 13,2 A']]);
    expect(at(twoRuns(2), 'В10а')).toEqual([]);
  });

  it('take the outer diameter of a Кабел set by hand (В10а)', () => {
    // 5 cm apart at the far end: under 25,5 mm for the first 2,5 m. 50 cm apart: for 0,26 m only, but with D = 20 mm (60 mm) for 0,6 m
    const P = twoRuns(0.05);
    expect(at(P, 'В10а')).toEqual([['Верига Q2 Осветление', '2 Вериги в общо трасе: I_n 16 A > 0,8 × 16,5 A = 13,2 A']]);
    const far = twoRuns(0.5);
    expect(at(far, 'В10а')).toEqual([]);
    for (const c of far.cables) c.outerDia = 20;
    expect(at(far, 'В10а')).toEqual([['Верига Q2 Осветление', '2 Вериги в общо трасе: I_n 16 A > 0,8 × 16,5 A = 13,2 A']]);
  });

  /** Табло t feeds Л1 at x = 5 on V (B10) and, on V2 (B16), Л2 at (5, 3) along c1 for `along` m first, then away. */
  function partway(along: number): Project {
    const P = twoRuns(3);
    P.cables[1]!.points.splice(1, 0, { kind: 'ceiling', x: along, y: 0.01 });
    return P;
  }

  it('count a common трасе from 0,35 m without a break (В10а)', () => {
    expect(at(partway(0.5), 'В10а')).toEqual([['Верига Q2 Осветление', '2 Вериги в общо трасе: I_n 16 A > 0,8 × 16,5 A = 13,2 A']]);
    expect(at(partway(0.25), 'В10а')).toEqual([]);
  });

  it('not count a Кабел crossing another at an angle (В10а)', () => {
    // c2 crosses c1 at x = 2,5 at about 31°: near it for some 10 cm only
    const P = twoRuns(3);
    P.cables[1]!.points.splice(1, 0, { kind: 'ceiling', x: 2, y: -0.3 }, { kind: 'ceiling', x: 3, y: 0.3 });
    expect(at(P, 'В10а')).toEqual([]);
  });

  it('count only one continuous stretch of 0,35 m in a common трасе, not several short crossings (В10а)', () => {
    const P = emptyProject();
    // Каб c1 runs straight to Л1 at x = 5; c2 zigzags across it ten times, under 0,2 m each, to Л2 far away
    const zig = Array.from({ length: 10 }, (_, i) => ({ kind: 'ceiling' as const, x: 0.5 * (i + 1), y: i % 2 ? -0.08 : 0.08 }));
    P.devices.push(dev('t', 'panel', 'Т1'), { ...dev('l1', 'light', 'Л1'), x: 5 } as Device, { ...dev('l2', 'light', 'Л2'), x: 5, y: 3 } as Device);
    link(P, 'c1', 't', 'l1', 'V'); link(P, 'c2', 't', 'l2', 'V2');
    P.cables[1]!.points.splice(1, 0, ...zig);
    for (const c of P.cables) c.section = 1.5;
    expect(at(P, 'В10а')).toEqual([]);
  });
});
