import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from './index.ts';
import { frameFromTemplate } from './frames.ts';
import { addGroup, controlOf, groupKeys, groupLabel, groupMembers, linkMember, pruneGroups, removeGroup, type KeyRef } from './lighting.ts';

/** A lamp, or a Рамка with a ключ of 1 or 2 Клавиша, at (x, 0.5). */
function dev(id: string, type: 'light' | 'switch1' | 'switch2', x = 0): Device {
  const at = { id, name: id, wallId: null, x, y: 0.5, z: null };
  if (type === 'light') return { ...at, type, kind: 'pendant', power: 15, ip: 'IP20', group: null };
  return { ...at, z: 1, type: 'frame', ...frameFromTemplate(type, null) };
}
const key = (frameId: string, k = 0): KeyRef => ({ frameId, module: 0, key: k });
/** Lamps L1–L3 and the ключове S1, S2, S3 with one Клавиш and D with two. */
function flat(): Project {
  const P = emptyProject();
  P.devices.push(dev('L1', 'light', 1), dev('L2', 'light', 2), dev('L3', 'light', 3), dev('S1', 'switch1'), dev('S2', 'switch1'), dev('S3', 'switch1'), dev('D', 'switch2'));
  return P;
}
const lampGroup = (P: Project, id: string) => { const d = P.devices.find((x) => x.id === id); return d?.type === 'light' ? d.group : undefined; };

describe('Свързване на Клавиш с лампи', () => {
  it('a Клавиш without a група makes a new one at its first lamp', () => {
    const P = flat();
    expect(linkMember(P, key('S1'), 'L1')).toBe('created');
    expect(P.groups).toEqual([{ id: expect.any(String), name: 'Група 1', color: expect.any(String) }]);
    const g = P.groups[0]!.id;
    expect(lampGroup(P, 'L1')).toBe(g);
    expect(groupKeys(P, g).map((k) => k.frame.id)).toEqual(['S1']);
  });

  it('the next lamp goes into the група of the Клавиш', () => {
    const P = flat();
    linkMember(P, key('S1'), 'L1');
    expect(linkMember(P, key('S1'), 'L2')).toBe('added');
    expect(groupMembers(P, P.groups[0]!.id).map((d) => d.id)).toEqual(['L1', 'L2']);
  });

  it('a Извод за кабел of a small Уред goes into the група like a lamp', () => {
    const P = flat();
    P.devices.push({ id: 'I', name: 'И1', type: 'outlet', wallId: null, x: 4, y: 0.5, z: null, ip: 'IP20', group: null });
    linkMember(P, key('S1'), 'L1');
    expect(linkMember(P, key('S1'), 'I')).toBe('added');
    expect(groupMembers(P, P.groups[0]!.id).map((d) => d.id)).toEqual(['L1', 'I']);
  });

  it('a second click takes the lamp out of the група', () => {
    const P = flat();
    linkMember(P, key('S1'), 'L1'); linkMember(P, key('S1'), 'L2');
    expect(linkMember(P, key('S1'), 'L1')).toBe('removed');
    expect(lampGroup(P, 'L1')).toBeNull();
    expect(groupMembers(P, P.groups[0]!.id).map((d) => d.id)).toEqual(['L2']);
  });

  it('a lamp of another група moves to the new one, and a група left with nothing goes', () => {
    const P = flat();
    linkMember(P, key('S1'), 'L1');
    const first = P.groups[0]!.id;
    // S1 keeps its група, so it stays even without lamps
    expect(linkMember(P, key('S2'), 'L1')).toBe('created');
    expect(lampGroup(P, 'L1')).not.toBe(first);
    expect(P.groups.map((g) => g.id)).toContain(first);
    // with its Клавиш gone, the empty група goes too
    P.devices = P.devices.filter((d) => d.id !== 'S1');
    pruneGroups(P);
    expect(P.groups.map((g) => g.id)).not.toContain(first);
  });

  it('a new група takes an id no object has, and its number in the name', () => {
    const P = flat();
    P.devices[0]!.id = 'g1';
    const g = addGroup(P);
    expect(g).toMatchObject({ id: 'g2', name: 'Група 2' });
    expect(addGroup(P)).toMatchObject({ id: 'g3', name: 'Група 3' });
  });

  it('a група reads „Група …“ with its name, once', () => {
    expect(['Хол', 'Група 1', '', 'Групата'].map((name) => groupLabel({ id: 'g', name }))).toEqual(['Група Хол', 'Група 1', 'Група без име', 'Група Групата']);
  });

  it('a deleted група leaves its lamps and Клавиши in none', () => {
    const P = flat();
    linkMember(P, key('S1'), 'L1');
    removeGroup(P, P.groups[0]!.id);
    expect(P.groups).toEqual([]);
    expect(lampGroup(P, 'L1')).toBeNull();
    expect(groupKeys(P, 'x')).toEqual([]);
  });
});

describe('Вид на управлението', () => {
  /** One група of L1 with the Клавиши `keys`. */
  function group(keys: KeyRef[]): Project {
    const P = flat();
    linkMember(P, keys[0]!, 'L1');
    const g = P.groups[0]!.id;
    for (const k of keys.slice(1)) { const f = P.devices.find((d) => d.id === k.frameId); if (f?.type === 'frame' && f.modules[0]!.kind === 'switch') f.modules[0]!.keys[k.key]!.group = g; }
    return P;
  }
  const control = (P: Project) => controlOf(P, P.groups[0]!);

  it('is обикновено with one Клавиш', () => {
    const c = control(group([key('S1')]));
    expect(c.value.label).toBe('обикновен ключ');
    expect(c.derivation.calc).toBe('1 място (S1), ключ с 1 Клавиш → обикновен ключ');
  });

  it('is сериен with a Клавиш of a двуклавишен ключ', () => {
    expect(control(group([key('D', 1)])).value.label).toBe('сериен ключ');
  });

  it('is девиаторно with two Клавиша in different places', () => {
    expect(control(group([key('S1'), key('S2')])).value.label).toBe('2 девиатора');
  });

  it('has 2 девиатора and 1 кръстат with three Клавиша in different places, and says why', () => {
    const c = control(group([key('S1'), key('S2'), key('S3')]));
    expect(c.value).toMatchObject({ kind: 'deviator', deviators: 2, crosses: 1, label: '2 девиатора, 1 кръстат' });
    expect(c.derivation.calc).toBe('3 места (S1, S2, S3) → 2 девиатора, 3 − 2 = 1 кръстат');
    expect(c.derivation.inputs.map((i) => i.name)).toEqual(['S1 · Клавиш 1', 'S2 · Клавиш 1', 'S3 · Клавиш 1']);
  });

  it('has n − 2 кръстати with more places', () => {
    const c = control(group([key('S1'), key('S2'), key('S3'), key('D')]));
    expect(c.value.label).toBe('2 девиатора, 2 кръстати');
    expect(c.derivation.calc).toBe('4 места (S1, S2, S3, D) → 2 девиатора, 4 − 2 = 2 кръстати');
  });

  it('counts the two Клавиша of one ключ in one група as one Клавиш: обикновен, not сериен (and Л21)', () => {
    expect(control(group([key('D', 0), key('D', 1)])).value.label).toBe('обикновен ключ');
  });

  it('is none without a Клавиш', () => {
    const P = group([key('S1')]);
    P.devices = P.devices.filter((d) => d.id !== 'S1');
    expect(control(P).value).toMatchObject({ kind: 'none', label: 'без управление' });
  });
});
