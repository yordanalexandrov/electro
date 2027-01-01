import { describe, expect, it } from 'vitest';
import { emptyProject, readProject, type Project } from './index.ts';
import { boardTree, canHaveChild, moveTargets, moveUnder, plus, remove, removePanel, setBreakerKind, setFeed } from './boards.ts';

/** A Project with the Табло T and a кутия B, joined by a Cable c1, and the кутия by c2 to a lamp. */
function project(): Project {
  const P = emptyProject();
  P.devices.push(
    { id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null },
    { id: 'B', type: 'box', name: 'РК1', wallId: null, x: 1, y: 0, z: null },
    { id: 'L', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 0, z: null, power: 15, ip: 'IP20', group: null },
  );
  const cable = (id: string, a: string, b: string) => ({ id, name: id, kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '', circuitId: null, points: [{ kind: 'device' as const, deviceId: a }, { kind: 'device' as const, deviceId: b }] });
  P.cables.push(cable('c1', 'T', 'B'), cable('c2', 'B', 'L'));
  return P;
}
/** The tree as lines: indent, then the kind or the Верига. */
const lines = (P: Project) => boardTree(P, 'T').map((n) => '  '.repeat(n.depth) + (n.kind === 'breaker' ? `${n.breaker.name} ${n.breaker.kind}` : `Верига ${n.circuit.id}`));
/** The document still passes the schema. */
const valid = (P: Project) => { const r = readProject(JSON.parse(JSON.stringify(P))); if (!r.ok) throw new Error(JSON.stringify(r.errors)); };

/** главен прекъсвач → ДТЗ → автомат → Верига, all made with „+“. */
function built() {
  const P = project();
  const main = plus(P, { kind: 'panel', id: 'T' })!;
  const rcd = plus(P, { kind: 'breaker', id: main.id })!;
  const mcb = plus(P, { kind: 'breaker', id: rcd.id })!;
  const circuit = plus(P, { kind: 'breaker', id: mcb.id })!;
  return { P, main, rcd, mcb, circuit };
}

describe('the tree of a Табло, edited with „+“', () => {
  it('goes главен прекъсвач → ДТЗ → автомат → Верига', () => {
    const { P } = built();
    expect(lines(P)).toEqual(['Q1 main', '  F1 rcd', '    Q2 mcb', '      Верига ' + P.circuits[0]!.id]);
    valid(P);
  });

  it('puts nothing under an SPD', () => {
    const { P, main } = built();
    const spd = plus(P, { kind: 'breaker', id: main.id })!;
    expect(setBreakerKind(P, spd.id, 'spd')).toBe(true);
    expect(canHaveChild(P, { kind: 'breaker', id: spd.id })).toBe(false);
    expect(plus(P, { kind: 'breaker', id: spd.id })).toBeNull();
    valid(P);
  });
});

describe('one Верига per автомат', () => {
  it('„+“ adds no second Верига to an автомат that has one, so its номер stays its own', () => {
    const { P, mcb } = built();
    expect(canHaveChild(P, { kind: 'breaker', id: mcb.id })).toBe(false);
    expect(plus(P, { kind: 'breaker', id: mcb.id })).toBeNull();
  });
});

describe('the kind of an Апарат', () => {
  it('gives it the width of its kind: an автомат 1 DIN модул, the rest 2', () => {
    const { P, main } = built();
    const b = plus(P, { kind: 'breaker', id: main.id }) as { id: string; width: number };
    expect(b.width).toBe(2);
    setBreakerKind(P, b.id, 'mcb');
    expect(b.width).toBe(1);
  });

  it('does not change to one that cannot hold what is under it', () => {
    const { P, rcd, mcb } = built();
    expect(setBreakerKind(P, rcd.id, 'mcb')).toBe(false); // an автомат under it
    expect(setBreakerKind(P, mcb.id, 'rcd')).toBe(false); // a Верига on it
    expect(setBreakerKind(P, mcb.id, 'rcbo')).toBe(true);
    valid(P);
  });

  it('drops the Нерешени стойности of the fields the new kind does not have', () => {
    const { P, main } = built();
    const b = plus(P, { kind: 'breaker', id: main.id }) as Project['breakers'][number];
    setBreakerKind(P, b.id, 'rcbo');
    b.unresolved = { In: { options: [10, 16], note: '' }, curve: { options: ['B', 'C'], note: '' }, idn: { options: [], note: '' } };
    setBreakerKind(P, b.id, 'mcb');
    expect(b.unresolved).toEqual({ In: { options: [10, 16], note: '' }, curve: { options: ['B', 'C'], note: '' } });
    setBreakerKind(P, b.id, 'rcd');
    expect(b.unresolved).toEqual({ In: { options: [10, 16], note: '' } });
    setBreakerKind(P, b.id, 'spd');
    expect(b).not.toHaveProperty('unresolved');
  });
});

describe('„↳“ moves', () => {
  it('an Апарат under another Апарат of its Табло that takes Апарати, not into its own branch', () => {
    const { P, main, rcd, mcb } = built();
    const ids = (t: ReturnType<typeof moveTargets>) => t.map((x) => x.id);
    expect(ids(moveTargets(P, { kind: 'breaker', id: mcb.id }))).toEqual([null, main.id, rcd.id]);
    expect(ids(moveTargets(P, { kind: 'breaker', id: rcd.id }))).toEqual([null, main.id]);
    moveUnder(P, { kind: 'breaker', id: mcb.id }, main.id);
    expect(lines(P)).toEqual(['Q1 main', '  F1 rcd', '  Q2 mcb', '    Верига ' + P.circuits[0]!.id]);
    valid(P);
  });

  it('a Верига only onto an автомат or RCBO of its own Табло', () => {
    const { P, circuit } = built();
    P.devices.push({ id: 'T2', type: 'panel', name: 'Т2', wallId: null, x: 3, y: 0, z: null });
    const m2 = plus(P, { kind: 'panel', id: 'T2' })!, r2 = plus(P, { kind: 'breaker', id: m2.id })!; plus(P, { kind: 'breaker', id: r2.id });
    expect(moveTargets(P, { kind: 'circuit', id: circuit.id }).every((t) => t.breaker?.panelId === 'T')).toBe(true);
  });

  it('a Верига onto another автомат or RCBO', () => {
    const { P, rcd, mcb, circuit } = built();
    const other = plus(P, { kind: 'breaker', id: rcd.id })!;
    expect(moveTargets(P, { kind: 'circuit', id: circuit.id }).map((x) => x.id)).toEqual([mcb.id, other.id]);
    moveUnder(P, { kind: 'circuit', id: circuit.id }, other.id);
    expect(P.circuits[0]!.breakerId).toBe(other.id);
    valid(P);
  });
});

describe('„✕“', () => {
  it('deletes an Апарат with all under it and leaves its Cables without a Верига', () => {
    const { P, rcd, circuit } = built();
    P.cables.forEach((c) => { c.circuitId = circuit.id; });
    remove(P, { kind: 'breaker', id: rcd.id });
    expect(lines(P)).toEqual(['Q1 main']);
    expect(P.circuits).toEqual([]);
    expect(P.cables.map((c) => c.circuitId)).toEqual([null, null]);
    valid(P);
  });

  it('deletes a Верига and leaves its Cables without one', () => {
    const { P, circuit } = built();
    P.cables[0]!.circuitId = circuit.id;
    remove(P, { kind: 'circuit', id: circuit.id });
    expect(P.circuits).toEqual([]);
    expect(P.cables[0]!.circuitId).toBeNull();
    valid(P);
  });

  it('on a Табло takes its Апарати and Вериги with it', () => {
    const { P, circuit } = built();
    P.cables[1]!.circuitId = circuit.id;
    P.devices = P.devices.filter((d) => d.id !== 'T');
    removePanel(P, 'T');
    expect([P.breakers, P.circuits, P.cables[1]!.circuitId]).toEqual([[], [], null]);
  });

  it('on the захранваща Верига of a подтабло makes it a Входно Табло', () => {
    const { P, rcd, circuit } = built();
    P.devices.push({ id: 'T2', type: 'panel', name: 'Т2', wallId: null, x: 3, y: 0, z: null, feed: circuit.id });
    remove(P, { kind: 'breaker', id: rcd.id });
    expect(P.devices.find((d) => d.id === 'T2')).not.toHaveProperty('feed');
    valid(P);
  });
});

describe('the захранване of a Табло', () => {
  it('drops the захранващ кабел when the Табло becomes a подтабло, so it does not come back without a feed', () => {
    const { P, circuit } = built();
    P.devices.push({ id: 'T2', type: 'panel', name: 'Т2', wallId: null, x: 3, y: 0, z: null, supplyLength: 12, supplySection: 4 });
    setFeed(P, 'T2', circuit.id);
    expect(P.devices.find((d) => d.id === 'T2')).toMatchObject({ feed: circuit.id });
    setFeed(P, 'T2', null);
    const t2 = P.devices.find((d) => d.id === 'T2')!;
    expect(['feed', 'supplyLength', 'supplySection'].filter((k) => k in t2)).toEqual([]);
    valid(P);
  });
});
