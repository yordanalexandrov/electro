import { describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Module, type Project } from './index.ts';
import { groupColour } from './lighting.ts';
import { inPoly } from './util.ts';
import { describeScene, freshViz, LAMP_LIMIT, lampsNote, lookOf, pressed, pressedAll, type Block, type Press, type VizScene, type VizState } from './visualization.ts';

/** A wall W1 of 4 m along y = 0, 20 cm thick, in a flat 2,6 m high. */
function flat(): Project {
  const P = emptyProject();
  P.layout.H = 2.6;
  P.layout.walls.push({ id: 'W1', name: 'W1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.2, material: 'brick' });
  return P;
}
const scene = (P: Project): VizScene => describeScene(P, freshViz('model'));
/** What stands at the point (x, y) of the plan, `z` m over the floor. */
const at = (s: VizScene, x: number, y: number, z: number): Block['of'][] => s.blocks.filter((b) => {
  const dx = x - b.x, dy = y - b.y, c = Math.cos(b.a), n = Math.sin(b.a);
  return Math.abs(dx * c + dy * n) <= b.w / 2 && Math.abs(dy * c - dx * n) <= b.d / 2 && z >= b.z0 && z <= b.z1;
}).map((b) => b.of);

describe('Визуализация: „Бял макет“', () => {
  it('leaves a врата an open passage under its lintel', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    const s = scene(P);
    expect(at(s, 1, 0, 1)).toEqual([]);
    expect(at(s, 1, 0, 2.3)).toEqual(['wall']);
    expect(at(s, 2, 0, 1)).toEqual(['wall']);
  });

  it('puts glass in a прозорец, over the wall under it', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    const s = scene(P);
    expect(at(s, 2.8, 0, 1.6)).toEqual(['glass']);
    expect(at(s, 3, 0, 0.5)).toEqual(['wall']);
    expect(at(s, 3, 0, 2.4)).toEqual(['wall']);
    // the frame goes round it
    expect(at(s, 2.42, 0, 1.6)).toContain('frame');
  });

  it('shows Греди, Колони and walls of every Материал in one finish', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.12, material: 'concrete' }, { id: 'W3', name: 'W3', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.1, material: 'drywall' });
    P.beams.push({ id: 'b', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 });
    P.columns.push({ id: 'k', name: 'К1', x: 2, y: 1, w: 0.3, d: 0.3, a: 0 });
    const s = scene(P);
    // the Греда hangs from the ceiling, the Колона goes from the floor up
    expect([at(s, 2, 2, 2.4), at(s, 2, 2, 2.2)]).toEqual([['beam'], []]);
    expect([at(s, 2, 1, 0.1), at(s, 2, 1, 2.5)]).toEqual([['column'], ['column']]);
    expect(new Set(s.blocks.map((b) => b.finish)).size).toBe(1);
  });

  it('puts мебели as boxes of their size where they are, turned as they are', () => {
    const P = flat();
    // a диван 2 × 0,8 m turned by 90°: it is long along y
    P.layout.furniture.push({ name: 'Диван', x: 2, y: 2, w: 2, d: 0.8, h: 0.7, a: Math.PI / 2 });
    const s = scene(P);
    expect(at(s, 2, 2.9, 0.6)).toEqual(['furniture']);
    expect(at(s, 2.9, 2, 0.6)).toEqual([]);
    expect(at(s, 2, 2, 0.8)).toEqual([]);
  });

  it('has a floor of one finish in every Стая, and in the passages between them', () => {
    const P = flat();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 }, { id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 });
    // the Стаи end at the faces of the wall, as Sweet Home 3D has them
    P.layout.rooms.push(
      { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] },
      { id: 'r2', name: 'Баня', kind: 'bathroom', bonding: false, pts: [[0, -3], [4, -3], [4, -0.1], [0, -0.1]] },
    );
    const s = scene(P), floor = (x: number, y: number) => s.floors.some((f) => inPoly(f.pts, x, y));
    expect([floor(2, 1), floor(2, -1), floor(1, 0), floor(3, 0), floor(2, 5)]).toEqual([true, true, true, false, false]);
    expect(new Set(s.floors.map((f) => f.finish)).size).toBe(1);
  });

  it('says how big the flat is, for the view to take it all in', () => {
    const P = flat();
    P.layout.walls.push({ id: 'W2', name: 'W2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.2, material: 'brick' });
    expect(scene(P).size).toMatchObject({ minx: 0, miny: 0, maxx: 4, maxy: 3, H: 2.6 });
  });

  it('is empty for an empty Проект, with a size to look at', () => {
    const s = scene(emptyProject());
    expect([s.blocks, s.floors]).toEqual([[], []]);
    expect(s.size.maxx).toBeGreaterThan(s.size.minx);
  });

  it('leaves the Проект as it was', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 }, { id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    P.devices.push({ id: 'f', name: 'Кл1', type: 'frame', wallId: 'W1', t: 0.5, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: null }] }] }, { id: 'l', name: 'Л1', type: 'light', wallId: null, x: 2, y: 1, z: null, power: 10, ip: 'IP20', group: null });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3]], h: 2.35, insulation: false });
    const before = structuredClone(P);
    scene(P);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: инсталацията и таваните', () => {
  const lamp = (x: number, y: number): Device => ({ id: 'l', name: 'Л1', type: 'light', wallId: null, x, y, z: null, power: 10, ip: 'IP20', group: null });

  it('hangs a лампа from the slab, and under an Окачен таван from it', () => {
    const P = flat();
    P.devices.push({ ...lamp(1, 1), id: 'l1' }, { ...lamp(3, 1), id: 'l2' });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
    const s = scene(P), [free, under] = s.lamps;
    expect([free!.id, free!.x, free!.y, under!.id, under!.x, under!.y]).toEqual(['l1', 1, 1, 'l2', 3, 1]);
    // the cord goes up to what it hangs from, and no further
    expect([at(s, 1, 1, 2.59), at(s, 3, 1, 2.34), at(s, 3, 1, 2.36)]).toEqual([['lamp'], ['lamp'], []]);
    expect(under!.z).toBeCloseTo(free!.z - 0.25);
    expect(under!.z).toBeLessThan(2.35);
  });

  it('has a ceiling over every Стая, and an Окачен таван at its height with its edge up to the slab', () => {
    const P = flat();
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0.1], [4, 0.1], [4, 3], [2, 3]], h: 2.35, insulation: false });
    const over = (x: number, y: number) => scene(P).ceilings.filter((c) => inPoly(c.pts, x, y)).map((c) => [c.z, c.top]);
    expect(over(1, 1)).toEqual([[2.6, 2.6]]);
    expect(over(3, 1)).toContainEqual([2.35, 2.6]);
    expect(over(5, 1)).toEqual([]);
  });

  it('shows an Обшивка as thick as its cavity and board, open where the wall is', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.5, w: 1, h: 1.4, kind: 'window', z: 0.9 });
    // from 1 to 3 m along the wall, whose face is at y = 0,1: 5 cm of cavity and 1,25 cm of board
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false });
    const s = scene(P);
    expect([at(s, 1.2, 0.16, 1.5), at(s, 1.2, 0.17, 1.5), at(s, 0.9, 0.15, 1.5), at(s, 1.2, -0.15, 1.5)]).toEqual([['lining'], [], [], []]);
    expect([at(s, 2, 0.15, 0.5), at(s, 2, 0.15, 1.5), at(s, 2, 0.15, 2.5)]).toEqual([['lining'], [], ['lining']]);
  });

  const onWall = { wallId: 'W1', t: 0.5, side: 1 };
  const frame = (modules: Module[], more: Partial<Extract<Device, { type: 'frame' }>> = {}): Device =>
    ({ id: 'f', name: 'Кл1', type: 'frame', ...onWall, z: 1, slots: modules.length, ip: 'IP20', orient: 'h', modules, ...more });
  const socket: Module = { kind: 'socket', size: 1, socket: 'schuko' }, keys = (n: number): Module => ({ kind: 'switch', size: 1, keys: Array.from({ length: n }, () => ({ group: null })) });

  it('has both Клавиши of a двуклавишен ключ, side by side as they are seen from the Стая', () => {
    const P = flat();
    P.devices.push(frame([keys(2)]));
    // from y > 0 the left is towards x = 0; from the other face it is the other way round
    const xs = () => scene(P).keys.map((k) => [k.device, k.module, k.key, Math.sign(Math.round((k.x - 2) * 1000))]);
    expect(xs()).toEqual([['f', 0, 0, -1], ['f', 0, 1, 1]]);
    for (const k of scene(P).keys) { expect(k.y).toBeGreaterThan(0.1); expect(k.y).toBeLessThan(0.13); expect((k.z0 + k.z1) / 2).toBeCloseTo(1); }
    P.devices[0]!.side = -1;
    expect(xs()).toEqual([['f', 0, 0, 1], ['f', 0, 1, -1]]);
    expect(scene(P).keys.every((k) => k.y < -0.1)).toBe(true);
  });

  it('puts the Модули of a вертикална Рамка one under the other, and of a хоризонтална one beside the other', () => {
    const P = flat();
    P.devices.push(frame([keys(1), socket], { orient: 'v' }));
    const plate = () => { const s = scene(P), k = s.keys[0]!; return { key: [Math.round((k.x - 2) * 100), Math.round(((k.z0 + k.z1) / 2 - 1) * 100)], up: at(s, 2, 0.105, 1.07), beside: at(s, 2.07, 0.105, 1) }; };
    // 71 mm from the middle of one place to the next: the first of two is 3,55 cm off the middle
    expect(plate()).toEqual({ key: [0, 4], up: ['device'], beside: [] });
    P.devices = [frame([keys(1), socket])];
    expect(plate()).toEqual({ key: [-4, 0], up: [], beside: ['device'] });
  });

  it('puts a Рамка behind an Обшивка on the face of it', () => {
    const P = flat();
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0, t2: 1, depth: 0.05, insulation: false });
    P.devices.push(frame([keys(1)]));
    expect(scene(P).keys[0]!.y).toBeGreaterThan(0.1625);
  });

  it('shows Табла, Изводи and капаци на кутии where they are, on a wall and on the ceiling', () => {
    const P = flat(), base = { ...onWall, name: '' };
    P.devices.push(
      { ...base, id: 'p', type: 'panel', t: 0.25, z: 1.5 }, { ...base, id: 'o', type: 'outlet', t: 0.5, z: 1.1, ip: 'IP20', group: null }, { ...base, id: 'b', type: 'box', t: 0.75, z: 2.4 },
      { id: 'o2', name: '', type: 'outlet', wallId: null, x: 1, y: 1, z: null, ip: 'IP20', group: null }, { id: 'b2', name: '', type: 'box', wallId: null, x: 3, y: 1, z: null },
    );
    const s = scene(P), here = (x: number, y: number, z: number) => at(s, x, y, z).includes('device');
    expect([here(1, 0.101, 1.5), here(2, 0.101, 1.1), here(3, 0.101, 2.4), here(1, 1, 2.599), here(3, 1, 2.599)]).toEqual([true, true, true, true, true]);
    expect([here(1, 0.101, 1), here(2, 0.101, 1.5), here(2, 1, 2.599)]).toEqual([false, false, false]);
  });

  it('leaves out a кутия over an Окачен таван or behind an Обшивка: it is not seen after the works', () => {
    const P = flat(), box = (id: string, more: Partial<Device>) => ({ id, name: id, type: 'box', wallId: null, z: null, ...more }) as Device;
    P.devices.push(box('b1', { x: 3, y: 1 }), box('b2', { ...onWall, t: 0.75, z: 2.45 }), box('b3', { ...onWall, t: 0.25, side: -1, z: 2.4 }));
    const shown = () => scene(P).blocks.some((b) => b.of === 'device');
    expect(shown()).toBe(true);
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0], [4, 0], [4, 3], [2, 3]], h: 2.35, insulation: false });
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: -1, t1: 0, t2: 0.5, depth: 0.05, insulation: false });
    expect(shown()).toBe(false);
  });

  it('shows no Кабели, Отвори and Забранени зони', () => {
    const P = flat();
    P.layout.walls[0]!.material = 'concrete';
    const before = scene(P);
    P.holes.push({ id: 'h', name: 'О1', host: 'wall', hostId: 'W1', t: 0.5, z: 2, dia: 0.05, status: 'existing', reason: '' });
    P.zones.push({ id: 'z', name: 'З1', reason: 'тръби', on: 'wall', wallId: 'W1', side: 1, t1: 0.2, t2: 0.4, z1: 0, z2: 2 });
    P.cables.push({ id: 'c', name: 'К1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: null, points: [{ kind: 'wall', wallId: 'W1', t: 0.1, z: 2.4 }, { kind: 'ceiling', x: 2, y: 1 }] });
    expect(scene(P)).toEqual(before);
  });
});

/**
 * The flat with Осветителни групи: „Хол“ with Л1 and Л2, switched from К1 and К2 (девиаторно); „Маса“ with Л3, on the second
 * Клавиш of К1; „Баня“ with only the Извод of a вентилатор, on К3; „Килер“ with Л4 and no Клавиш; Л5 in no група; К4 with no група.
 */
function lit(): Project {
  const P = flat(), groups = { hol: 'Хол', masa: 'Маса', banya: 'Баня', kiler: 'Килер' };
  for (const [id, name] of Object.entries(groups)) P.groups.push({ id, name });
  const lamp = (id: string, x: number, group: string | null, power = 10): Device => ({ id, name: id, type: 'light', wallId: null, x, y: 1, z: null, power, ip: 'IP20', group });
  const frame = (id: string, t: number, ...keys: (string | null)[]): Device =>
    ({ id, name: id, type: 'frame', wallId: 'W1', t, side: 1, z: 1, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: keys.map((group) => ({ group })) }] });
  P.devices.push(lamp('Л1', 0.5, 'hol'), lamp('Л2', 1.5, 'hol'), lamp('Л3', 2.5, 'masa'), lamp('Л4', 3.5, 'kiler'), lamp('Л5', 3.9, null),
    frame('К1', 0.2, 'hol', 'masa'), frame('К2', 0.4, 'hol'), frame('К3', 0.6, 'banya'), frame('К4', 0.8, null),
    { id: 'И1', name: 'И1', type: 'outlet', wallId: 'W1', t: 0.9, side: 1, z: 2.2, ip: 'IP20', group: 'banya' });
  return P;
}
const shining = (P: Project, state: VizState): string[] => describeScene(P, state).lamps.filter((l) => l.lit).map((l) => l.id);

describe('Визуализация: Клавиши и лампи', () => {
  it('opens in the evening with the групи on; a лампа with no група and a група with no Клавиш stay dark', () => {
    const state = freshViz('model');
    expect(state.time).toBe('evening');
    expect(shining(lit(), state)).toEqual(['Л1', 'Л2', 'Л3']);
  });

  const key = (device: string, n = 0): Press => ({ key: { device, module: 0, key: n } });
  /** What shines after each press in turn, from the state the view opens in. */
  const after = (P: Project, ...presses: Press[]): string[][] => { let state = freshViz('model'); return presses.map((p) => { state = pressed(P, state, p).state; return shining(P, state); }); };

  it('switches the whole група from its Клавиш, off and on again', () => {
    expect(after(lit(), key('К1'), key('К1'))).toEqual([['Л3'], ['Л1', 'Л2', 'Л3']]);
  });
  it('switches a девиаторна група from each of its places, wherever it was switched last', () => {
    expect(after(lit(), key('К1'), key('К2'), key('К2'), key('К1'))).toEqual([['Л3'], ['Л1', 'Л2', 'Л3'], ['Л3'], ['Л1', 'Л2', 'Л3']]);
  });
  it('switches the two групи of a двуклавишен ключ apart', () => {
    expect(after(lit(), key('К1', 1), key('К1', 0), key('К1', 1))).toEqual([['Л1', 'Л2'], [], ['Л3']]);
  });
  it('switches the whole група from any of its лампи', () => {
    expect(after(lit(), { lamp: 'Л2' }, { lamp: 'Л1' })).toEqual([['Л3'], ['Л1', 'Л2', 'Л3']]);
  });

  it('says which група went on or off, and why nothing does', () => {
    const P = lit(), says = (...presses: Press[]) => { let state = freshViz('model'); return presses.map((p) => { const r = pressed(P, state, p); state = r.state; return r.message; }); };
    expect(says(key('К1'), { lamp: 'Л1' })).toEqual(['Група Хол: изключена', 'Група Хол: включена']);
    expect(says({ lamp: 'Л5' })).toEqual(['Л5 не е в Осветителна група, затова не светва']);
    expect(says({ lamp: 'Л4' })).toEqual(['Група Килер няма Клавиш, затова не светва']);
    expect(says(key('К4'))).toEqual(['Клавиш 1 на К4 не управлява Осветителна група, затова нищо не светва']);
  });
  it('says what a Клавиш of a група with only a Извод switches', () => {
    const P = lit(), says = () => { const off = pressed(P, freshViz('model'), key('К3')); return [off.message, pressed(P, off.state, key('К3')).message]; };
    expect(says()).toEqual(['Група Баня: изключен е Извод И1. В групата няма лампи.', 'Група Баня: включен е Извод И1. В групата няма лампи.']);
    P.appliances.push({ id: 'u', name: 'Вентилатор', template: 'ac', power: 20 });
    (P.devices.find((d) => d.id === 'И1') as Extract<Device, { type: 'outlet' }>).appliance = 'u';
    expect(says()[1]).toBe('Група Баня: включен е Извод И1 (Вентилатор). В групата няма лампи.');
  });
  it('says that a група has nothing to switch', () => {
    const P = lit(); P.devices = P.devices.filter((d) => d.id !== 'Л3');
    expect(pressed(P, freshViz('model'), key('К1', 1)).message).toBe('Група Маса е без лампи, затова нищо не светва');
  });
  it('leaves the state as it was when nothing is switched', () => {
    const state = freshViz('model');
    for (const p of [{ lamp: 'Л5' }, { lamp: 'Л4' }, key('К4'), { lamp: 'няма такава' }]) expect(pressed(lit(), state, p).state).toEqual(state);
  });

  it('switches every група on and off at once', () => {
    const P = lit(), off = pressedAll(P, freshViz('model'), false), on = pressedAll(P, off.state, true);
    expect([shining(P, off.state), off.message]).toEqual([[], 'Всички групи са изключени']);
    expect([shining(P, on.state), on.message]).toEqual([['Л1', 'Л2', 'Л3'], 'Всички групи са включени']);
    // with no Клавиш there is nothing to switch
    P.devices = P.devices.filter((d) => d.type !== 'frame');
    expect(pressedAll(P, freshViz('model'), true).message).toBe('Няма Осветителна група с Клавиш, затова нищо не светва');
  });
  it('starts a new група on, after the others were switched off', () => {
    const P = lit(), { state } = pressedAll(P, freshViz('model'), false);
    P.groups.push({ id: 'nova', name: 'Нова' });
    for (const d of P.devices) { if (d.id === 'Л5' && d.type === 'light') d.group = 'nova'; if (d.id === 'К4' && d.type === 'frame' && d.modules[0]!.kind === 'switch') d.modules[0]!.keys[0]!.group = 'nova'; }
    expect(shining(P, state)).toEqual(['Л5']);
  });
  /** Лампи in a row, every metre from x = 1, all lit; `power` of each, W. */
  const row = (...power: number[]): Project => {
    const P = lit(), [l] = P.devices;
    P.devices = [...power.map((w, i) => ({ ...l, id: `${i + 1}`, x: i + 1, power: w }) as Device), ...P.devices.filter((d) => d.type === 'frame')];
    return P;
  };
  const ids = (P: Project, state: VizState) => describeScene(P, state).lamps.filter((l) => l.lights).map((l) => l.id);

  it('lights with shadows only the лампи nearest to the look, up to the limit; the rest are lit as a bulb only', () => {
    const P = row(10, 10, 10, 10, 10), near = (x: number): VizState => ({ ...freshViz('model'), limit: 3, from: { x, y: 1, z: 1.6 } });
    expect(ids(P, near(0))).toEqual(['1', '2', '3']);
    expect(ids(P, near(6))).toEqual(['3', '4', '5']);
    expect(shining(P, near(0))).toHaveLength(5);
    expect(lampsNote(describeScene(P, near(0)).lamps)).toBe('Светят 5 лампи: 3 осветяват, 2 са само крушка');
  });
  it('does not count the лампи switched off in the limit', () => {
    const P = row(10, 10, 10, 10);
    for (const d of P.devices) if (d.type === 'light' && d.id === '1') d.group = 'masa';
    expect(ids(P, { ...freshViz('model'), off: ['masa'], limit: 3, from: { x: 0, y: 1, z: 1.6 } })).toEqual(['2', '3', '4']);
  });
  it('lights with 8 лампи on a computer and 3 on a phone', () => {
    expect(LAMP_LIMIT).toEqual({ computer: 8, phone: 3 });
    const P = row(...Array.from({ length: 10 }, () => 10));
    expect(ids(P, freshViz('model'))).toHaveLength(8);
  });
  it('says how many лампи shine', () => {
    const says = (n: number, off: string[] = []) => lampsNote(describeScene(row(...Array.from({ length: n }, () => 10)), { ...freshViz('model'), off }).lamps);
    expect([says(1), says(2), says(9), says(2, ['hol']), says(0)]).toEqual(['Свети 1 лампа', 'Светят 2 лампи', 'Светят 9 лампи: 8 осветяват, 1 е само крушка', 'Не свети нито една лампа', 'В Проекта няма лампи']);
  });

  it('is as strong as the мощност of the лампа, and as one of 10 W when it is 0', () => {
    const [five, twenty, none] = describeScene(row(5, 20, 0), freshViz('model')).lamps;
    expect([five!.watts, twenty!.watts, none!.watts]).toEqual([5, 20, 10]);
  });

  it('leaves the Проект as it was after every press', () => {
    const P = lit(), before = structuredClone(P);
    let state = freshViz('model');
    for (const p of [key('К1'), key('К1', 1), key('К2'), key('К3'), key('К4'), ...['Л1', 'Л4', 'Л5'].map((lamp) => ({ lamp }))]) state = pressed(P, state, p).state;
    pressedAll(P, state, false); pressedAll(P, state, true);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: „Нощна схема“', () => {
  const night = (P: Project, more: Partial<VizState> = {}): VizScene => describeScene(P, { ...freshViz('scheme'), ...more });
  const shadeAt = (s: VizScene, x: number, y: number, z: number) => at({ ...s, blocks: s.shades }, x, y, z);

  it('cuts the walls and what is in and on them at 1,15 m, while their light is stopped at full height', () => {
    const P = flat();
    P.layout.doors.push({ id: 'o', wallId: 'W1', t: 0.75, w: 1.2, h: 1.4, kind: 'window', z: 0.9 }, { id: 'd', wallId: 'W1', t: 0.25, w: 0.9, h: 2, kind: 'door', z: 0 });
    P.columns.push({ id: 'k', name: 'К1', x: 2, y: 1, w: 0.3, d: 0.3, a: 0 });
    P.beams.push({ id: 'b', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 });
    P.linings.push({ id: 'l', name: 'О1', wallId: 'W1', side: 1, t1: 0.45, t2: 0.55, depth: 0.05, insulation: false });
    const s = night(P);
    expect(Math.max(...s.blocks.map((b) => b.z1))).toBe(1.15);
    expect([at(s, 2, 0, 1.1), at(s, 2, 1, 1.1), at(s, 2, 0.13, 1.1), at(s, 2.8, 0, 1.1)]).toEqual([['wall'], ['column'], ['lining'], ['glass']]);
    // over the cut the light meets the wall, the lintel of the врата, the Колона and the Греда, and goes through the openings
    expect([shadeAt(s, 2, 0, 2), shadeAt(s, 1, 0, 2.3), shadeAt(s, 2, 1, 2), shadeAt(s, 2, 2, 2.4)]).toEqual([['wall'], ['wall'], ['column'], ['beam']]);
    expect([shadeAt(s, 1, 0, 1.5), shadeAt(s, 2.8, 0, 1.6)]).toEqual([[], []]);
    expect(scene(P).shades).toEqual([]);
  });

  it('shows no ceiling and nothing that would hang over the cut walls but the лампи and the Клавиши', () => {
    const P = lit(), wall = { wallId: 'W1', side: 1, name: '' };
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.devices = P.devices.filter((d) => d.type === 'light');
    P.devices.push({ ...wall, id: 'p', type: 'panel', t: 0.25, z: 1.5 }, { ...wall, id: 'o', type: 'outlet', t: 0.5, z: 0.3, ip: 'IP20', group: null }, { id: 'b', name: '', type: 'box', wallId: null, x: 1, y: 1, z: null },
      { ...wall, id: 'f', type: 'frame', t: 0.75, z: 1.3, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'switch', size: 1, keys: [{ group: 'hol' }] }] });
    const s = night(P), here = (x: number, y: number, z: number) => at(s, x, y, z).includes('device');
    expect([here(1, 0.101, 1.5), here(1, 1, 2.599), here(2, 0.101, 0.3), here(3, 0.101, 1.3)]).toEqual([false, false, true, true]);
    expect([s.ceilings, s.keys.length, s.lamps.length]).toEqual([[], 1, 5]);
    // the cord of a лампа would hang from nothing
    expect(s.blocks.some((b) => b.of === 'lamp')).toBe(false);
  });

  it('is never in the day, and the choice „Ден | Вечер“ is kept for the other look', () => {
    const state: VizState = { ...freshViz('scheme'), time: 'day' };
    expect(describeScene(lit(), state).time).toBe('night');
    expect(describeScene(lit(), { ...pressed(lit(), state, { lamp: 'Л1' }).state, look: 'model' }).time).toBe('day');
  });

  it('gives each група the colour it has in „Осветление“, to its лампи and дъги', () => {
    const P = lit(); P.groups[0]!.color = '#3cb44b';
    const s = night(P), masa = groupColour(P.groups[1]!);
    expect(s.lamps.map((l) => l.colour)).toEqual(['#3cb44b', '#3cb44b', masa, groupColour(P.groups[3]!), null]);
    expect(s.arcs.map((a) => a.colour)).toEqual(['#3cb44b', '#3cb44b', masa, '#3cb44b', '#3cb44b']);
    // elsewhere the light is the ordinary warm one
    expect(scene(P).lamps.every((l) => l.colour === null)).toBe(true);
  });

  it('has a дъга from every Клавиш of a група to every лампа of it, from both places of a девиаторна', () => {
    const P = lit(), s = night(P), near = (p: { x: number; y: number }) => Math.round(p.x * 10) / 10;
    // К1 is at 0,8 m along the wall with „Хол“ and „Маса“, К2 at 1,6 m with „Хол“; the лампи are at 0,5, 1,5 and 2,5 m
    expect(s.arcs.map((a) => [near(a.from), near(a.to)])).toEqual([[0.8, 0.5], [0.8, 1.5], [0.8, 2.5], [1.6, 0.5], [1.6, 1.5]]);
    for (const a of s.arcs) { expect(a.from.z).toBeCloseTo(1); expect(a.to.z).toBeCloseTo(2.22); }
    expect(night(P, { off: ['hol'] }).arcs.map((a) => a.on)).toEqual([false, false, true, false, false]);
    expect(scene(P).arcs).toEqual([]);
  });

  const rows = (P: Project, more?: Partial<VizState>) => night(P, more).rows;
  it('lists the групи with their лампи and Вид на управлението, and whether they are on', () => {
    expect(rows(lit(), { off: ['masa'] }).slice(0, 3).map((r) => [r.name, r.about, r.state])).toEqual([
      ['Група Хол', '2 лампи, 2 девиатора', 'on'], ['Група Маса', '1 лампа, сериен ключ', 'off'], ['Група Баня', '1 Извод, обикновен ключ', 'on'],
    ]);
    expect(rows(lit())[0]!.colour).toBe(groupColour(lit().groups[0]!));
    expect(scene(lit()).rows).toEqual([]);
  });
  it('lists a група with no Клавиш and a лампа with no група as what cannot be switched', () => {
    const P = lit(); P.devices = P.devices.filter((d) => d.id !== 'Л3');
    expect(rows(P).filter((r) => r.state === 'dead').map((r) => [r.name, r.about, r.colour === null])).toEqual([
      ['Група Маса', 'без лампи, сериен ключ', false], ['Група Килер', '1 лампа, без Клавиш', false], ['Л5', 'лампа без група', true],
    ]);
  });
  it('switches the група of a pressed row, and says why nothing happens at one that cannot be switched', () => {
    const P = lit(), state = freshViz('scheme'), row = (name: string) => rows(P).find((r) => r.name === name)!.press;
    const off = pressed(P, state, row('Група Хол'));
    expect([shining(P, off.state), off.message, rows(P, off.state)[0]!.state]).toEqual([['Л3'], 'Група Хол: изключена', 'off']);
    expect(pressed(P, off.state, row('Група Хол')).state.off).toEqual([]);
    expect(pressed(P, state, row('Група Килер'))).toEqual({ state, message: 'Група Килер няма Клавиш, затова не светва' });
    expect(pressed(P, state, row('Л5'))).toEqual({ state, message: 'Л5 не е в Осветителна група, затова не светва' });
  });
  it('is looked at only from outside', () => {
    expect(night(lit(), { eye: { x: 1, y: 1 } }).eye).toBeNull();
  });
  it('keeps the групи switched off in one look for the other', () => {
    const P = lit(), { state } = pressed(P, freshViz('model'), { lamp: 'Л1' });
    expect(shining(P, { ...state, look: 'scheme' })).toEqual(['Л3']);
  });
  it('leaves the Проект as it was', () => {
    const P = lit(), before = structuredClone(P);
    for (const r of rows(P)) pressed(P, freshViz('scheme'), r.press);
    expect(P).toEqual(before);
  });
});

describe('Визуализация: поглед отвътре', () => {
  const from = (P: Project, x: number, y: number): VizScene => describeScene(P, { ...freshViz('model'), eye: { x, y } });
  /** The flat with a Стая of 4 × 3 m by W1, whose face is at y = 0,1, with an Окачен таван over the half of it. */
  function home(): Project {
    const P = flat();
    P.layout.rooms.push({ id: 'r', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0.1], [4, 0.1], [4, 3], [0, 3]] });
    P.ceilings.push({ id: 'c', name: 'ОТ1', pts: [[2, 0.1], [4, 0.1], [4, 3], [2, 3]], h: 2.35, insulation: false });
    return P;
  }
  const cupboard = (x: number, y: number, h: number, a = 0): Project['layout']['furniture'][number] => ({ name: 'Гардероб', x, y, w: 1, d: 0.6, h, a });

  it('looks from 1,60 m over the place, and from outside there is no such place', () => {
    expect(from(home(), 1, 1.5).eye).toMatchObject({ x: 1, y: 1.5, z: 1.6 });
    expect(scene(home()).eye).toBeNull();
  });

  it('faces the farthest corner of the Стая, and no way of its own from a врата', () => {
    const P = home();
    P.layout.doors.push({ id: 'd', wallId: 'W1', t: 0.5, w: 0.9, h: 2, kind: 'door', z: 0 });
    expect(from(P, 1, 1).eye!.towards).toEqual({ x: 4, y: 3 });
    expect(from(P, 3, 2.5).eye!.towards).toEqual({ x: 0, y: 0.1 });
    expect(from(P, 2, 0).eye!.towards).toBeNull();
  });

  it('stops the sun with every ceiling from inside, and with none from outside', () => {
    expect(from(home(), 1, 1.5).ceilings.map((c) => c.stopsSun)).toEqual([true, true]);
    expect(scene(home()).ceilings.map((c) => c.stopsSun)).toEqual([false, false]);
  });

  it('stands a step away from a wall and from furniture as high as the eyes, on the same floor', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 2));
    const eye = (x: number, y: number) => { const e = from(P, x, y).eye!; return [Math.round(e.x * 100) / 100, Math.round(e.y * 100) / 100]; };
    // by the wall, whose face is at y = 0,1
    expect(eye(1, 0.12)[1]).toBeGreaterThanOrEqual(0.34);
    // by the front of the гардероб, which is at y = 1,8
    expect(eye(2, 1.82)[1]).toBeGreaterThanOrEqual(2.04);
    expect(inPoly(P.layout.rooms[0]!.pts, ...(eye(1, 0.12) as [number, number]))).toBe(true);
    expect(eye(1, 2)).toEqual([1, 2]);
  });

  it('stands right by furniture lower than the eyes, and in the middle of what is too narrow for a step', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 0.8));
    expect(from(P, 2, 1.82).eye).toMatchObject({ x: 2, y: 1.82, z: 1.6 });
    P.layout.furniture = [cupboard(2, 1.5, 2), cupboard(2, 2.3, 2)];
    expect(from(P, 2, 1.9).eye).toMatchObject({ x: 2, y: 1.9, z: 1.6 });
  });

  it('goes by the turn of the furniture', () => {
    const P = home();
    P.layout.furniture.push(cupboard(2, 1.5, 2, Math.PI / 2));
    // turned, it is from 1,7 to 2,3 along x and from 1 to 2 along y
    expect(from(P, 2.45, 1.5).eye!.x).toBeGreaterThanOrEqual(2.54);
    expect(from(P, 1.4, 1.5).eye).toMatchObject({ x: 1.4, y: 1.5, z: 1.6 });
  });
});

describe('Начин на показване', () => {
  it('is the one kept for the device, or the first when that is not known', () => {
    expect([lookOf('model'), lookOf('scheme')]).toEqual(['model', 'scheme']);
    expect([lookOf('старо'), lookOf(undefined)]).toEqual(['model', 'model']);
  });
});
