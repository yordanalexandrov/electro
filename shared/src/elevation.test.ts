import { describe, expect, it } from 'vitest';
import { emptyProject, type CablePoint, type Device, type Project } from './index.ts';
import {
  dragOnFace, faceCavities, faceLabel, faceOfPoint, faceStructure, frameOf, inFrontOfFace, holeOnFace, goToOnFace, hitFace, hitFaceAll, pickFaceDrag, placeOnFace, renderElevation, snapFaceCable, turnedView, type CableOpts, type ElevScene, type Frame,
} from './elevation.ts';
import { frameFromTemplate } from './frames.ts';

const colors = {
  paper: '#paper', gm: '#gm', gM: '#gM', fg: '#fg', muted: '#muted', wall: '#wall', wall3: '#wall3',
  acc: '#acc', dev: '#dev', floor: '#floor', bad: '#bad', warn: '#warn', font: '"Sans",sans-serif', mono: 'Mono',
};

// One 4 m wall along the x axis, ceiling at 2.5 m, with a Рамка with a гнездо 1 m from its start at 30 cm.
function room(): Project {
  const p = emptyProject();
  p.layout.H = 2.5;
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.25, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  return p;
}
const face = (S: Project, side: 1 | -1 = 1): Frame => frameOf(S, 'w1', side)!;
/** 100 px per metre, the top left corner of the face (u = 0, ceiling) at (10, 20). */
function scene(S: Project, over: Partial<ElevScene> = {}): ElevScene {
  return {
    S, wallId: 'w1', side: 1, view: { s: 100, ox: 10, oy: 20 }, W: 500, H: 300, colors,
    sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: false, draftColor: '#draft',
    ...over,
  };
}
function tags(svg: string, tag: string): Record<string, string>[] {
  return [...svg.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1]!, a[2]!])));
}
function texts(svg: string): string[] { return [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!); }
const opts = (over: Partial<CableOpts> = {}): CableOpts => ({ tol: 0.1, ortho: true, last: null, profile: 'n3', snap: true, ...over });

describe('Разгъвката като SVG', () => {
  it('draws the face of the wall from floor to ceiling, with its length and height', () => {
    const svg = renderElevation(scene(room()));
    expect(tags(svg, 'rect').find((r) => r.stroke === '#wall')).toMatchObject({ x: '10', y: '20', width: '400', height: '250' });
    expect(texts(svg)).toEqual(expect.arrayContaining(['4,00 м', '250', '0']));
  });

  it('draws a device on the wall where it is, with its name and height', () => {
    const svg = renderElevation(scene(room()));
    expect(tags(svg, 'circle').find((c) => c.r === '6')).toMatchObject({ cx: '110', cy: '240' });
    expect(texts(svg)).toEqual(expect.arrayContaining(['К1', '30 см']));
  });

  it('marks a Рамка with a LAN розетка among its Модули, and no other', () => {
    const p = room(), d = p.devices[0]!;
    const marks = () => tags(renderElevation(scene(p)), 'path').filter((x) => x['data-module'] === 'lan').length;
    expect(marks()).toBe(0);
    if (d.type === 'frame') { d.slots = 2; d.modules.push({ kind: 'lan', size: 1 }); }
    expect(marks()).toBe(1);
  });

  it('draws a Cable „по Верига“ in the colour of its Верига, and one without a Верига muted', () => {
    const p = room();
    p.circuits.push({ id: 'V1', breakerId: 'Q1', name: '', kc: null, color: '#e6194b' });
    const at = (t: number) => ({ kind: 'wall' as const, wallId: 'w1', t, side: 1 as const, z: 1 });
    const cable = (id: string, circuitId: string | null) => ({ id, name: id, kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId, points: [at(0.2), at(0.8)] });
    p.cables.push(cable('Каб1', 'V1'), cable('Каб2', null));
    const strokes = (over: Partial<ElevScene>) => tags(renderElevation(scene(p, over)), 'polyline').map((l) => l.stroke);
    expect(strokes({ byCircuit: true })).toEqual(expect.arrayContaining(['#e6194b', '#muted']));
    expect(strokes({ byCircuit: true })).not.toContain('#cab');
    expect(strokes({})).toContain('#cab');
  });

  it('seen from the other face, the wall runs from right to left', () => {
    const svg = renderElevation(scene(room(), { side: -1 }));
    expect(tags(svg, 'circle').find((c) => c.r === '6')).toMatchObject({ cx: '310', cy: '240' });
  });

  it('draws a Cable along the wall with the corner where its height changes, dashed where it leaves for the ceiling', () => {
    const p = room();
    p.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [
      { kind: 'ceiling', x: 3, y: 1 },
      { kind: 'wall', wallId: 'w1', t: 0.75, z: 2.0, side: 1 },
      { kind: 'device', deviceId: 'd1' },
    ] });
    const lines = tags(renderElevation(scene(p)), 'polyline').filter((l) => l.stroke === '#cab');
    expect(lines.find((l) => !l['stroke-dasharray'])).toMatchObject({ points: '310,70 110,70 110,240' });
    expect(lines.find((l) => l['stroke-dasharray'])).toMatchObject({ points: '310,70 310,20' });
  });

  it('draws the Cable being drawn up to the pointer and marks the snapped point', () => {
    const snap = { kind: 'wall' as const, wallId: 'w1', t: 0.75, z: 0.3, side: 1, label: 'стена С1 · h 30 см' };
    const svg = renderElevation(scene(room(), { draft: { type: 'cable', pts: [{ kind: 'device', deviceId: 'd1' }], segs: [] }, snap }));
    expect(tags(svg, 'polyline').find((l) => l.stroke === '#draft')).toMatchObject({ points: '110,240 310,240' });
    expect(tags(svg, 'circle').find((c) => c.r === '8')).toMatchObject({ cx: '310', cy: '240' });
    expect(texts(svg)).toContain('стена С1 · h 30 см');
  });
});

describe('чертане в Разгъвката', () => {
  it('ends a Cable on a device of the wall near the pointer', () => {
    expect(snapFaceCable(room(), face(room()), 1.05, 0.35, opts())).toMatchObject({ kind: 'device', deviceId: 'd1' });
  });

  it('puts a Cable point in an Отвор of the wall clicked on (§9 т. 5)', () => {
    const S = room(); S.layout.walls[0]!.material = 'concrete';
    S.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 2.2, dia: 0.05, status: 'existing', reason: '' });
    expect(snapFaceCable(S, face(S), 2.02, 2.21, opts())).toEqual({ kind: 'hole', holeId: 'o1', label: 'в Отвор О1' });
    expect(snapFaceCable(S, face(S), 2.5, 2.2, opts())).toMatchObject({ kind: 'wall' });
  });

  it('puts a Cable point on the wall at the pointer, on the 10 cm and 5 cm steps, on the face it is seen from', () => {
    const S = room();
    expect(snapFaceCable(S, face(S), 2.04, 1.62, opts())).toMatchObject({ kind: 'wall', wallId: 'w1', t: 0.5, z: 1.6, side: 1 });
    expect(snapFaceCable(S, face(S, -1), 1, 1.6, opts())).toMatchObject({ t: 0.75, side: -1 });
  });

  it('keeps a Cable on the wall across or up and down from its last point', () => {
    const S = room(); const last: CablePoint = { kind: 'wall', wallId: 'w1', t: 0.5, z: 1 };
    expect(snapFaceCable(S, face(S), 3, 1.2, opts({ last }))).toMatchObject({ t: 0.75, z: 1 });
    expect(snapFaceCable(S, face(S), 2.2, 2, opts({ last }))).toMatchObject({ t: 0.5, z: 2 });
    expect(snapFaceCable(S, face(S), 3, 1.2, opts({ last, ortho: false }))).toMatchObject({ t: 0.75, z: 1.2 });
  });

  it('snaps a Cable point to the belt under the ceiling and to the vertical over a Рамка (§9 т. 3)', () => {
    const S = room();
    expect(snapFaceCable(S, face(S), 2, 2.21, opts())).toMatchObject({ t: 0.5, z: 2.3, label: 'стена С1 · h 230 см · пояс под тавана' });
    expect(snapFaceCable(S, face(S), 1.08, 1.6, opts())).toMatchObject({ t: 0.25, z: 1.6, label: 'стена С1 · h 160 см · вертикала на К1' });
    expect(snapFaceCable(S, face(S), 2, 2.21, opts({ profile: 'din' }))).toMatchObject({ z: 2.2 });
  });

  it('puts the point where the pointer is, to the centimetre and off the straight line, without snapping (Shift)', () => {
    const S = room(); const last: CablePoint = { kind: 'wall', wallId: 'w1', t: 0.5, z: 1 };
    expect(snapFaceCable(S, face(S), 2.04, 2.214, opts({ snap: false, last }))).toMatchObject({ t: 0.51, z: 2.21 });
  });

  it('snaps a dragged Cable point as a drawn one', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3 }] });
    dragOnFace(S, face(S), { kind: 'cablePt', id: 'c1', idx: 1 }, 1.06, 2.25, opts());
    expect(S.cables[0]!.points[1]).toMatchObject({ t: 0.25, z: 2.3 });
  });

  it('continues a Cable begun on the ceiling in the Plan', () => {
    const S = room(); const last: CablePoint = { kind: 'ceiling', x: 2, y: 1 };
    expect(snapFaceCable(S, face(S), 2, 1.1, opts({ last }))).toMatchObject({ kind: 'wall', t: 0.5, z: 1.1 });
  });

  it('places a wall device at the pointer, at the set height when there is one', () => {
    const S = room();
    expect(placeOnFace(S, face(S), 'frame', 3, 1.12, null)).toMatchObject({ ok: true, wallId: 'w1', t: 0.75, side: 1, x: 3, y: 0, z: 1.1 });
    expect(placeOnFace(S, face(S, -1), 'frame', 3, 1.12, 1.2)).toMatchObject({ ok: true, t: 0.25, side: -1, z: 1.2 });
  });

  it('does not place a ceiling light on a wall', () => {
    expect(placeOnFace(room(), face(room()), 'light', 2, 1, null)).toMatchObject({ ok: false });
  });

  it('selects a device, else a Cable that runs on the face, else nothing', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3 }] });
    expect(hitFace(S, face(S), 1, 0.3, 0.1)).toEqual({ kind: 'device', id: 'd1' });
    expect(hitFace(S, face(S), 2, 0.33, 0.1)).toEqual({ kind: 'cable', id: 'c1' });
    expect(hitFace(S, face(S), 2, 1.5, 0.1)).toBeNull();
  });

  it('lists every object under the pointer for „Кое?“, the one a click selects first', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3 }] });
    expect(hitFaceAll(S, face(S), 1.05, 0.3, 0.1)).toEqual([{ kind: 'device', id: 'd1' }, { kind: 'cable', id: 'c1' }]);
    expect(hitFaceAll(S, face(S), 2, 1.5, 0.1)).toEqual([]);
  });

  it('selects a Cable that only touches the face, by its point or where it leaves for the ceiling', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'wall', wallId: 'w1', t: 0.75, z: 1 }, { kind: 'ceiling', x: 3, y: 1 }] });
    expect(hitFace(S, face(S), 3, 1, 0.1)).toEqual({ kind: 'cable', id: 'c1' });
    expect(hitFace(S, face(S), 3, 2, 0.1)).toEqual({ kind: 'cable', id: 'c1' });
  });

  it('drags a device and a point of the selected Cable over the face', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3 }] });
    const pt = pickFaceDrag(S, face(S), { kind: 'cable', id: 'c1' }, 3, 0.3, 0.1)!;
    expect(pt).toEqual({ kind: 'cablePt', id: 'c1', idx: 1 });
    dragOnFace(S, face(S), pt, 3.6, 1.52);
    expect(S.cables[0]!.points[1]).toMatchObject({ t: 0.9, z: 1.5 });
    const dev = pickFaceDrag(S, face(S), null, 1, 0.3, 0.1)!;
    dragOnFace(S, face(S), dev, 2, 1.1);
    expect(S.devices[0]).toMatchObject({ t: 0.5, z: 1.1, x: 2, y: 0 });
  });
});

describe('другото лице на стената', () => {
  // the Рамка К1 is on face 1; a Cable runs on face 1 from it to a point at 3 m, 30 cm
  function cabled(): Project {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3, side: 1 }] });
    return S;
  }

  it('shows faintly and dashed what is on the other face, and plainly what is on this one', () => {
    const back = renderElevation(scene(cabled(), { side: -1 }));
    expect(tags(back, 'g').find((g) => g.opacity === '0.4')).toMatchObject({ 'stroke-dasharray': '2 2' });
    expect(tags(back, 'polyline').find((l) => l.stroke === '#cab')).toMatchObject({ 'stroke-opacity': '0.4', 'stroke-dasharray': '2 2' });
    expect(tags(back, 'circle').filter((c) => c.stroke === '#cab').every((c) => c.opacity === '0.4')).toBe(true);
    const front = renderElevation(scene(cabled()));
    expect(tags(front, 'g').find((g) => g.opacity)).toBeUndefined();
    expect(tags(front, 'polyline').find((l) => l.stroke === '#cab')!['stroke-opacity']).toBeUndefined();
  });

  it('on the screen shows what is on the other face fainter than on paper', () => {
    const back = renderElevation(scene(cabled(), { side: -1, back: 'faint' }));
    expect(tags(back, 'g').find((g) => g.opacity)).toMatchObject({ opacity: '0.25', 'stroke-dasharray': '2 2' });
    expect(tags(back, 'polyline').find((l) => l.stroke === '#cab')!['stroke-opacity']).toBe('0.25');
  });

  it('draws nothing of the устройства and the Кабели on the other face when they are hidden, nor their marks', () => {
    const hidden: Partial<ElevScene> = { back: 'hidden', marks: new Map([['d1', 'error'], ['c1', 'error']]), dots: new Set(['d1', 'c1']) };
    const back = renderElevation(scene(cabled(), { side: -1, ...hidden }));
    expect(texts(back)).not.toContain('К1');
    expect(back).not.toContain('#cab');
    expect(back).not.toContain('#bad');
    const front = renderElevation(scene(cabled(), hidden));
    expect(texts(front)).toContain('К1');
    expect(front).toContain('#cab');
  });

  it('of a Cable on both faces draws only what is on this one when the other is hidden', () => {
    const S = cabled();
    S.cables[0]!.points.push({ kind: 'wall', wallId: 'w1', t: 0.75, z: 2, side: -1 }, { kind: 'wall', wallId: 'w1', t: 0.5, z: 2, side: -1 });
    const runs = (back: 'faint' | 'hidden') => tags(renderElevation(scene(S, { back })), 'polyline').filter((l) => l.stroke === '#cab').length;
    expect([runs('faint'), runs('hidden')]).toEqual([3, 2]);
  });

  it('hides the way of a Cable on the other face from the Отвор it went through', () => {
    const S = cabled();
    S.holes.push({ id: 'h1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.5, z: 1, dia: 0.03, status: 'permitted' } as Project['holes'][number]);
    S.cables[0]!.points = [{ kind: 'wall', wallId: 'w1', t: 0.25, z: 1, side: 1 }, { kind: 'hole', holeId: 'h1' }, { kind: 'wall', wallId: 'w1', t: 0.9, z: 1, side: -1 }];
    const lines = (back: 'faint' | 'hidden') => tags(renderElevation(scene(S, { back })), 'polyline').filter((l) => l.stroke === '#cab').map((l) => l['stroke-opacity']);
    expect([lines('faint'), lines('hidden')]).toEqual([['0.25', undefined], [undefined]]);
    expect(hitFaceAll(S, face(S), 3, 1, 0.1, 'route', { hideBack: true })).toEqual([]);
  });

  it('keeps the selected object on the drawing, faint, when the other face is hidden', () => {
    const back = renderElevation(scene(cabled(), { side: -1, back: 'hidden', sel: { kind: 'device', id: 'd1' } }));
    expect(texts(back)).toContain('К1');
    expect(tags(back, 'g').find((g) => g.opacity)!.opacity).toBe('0.25');
    expect(back).not.toContain('#cab');
  });

  it('draws what is on this face over what is behind it, and a click takes it first', () => {
    const S = room();
    S.devices.push({ ...S.devices[0]!, id: 'd2', name: 'К2', side: -1 } as Device);
    for (const [side, over, under] of [[1, 'К1', 'К2'], [-1, 'К2', 'К1']] as const) {
      const names = texts(renderElevation(scene(S, { side })));
      expect(names.indexOf(over)).toBeGreaterThan(names.indexOf(under));
    }
    expect(hitFaceAll(S, face(S), 1, 0.3, 0.1).map((x) => x.id)).toEqual(['d1', 'd2']);
    expect(hitFaceAll(S, face(S, -1), 3, 0.3, 0.1).map((x) => x.id)).toEqual(['d2', 'd1']);
  });

  it('a click takes a Cable on this face before a device behind it', () => {
    const S = cabled(); S.devices.push({ ...S.devices[0]!, id: 'd2', name: 'К2', side: -1, t: 0.5 } as Device);
    expect(hitFace(S, face(S), 2, 0.3, 0.1)).toEqual({ kind: 'cable', id: 'c1' });
  });

  it('does not select what is hidden on the other face, but for what is selected already', () => {
    const S = cabled(), back = face(S, -1);
    expect(hitFaceAll(S, back, 3, 0.3, 0.1, 'route', { hideBack: true })).toEqual([]);
    expect(hitFaceAll(S, back, 3, 0.3, 0.1, 'route', { hideBack: true, sel: { kind: 'device', id: 'd1' } })).toEqual([{ kind: 'device', id: 'd1' }]);
  });

  it('does not end a Cable on a device of the other face', () => {
    const S = cabled();
    expect(snapFaceCable(S, face(S, -1), 3, 0.35, opts())).toMatchObject({ kind: 'wall', side: -1 });
  });

  it('does not drag a device or a Cable point of the other face, but still selects them', () => {
    const S = cabled(), back = face(S, -1);
    expect(pickFaceDrag(S, back, { kind: 'cable', id: 'c1' }, 1, 0.3, 0.1)).toBeNull(); // К1 at 3 m from this side
    expect(pickFaceDrag(S, back, null, 3, 0.3, 0.1)).toBeNull();
    expect(hitFace(S, back, 3, 0.3, 0.1)).toEqual({ kind: 'device', id: 'd1' });
  });

  it('keeps what is dragged on its own face', () => {
    const S = cabled();
    dragOnFace(S, face(S, -1), { kind: 'device', id: 'd1' }, 1, 1.1);
    expect(S.devices[0]).toMatchObject({ t: 0.25, z: 0.3, side: 1 });
    dragOnFace(S, face(S), { kind: 'device', id: 'd1' }, 2, 1.1);
    expect(S.devices[0]).toMatchObject({ t: 0.5, z: 1.1, side: 1 });
  });
});

describe('завъртане на стената', () => {
  /** A Стая 4 × 3 m on one side of the wall: y from 0 up or down. */
  const roomAt = (id: string, name: string, y: number) => ({ id, name, pts: [[0, 0], [4, 0], [4, y], [0, y]] as [number, number][] });
  function rooms(...of: [string, number][]): Project {
    const S = room(); S.layout.rooms = of.map(([name, y], i) => ({ ...S.layout.rooms[0], ...roomAt('r' + i, name, y) }) as Project['layout']['rooms'][number]); return S;
  }

  it('names a face by the Стая before it', () => {
    const S = rooms(['Хол', 3], ['Спалня', -3]);
    expect([faceLabel(S, face(S, 1)), faceLabel(S, face(S, -1))]).toEqual(['откъм Хол', 'откъм Спалня']);
  });

  it('numbers a face with no Стая before it', () => {
    const S = rooms(['Хол', 3]);
    expect([faceLabel(S, face(S, 1)), faceLabel(S, face(S, -1))]).toEqual(['откъм Хол', 'лице 2']);
    const none = room();
    expect([faceLabel(none, face(none, 1)), faceLabel(none, face(none, -1))]).toEqual(['лице 1', 'лице 2']);
  });

  it('numbers both faces when the names before them are the same', () => {
    const S = rooms(['Хол', 3], ['Хол', -3]);
    expect([faceLabel(S, face(S, 1)), faceLabel(S, face(S, -1))]).toEqual(['откъм Хол, лице 1', 'откъм Хол, лице 2']);
  });

  it('lists every Стая along the face', () => {
    const S = room(); const r = (id: string, name: string, a: number, b: number) => ({ id, name, pts: [[a, 0], [b, 0], [b, 3], [a, 3]] });
    S.layout.rooms = [r('r1', 'Хол', 0, 2), r('r2', 'Кухня', 2, 4)] as unknown as Project['layout']['rooms'];
    expect(faceLabel(S, face(S, 1))).toBe('откъм Хол, Кухня');
  });

  it('keeps the zoom and the place in the middle of the view', () => {
    // 1 m from the left edge is in the middle of 500 px; from the other face it is 3 m from the left edge
    expect(turnedView({ s: 100, ox: 150, oy: 20 }, 4, 500)).toEqual({ s: 100, ox: -50, oy: 20 });
  });
});

describe('значки на Проверките в Разгъвката', () => {
  const cabled = (): Project => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.3, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 1.3, side: 1 }] });
    return S;
  };

  it('puts an outline and a badge in the colour of its mark on a device: red, yellow, grey', () => {
    for (const [mark, colour] of [['error', '#bad'], ['warning', '#warn'], ['accepted', '#muted']] as const) {
      const svg = renderElevation(scene(room(), { marks: new Map([['d1', mark]]) }));
      expect(tags(svg, 'circle').filter((c) => c.stroke === colour && c.fill === 'none'), mark).toHaveLength(1);
      expect(tags(svg, 'circle').filter((c) => c.fill === colour), mark).toHaveLength(1);
    }
    expect(tags(renderElevation(scene(room())), 'circle').filter((c) => c.stroke === '#bad' || c.fill === '#bad')).toEqual([]);
  });

  it('puts the mark of a device on the other face inside its faint group', () => {
    const svg = renderElevation(scene(room(), { side: -1, marks: new Map([['d1', 'error']]) }));
    const faint = svg.slice(svg.indexOf('opacity="0.4"'), svg.indexOf('</g>'));
    expect(tags(faint, 'circle').filter((c) => c.fill === '#bad')).toHaveLength(1);
  });

  it('outlines every run of a Cable on the face and puts one badge on it', () => {
    const svg = renderElevation(scene(cabled(), { marks: new Map([['c1', 'warning']]) }));
    expect(tags(svg, 'polyline').filter((l) => l.stroke === '#warn')).toHaveLength(2);
    expect(tags(svg, 'circle').filter((c) => c.fill === '#warn')).toHaveLength(1);
  });

  it('puts the badge of a Cable that only touches the face on its point there', () => {
    const S = room();
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'ceiling', x: 1, y: 1 }] });
    const svg = renderElevation(scene(S, { marks: new Map([['c1', 'error']]) }));
    expect(tags(svg, 'circle').find((c) => c.fill === '#bad')).toMatchObject({ cx: '110', cy: '240' });
  });
});

describe('отиване до обект от Разгъвката', () => {
  // a second wall С2 along the y axis, a ceiling light and a Cable from К1 over the ceiling to a point on С2
  function flat(): Project {
    const S = room();
    S.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 0, x2: 0, y2: 3, th: 0.12, material: 'brick' });
    S.devices.push({ id: 'd2', type: 'frame', name: 'Кл1', wallId: 'w2', t: 0.5, side: -1, z: 1.1, ...frameFromTemplate('switch1', null) });
    S.devices.push({ id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, z: null, x: 2, y: 1.5, power: 15, ip: 'IP20', group: null });
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'd1' }, { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.5, side: 1 }, { kind: 'ceiling', x: 1, y: 1 }] });
    S.cables.push({ id: 'c2', name: 'Каб2', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'ceiling', x: 1, y: 1 }, { kind: 'wall', wallId: 'w2', t: 0.5, z: 2.5, side: -1 }, { kind: 'device', deviceId: 'd2' }] });
    S.cables.push({ id: 'c3', name: 'Каб3', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'ceiling', x: 1, y: 1 }, { kind: 'device', deviceId: 'l1' }] });
    return S;
  }

  it('centres a device on the face shown', () => {
    const S = flat();
    expect(goToOnFace(S, face(S), { kind: 'device', id: 'd1' })).toEqual({ go: 'center', u: 1, z: 0.3 });
  });

  it('opens the wall and the face of a device elsewhere', () => {
    const S = flat();
    expect(goToOnFace(S, face(S), { kind: 'device', id: 'd2' })).toEqual({ go: 'face', wallId: 'w2', side: -1 });
    expect(goToOnFace(S, face(S, -1), { kind: 'device', id: 'd1' })).toEqual({ go: 'face', wallId: 'w1', side: 1 });
  });

  it('goes to the Plan for what is not on a wall', () => {
    const S = flat();
    expect(goToOnFace(S, face(S), { kind: 'device', id: 'l1' })).toEqual({ go: 'plan' });
    expect(goToOnFace(S, face(S), { kind: 'cable', id: 'c3' })).toEqual({ go: 'plan' });
  });

  it('centres a Cable on the face shown on its points there, else opens the face of its first point on a wall', () => {
    const S = flat();
    expect(goToOnFace(S, face(S), { kind: 'cable', id: 'c1' })).toEqual({ go: 'center', u: 1, z: 1.4 });
    expect(goToOnFace(S, face(S), { kind: 'cable', id: 'c2' })).toEqual({ go: 'face', wallId: 'w2', side: -1 });
  });

  it('centres the wall shown and opens another one', () => {
    const S = flat();
    expect(goToOnFace(S, face(S), { kind: 'wall', id: 'w1' })).toEqual({ go: 'center', u: 2, z: 1.25 });
    expect(goToOnFace(S, face(S), { kind: 'wall', id: 'w2' })).toEqual({ go: 'face', wallId: 'w2', side: 1 });
    expect(goToOnFace(S, null, { kind: 'device', id: 'd1' })).toEqual({ go: 'face', wallId: 'w1', side: 1 });
  });
});

describe('стената на точка от Трасето', () => {
  it('is the wall and face of a wall point or of a wall device, and none on the ceiling', () => {
    const S = room();
    S.devices.push({ id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, z: null, x: 2, y: 1.5, power: 15, ip: 'IP20', group: null });
    expect(faceOfPoint(S, { kind: 'wall', wallId: 'w1', t: 0.5, z: 1, side: -1 })).toEqual({ wallId: 'w1', side: -1 });
    expect(faceOfPoint(S, { kind: 'device', deviceId: 'd1' })).toEqual({ wallId: 'w1', side: 1 });
    expect(faceOfPoint(S, { kind: 'device', deviceId: 'l1' })).toBeNull();
    expect(faceOfPoint(S, { kind: 'ceiling', x: 1, y: 1 })).toBeNull();
    expect(faceOfPoint(S, null)).toBeNull();
  });
});

describe('поясите в Разгъвката', () => {
  it('shows the belts of the wall and the vertical of its devices while asked to, and nothing of them otherwise', () => {
    const S = room();
    expect(tags(renderElevation(scene(S)), 'rect').filter((r) => r.class === 'belt')).toEqual([]);
    const svg = renderElevation(scene(S, { belts: true }));
    // Наредба № 3 on a wall without doors: the belt over the floor (0–30 cm) and under the ceiling (220–250 cm)
    expect(tags(svg, 'rect').filter((r) => r.class === 'belt')).toEqual([
      expect.objectContaining({ x: '10', y: '240', width: '400', height: '30' }),
      expect.objectContaining({ x: '10', y: '20', width: '400', height: '30' }),
    ]);
    expect(tags(svg, 'line').some((l) => l['stroke-dasharray'] === '2 4' && l.x1 === '110')).toBe(true);
  });
});

describe('Отвори в Разгъвката', () => {
  /** wall С1 made стоманобетон, with an Отвор of 10 cm 3 m from its start at 2.3 m */
  function concrete(): Project {
    const p = room(); p.layout.walls[0]!.material = 'concrete';
    p.holes.push({ id: 'o1', name: 'О1', host: 'wall', hostId: 'w1', t: 0.75, z: 2.3, dia: 0.1, status: 'existing', reason: '' });
    return p;
  }

  it('draws an Отвор of the wall where it is, as big as it is, a разрешен one in the colour of a Предупреждение', () => {
    const p = concrete();
    expect(tags(renderElevation(scene(p)), 'circle').find((c) => c.cx === '310')).toMatchObject({ cy: '40', r: '5', stroke: '#fg' });
    p.holes[0]!.status = 'permitted';
    expect(tags(renderElevation(scene(p)), 'circle').find((c) => c.cx === '310')).toMatchObject({ stroke: '#warn' });
  });

  it('selects an Отвор before a Cable or the wall', () => {
    const p = concrete();
    expect(hitFace(p, face(p), 3.02, 2.3, 0.1)).toEqual({ kind: 'hole', id: 'o1' });
  });

  it('moves the selected Отвор over the face on the grid', () => {
    const p = concrete(), f = face(p);
    expect(pickFaceDrag(p, f, { kind: 'hole', id: 'o1' }, 3, 2.3, 0.1)).toEqual({ kind: 'hole', id: 'o1' });
    dragOnFace(p, f, { kind: 'hole', id: 'o1' }, 2.02, 1.52);
    expect([p.holes[0]!.t, p.holes[0]!.z]).toEqual([0.5, 1.5]);
  });

  it('puts an Отвор into the стоманобетонна стена at the click, and none into a brick one', () => {
    const p = concrete(), f = face(p);
    expect(holeOnFace(p, f, 1.02, 1.5)).toMatchObject({ at: { host: 'wall', hostId: 'w1' }, z: 1.5 });
    p.layout.walls[0]!.material = 'brick'; p.holes = [];
    expect(holeOnFace(p, face(p), 1, 1.5)).toBeNull();
  });

  it('fades the devices and the Cables in „Конструкция“ and selects neither', () => {
    const p = concrete();
    expect(renderElevation(scene(p, { mode: 'construction' }))).toContain('<g opacity="0.3">');
    expect(hitFace(p, face(p), 1, 0.3, 0.1, 'construction')).toBeNull();
  });

  it('fades what is not lighting in „Осветление“: a Рамка with a гнездо, not one with a ключ', () => {
    const p = concrete();
    expect(renderElevation(scene(p, { mode: 'route' }))).not.toContain('<g opacity="0.3">');
    expect(renderElevation(scene(p, { mode: 'lighting' }))).toContain('<g opacity="0.3">');
    for (const d of p.devices) if (d.type === 'frame') Object.assign(d, frameFromTemplate('switch1', null));
    expect(renderElevation(scene(p, { mode: 'lighting' }))).not.toContain('<g opacity="0.3">');
  });
});

describe('Греди и Колони в Разгъвката', () => {
  // wall С1 (0.12 thick, face 1 at y = 0.06); a Колона close up to it at 2 m, a Греда along it,
  // a Греда that ends on it at 3 m, and one far from it
  function built(): Project {
    const p = room();
    p.columns.push({ id: 'k1', name: 'К1', x: 2, y: 0.21, w: 0.3, d: 0.3, a: 0 });
    p.beams.push(
      { id: 'b1', name: 'Г1', x1: 0, y1: 0.185, x2: 1.5, y2: 0.185, w: 0.25, off: 0, depth: 0.35 },
      { id: 'b2', name: 'Г2', x1: 3, y1: 0.06, x2: 3, y2: 3, w: 0.2, off: 0, depth: 0.4 },
      { id: 'b3', name: 'Г3', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.25, off: 0, depth: 0.35 },
    );
    return p;
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;

  it('shows a Колона by the wall over its width from the floor to the ceiling, and the Греди along it and on it under the ceiling', () => {
    const p = built(), fs = faceStructure(p, face(p));
    expect(fs.columns.map((c) => [c.c.id, r2(c.u0), r2(c.u1), c.z0, c.z1])).toEqual([['k1', 1.85, 2.15, 0, 2.5]]);
    expect(fs.beams.map((b) => [b.b.id, r2(b.u0), r2(b.u1), r2(b.z0), b.z1])).toEqual([['b1', 0, 1.5, 2.15, 2.5], ['b2', 2.9, 3.1, 2.1, 2.5]]);
  });

  it('shows nothing of them on the other face', () => {
    const p = built();
    expect(faceStructure(p, face(p, -1))).toMatchObject({ columns: [], beams: [] });
  });

  it('puts an Отвор into the Колона or the Греда clicked, at the height clicked', () => {
    const p = built(), f = face(p);
    expect(holeOnFace(p, f, 2.1, 1.2)).toMatchObject({ at: { host: 'column', hostId: 'k1' }, z: 1.2 });
    const o = holeOnFace(p, f, 0.5, 2.3)!;
    expect(o).toMatchObject({ at: { host: 'beam', hostId: 'b1' }, z: 2.3 });
    expect(r2(o.x)).toBe(0.5);
  });

  it('shows, selects and moves an Отвор of a Колона on the face', () => {
    const p = built(), f = face(p);
    p.holes.push({ id: 'o1', name: 'О1', host: 'column', hostId: 'k1', t: 0.5, z: 1, dia: 0.05, status: 'existing', reason: '' });
    expect(faceStructure(p, f).holes.map((o) => [o.o.id, r2(o.u), o.z])).toEqual([['o1', 2, 1]]);
    expect(hitFace(p, f, 2, 1.02, 0.1, 'construction')).toEqual({ kind: 'hole', id: 'o1' });
    dragOnFace(p, f, { kind: 'hole', id: 'o1' }, 2.1, 1.52);
    expect([r2(p.holes[0]!.t), p.holes[0]!.z]).toEqual([0.83, 1.5]);
  });

  it('selects a Колона or a Греда on the face in „Конструкция“', () => {
    const p = built(), f = face(p);
    expect(hitFace(p, f, 2, 1, 0.1, 'construction')).toEqual({ kind: 'column', id: 'k1' });
    expect(hitFace(p, f, 0.7, 2.4, 0.1, 'construction')).toEqual({ kind: 'beam', id: 'b1' });
  });

  it('puts what is drawn on the face in front of it: 15 cm out for a Колона of 30 cm', () => {
    const p = built();
    expect(inFrontOfFace(face(p), 1, 0.15)).toEqual({ x: 1, y: 0.21 });
    const back = inFrontOfFace(face(p, -1), 1, 0.15);
    expect([back.x, Math.round(back.y * 100) / 100]).toEqual([3, -0.21]);
  });

  it('draws them on the face: the Колона filled, the Греда dashed', () => {
    const svg = renderElevation(scene(built()));
    expect(tags(svg, 'rect').find((r) => r['data-k'] === 'k1')).toMatchObject({ x: '195', y: '20', width: '30', height: '250' });
    expect(tags(svg, 'rect').find((r) => r['data-k'] === 'b1')).toMatchObject({ x: '10', y: '20', width: '150', height: '35', 'stroke-dasharray': '8 4' });
  });
});

describe('Обшивки и Забранени зони в Разгъвката', () => {
  // an Обшивка in front of face 1 of С1 from 1 m to 3 m, and a Забранена зона on face −1 from 0.4 m to 1.2 m, 50–150 cm high
  function built(): Project {
    const p = room();
    p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: true });
    p.zones.push({ id: 'z1', name: 'ЗЗ1', reason: 'тръби', on: 'wall', wallId: 'w1', side: -1, t1: 0.1, t2: 0.3, z1: 0.5, z2: 1.5 });
    return p;
  }
  const r2 = (v: number) => Math.round(v * 100) / 100;

  it('shows the Обшивка on its face from the floor to the ceiling, and the Забранена зона on its own face, seen from there', () => {
    const p = built();
    expect(faceCavities(p, face(p)).linings.map((b) => [b.l.id, r2(b.u0), r2(b.u1), b.z0, b.z1])).toEqual([['p1', 1, 3, 0, 2.5]]);
    expect(faceCavities(p, face(p)).zones).toEqual([]);
    expect(faceCavities(p, face(p, -1)).zones.map((b) => [b.z.id, r2(b.u0), r2(b.u1), b.z0, b.z1])).toEqual([['z1', 2.8, 3.6, 0.5, 1.5]]);
  });

  it('selects them on their face in „Конструкция“, the Забранена зона over the Обшивка', () => {
    const p = built();
    p.zones.push({ id: 'z2', name: 'ЗЗ2', reason: '', on: 'wall', wallId: 'w1', side: 1, t1: 0.4, t2: 0.6, z1: 1, z2: 2 });
    expect(hitFace(p, face(p), 1.5, 0.5, 0.1, 'construction')).toEqual({ kind: 'lining', id: 'p1' });
    expect(hitFace(p, face(p), 2, 1.5, 0.1, 'construction')).toEqual({ kind: 'zone', id: 'z2' });
    // „Кое?“ offers both
    expect(hitFaceAll(p, face(p), 2, 1.5, 0.1, 'construction')).toEqual([{ kind: 'zone', id: 'z2' }, { kind: 'lining', id: 'p1' }]);
  });

  it('drags an end of the selected Обшивка along the face, on the grid', () => {
    const p = built(), f = face(p), sel = { kind: 'lining' as const, id: 'p1' };
    const d = pickFaceDrag(p, f, sel, 3.02, 1, 0.1);
    expect(d).toEqual({ kind: 'liningEnd', id: 'p1', end: 2 });
    dragOnFace(p, f, d!, 3.47, 1, { tol: 0.1, profile: 'n3', snap: true });
    expect(p.linings[0]!.t2).toBeCloseTo(0.875);
    expect(pickFaceDrag(p, f, sel, 2, 1, 0.1)).toBeNull();
  });

  it('drags an edge of the selected Забранена зона: its top, or its end along the face', () => {
    const p = built(), f = face(p, -1), sel = { kind: 'zone' as const, id: 'z1' };
    expect(pickFaceDrag(p, f, sel, 3.2, 1.52, 0.1)).toEqual({ kind: 'zoneEdge', id: 'z1', edge: 'z2' });
    dragOnFace(p, f, { kind: 'zoneEdge', id: 'z1', edge: 'z2' }, 3.2, 1.83, { tol: 0.1, profile: 'n3', snap: true });
    expect(p.zones[0]).toMatchObject({ z2: 1.85 });
    // seen from face −1 the wall runs right to left: its start is on the right
    expect(pickFaceDrag(p, f, sel, 3.61, 1, 0.1)).toEqual({ kind: 'zoneEdge', id: 'z1', edge: 't1' });
  });

  it('draws them: the Обшивка pale and dashed, the Забранена зона in red', () => {
    const p = built();
    expect(tags(renderElevation(scene(p)), 'rect').find((r) => r['data-k'] === 'p1')).toMatchObject({ x: '110', y: '20', width: '200', height: '250' });
    expect(tags(renderElevation(scene(p, { side: -1 })), 'rect').find((r) => r['data-k'] === 'z1')).toMatchObject({ x: '290', y: '120', width: '80', height: '100', fill: '#bad' });
  });
});
