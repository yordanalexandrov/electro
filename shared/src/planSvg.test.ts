import { describe, expect, it } from 'vitest';
import { emptyProject, type CablePoint, type Project } from './index.ts';
import { frameFromTemplate, type FrameTemplateId } from './frames.ts';
import { renderPlan, type PlanScene } from './planSvg.ts';

const colors = {
  paper: '#paper', gm: '#gm', gM: '#gM', fg: '#fg', muted: '#muted', wall: '#wall', wall3: '#wall3',
  acc: '#acc', dev: '#dev', floor: '#floor', bad: '#bad', warn: '#warn', font: '"Sans",sans-serif', mono: 'Mono',
};

// One 4 m wall along the x axis, ceiling at 2.6 m.
function room(): Project {
  const p = emptyProject();
  p.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  return p;
}

/** 50 px per metre, origin at (10, 20): a wall end at (4, 0) is at (210, 20) on screen. */
function scene(S: Project, over: Partial<PlanScene> = {}): PlanScene {
  return {
    S, view: { s: 50, ox: 10, oy: 20 }, W: 400, H: 300, colors,
    sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: false, draftColor: '#draft',
    ...over,
  };
}
/** Every element of one tag, as its attribute map. */
function tags(svg: string, tag: string): Record<string, string>[] {
  return [...svg.matchAll(new RegExp(`<${tag}\\b([^>]*)>`, 'g'))].map((m) =>
    Object.fromEntries([...m[1]!.matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1]!, a[2]!])));
}
function texts(svg: string): string[] { return [...svg.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!); }

describe('Планът като SVG', () => {
  it('draws a wall as a line as thick as the wall, in the wall colour', () => {
    const svg = renderPlan(scene(room()));
    const wall = tags(svg, 'line').find((l) => l.stroke === '#wall')!;
    expect(wall).toMatchObject({ x1: '10', y1: '20', x2: '210', y2: '20', 'stroke-width': '6', 'stroke-linecap': 'square' });
  });

  it('draws where a gone wall was as a thin red dash, not as a wall (§14 т. 14)', () => {
    const p = room();
    p.goneWalls.push({ id: 'w9', name: 'С9', x1: 0, y1: 1, x2: 4, y2: 1, th: 0.12, material: 'brick' });
    const gone = tags(renderPlan(scene(p)), 'line').filter((l) => l['data-gone-wall']);
    expect(gone).toEqual([expect.objectContaining({ x1: '10', y1: '70', x2: '210', y2: '70', stroke: '#bad', 'stroke-dasharray': '6 4' })]);
  });

  it('draws the selected wall in the accent colour with a handle on each end', () => {
    const svg = renderPlan(scene(room(), { sel: { kind: 'wall', id: 'w1' } }));
    expect(tags(svg, 'line').filter((l) => l.stroke === '#wall')).toHaveLength(0);
    expect(tags(svg, 'line').find((l) => l.stroke === '#acc')).toMatchObject({ x1: '10', x2: '210' });
    const handles = tags(svg, 'circle').filter((c) => c.r === '5');
    expect(handles.map((c) => [c.cx, c.cy])).toEqual([['10', '20'], ['210', '20']]);
  });

  it('draws the handles as big as the last pointer wants them (§16 т. 3)', () => {
    const sel = { kind: 'wall', id: 'w1' } as const;
    const r = (handle: number) => tags(renderPlan(scene(room(), { sel, handle })), 'circle').map((c) => c.r);
    expect(r(8)).toEqual(['5', '5']); // a mouse: 8 px across, with the stroke
    expect(r(12)).toEqual(['7', '7']); // a pen
    expect(r(20)).toEqual(['11', '11']); // a finger
  });

  it('draws no handles in Телефонна подредба, where nothing is moved (§16 т. 9)', () => {
    expect(tags(renderPlan(scene(room(), { sel: { kind: 'wall', id: 'w1' }, handle: 0 })), 'circle')).toHaveLength(0);
    const p = room(); p.columns.push({ id: 'k1', name: 'К1', x: 1, y: 1, w: 0.4, d: 0.2, a: 0 });
    expect(tags(renderPlan(scene(p, { sel: { kind: 'column', id: 'k1' }, handle: 0 })), 'rect').filter((r) => r.class === 'handle')).toHaveLength(0);
  });

  it('labels a wall with its name and length once zoomed in enough', () => {
    expect(texts(renderPlan(scene(room())))).toContain('С1 · 4,00 м');
    expect(texts(renderPlan(scene(room(), { view: { s: 25, ox: 0, oy: 0 } })))).not.toContain('С1 · 4,00 м');
  });

  describe('Конструкция', () => {
    const beam = { id: 'b1', name: 'Г1', x1: 0, y1: 2, x2: 4, y2: 2, w: 0.2, off: 0, depth: 0.35 };
    const column = { id: 'k1', name: 'К1', x: 1, y: 1, w: 0.4, d: 0.2, a: 0 };

    it('draws a стоманобетонна стена darker and a гипсокартонена one dashed', () => {
      const p = room(); p.layout.walls[0]!.material = 'concrete';
      expect(tags(renderPlan(scene(p)), 'line').find((l) => l.x2 === '210')).toMatchObject({ stroke: '#fg' });
      p.layout.walls[0]!.material = 'drywall';
      expect(tags(renderPlan(scene(p)), 'line').find((l) => l.x2 === '210')).toMatchObject({ stroke: '#muted', 'stroke-dasharray': '6 3' });
    });

    it('draws a Греда as its dashed outline under the ceiling, with its name', () => {
      const p = room(); p.beams.push(beam);
      const svg = renderPlan(scene(p));
      expect(tags(svg, 'polygon').find((g) => g['stroke-dasharray'])).toMatchObject({ points: '10,125 210,125 210,115 10,115' });
      expect(texts(svg)).toContain('Г1');
    });

    it('draws a Колона filled, with its corners as handles when selected', () => {
      const p = room(); p.columns.push(column);
      const svg = renderPlan(scene(p, { sel: { kind: 'column', id: 'k1' } }));
      expect(tags(svg, 'polygon').find((g) => g.fill === '#wall')).toMatchObject({ points: '50,65 70,65 70,75 50,75' });
      expect(tags(svg, 'rect').filter((r) => r.class === 'handle')).toHaveLength(4);
    });

    it('draws the ends of a selected Греда as handles', () => {
      const p = room(); p.beams.push(beam);
      const handles = tags(renderPlan(scene(p, { sel: { kind: 'beam', id: 'b1' } })), 'rect').filter((r) => r.class === 'handle');
      expect(handles.map((h) => [Number(h.x) + Number(h.width) / 2, Number(h.y) + Number(h.height) / 2])).toEqual([[10, 120], [210, 120]]);
    });

    it('draws an Отвор as a ring, a разрешен one in the colour of a Предупреждение', () => {
      const p = room(); p.beams.push(beam);
      p.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.4, dia: 0.1, status: 'existing', reason: '' });
      expect(tags(renderPlan(scene(p)), 'circle').find((c) => c.cx === '110' && c.cy === '120')).toMatchObject({ stroke: '#fg' });
      p.holes[0]!.status = 'permitted';
      expect(tags(renderPlan(scene(p)), 'circle').find((c) => c.cx === '110' && c.cy === '120')).toMatchObject({ stroke: '#warn' });
    });

    it('draws an Окачен таван as its outline with its name and height, and its corners as handles when selected', () => {
      const p = room(); p.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[0, 1], [2, 1], [2, 3], [0, 3]], h: 2.4, insulation: false });
      const svg = renderPlan(scene(p, { sel: { kind: 'ceiling', id: 't1' } }));
      expect(tags(svg, 'polygon').find((g) => g['data-ceiling'] === 't1')).toMatchObject({ points: '10,70 110,70 110,170 10,170', stroke: '#acc' });
      expect(texts(svg)).toContain('ОТ1 · 240 см');
      expect(tags(svg, 'rect').filter((r) => r.class === 'handle')).toHaveLength(4);
    });

    it('draws an Обшивка as a strip in front of its face, and a Забранена зона in red', () => {
      const p = room();
      p.linings.push({ id: 'p1', name: 'ПО1', wallId: 'w1', side: 1, t1: 0.25, t2: 0.75, depth: 0.05, insulation: false });
      p.zones.push({ id: 'z1', name: 'ЗЗ1', reason: '', on: 'floor', x1: 1, y1: 1, x2: 2, y2: 2 });
      const svg = renderPlan(scene(p));
      expect(tags(svg, 'polygon').find((g) => g['data-lining'] === 'p1')).toMatchObject({ points: '60,23 160,23 160,26.13 60,26.13' });
      expect(tags(svg, 'polygon').find((g) => g['data-zone-id'] === 'z1')).toMatchObject({ points: '60,70 110,70 110,120 60,120', fill: '#bad' });
    });

    it('draws an Окачен таван being drawn up to the pointer', () => {
      const p = room();
      const svg = renderPlan(scene(p, { draft: { type: 'ceiling', pts: [{ x: 0, y: 1 }, { x: 2, y: 1 }] }, snap: { x: 2, y: 3 } }));
      expect(tags(svg, 'polygon').find((g) => g['stroke-dasharray'] === '12 4 2 4')).toMatchObject({ points: '10,70 110,70 110,170' });
    });

    it('fades the Кабели and the устройства in „Конструкция“', () => {
      const p = room(); p.devices.push({ id: 'd1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1, z: null, power: 15, ip: 'IP20', group: null });
      expect(renderPlan(scene(p, { mode: 'construction' }))).toContain('<g opacity="0.3">');
      expect(renderPlan(scene(p, { mode: 'route' }))).not.toContain('<g opacity="0.3">');
    });
  });

  describe('„Осветление“', () => {
    /** A двуклавишен ключ Кл1 on the wall, its Клавиш 1 in the група Хол with the lamp Л1; Клавиш 2 in none; Л2 in none; a Кабел. */
    function lit(): Project {
      const p = room();
      p.groups.push({ id: 'g1', name: 'Хол', color: '#e6194b' });
      p.devices.push(
        { id: 's', type: 'frame', name: 'Кл1', wallId: 'w1', t: 0.5, side: 1, z: 1, ...frameFromTemplate('switch2', null) },
        { id: 'l1', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 1, y: 2, z: null, power: 15, ip: 'IP20', group: 'g1' },
        { id: 'l2', type: 'light', kind: 'pendant', name: 'Л2', wallId: null, x: 3, y: 2, z: null, power: 15, ip: 'IP20', group: null },
      );
      const s = p.devices[0]!; if (s.type === 'frame' && s.modules[0]!.kind === 'switch') s.modules[0]!.keys[0]!.group = 'g1';
      p.cables.push({ id: 'c', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 's' }, { kind: 'device', deviceId: 'l2' }] });
      return p;
    }
    const keys = (svg: string) => tags(svg, 'rect').filter((r) => r['data-key']);

    it('brings the Клавиши out of the Рамка as numbered squares in the colour of their група, an empty one dashed red', () => {
      const svg = renderPlan(scene(lit(), { mode: 'lighting' }));
      expect(keys(svg).map((r) => [r['data-key'], r.fill, r.stroke, r['stroke-dasharray']])).toEqual([
        ['s:0:0', '#e6194b', '#fg', undefined],
        ['s:0:1', '#dev', '#bad', '3 2'],
      ]);
      expect(texts(svg)).toEqual(expect.arrayContaining(['1', '2']));
    });

    it('runs a dashed line from each Клавиш to the lamps it switches', () => {
      const svg = renderPlan(scene(lit(), { mode: 'lighting' }));
      const dashes = tags(svg, 'line').filter((l) => l['data-link']);
      expect(dashes.map((l) => [l['data-link'], l.stroke, l['stroke-dasharray']])).toEqual([['s:0:0-l1', '#e6194b', '5 4']]);
      // it ends at the lamp: (1, 2) m on screen
      expect([dashes[0]!.x2, dashes[0]!.y2]).toEqual(['60', '120']);
    });

    it('fades what is not lighting: the Кабели', () => {
      const svg = renderPlan(scene(lit(), { mode: 'lighting' }));
      const at = svg.indexOf('stroke="#cab"');
      expect(svg.lastIndexOf('<g opacity="0.2">', at)).toBeGreaterThan(-1);
      expect(renderPlan(scene(lit(), { mode: 'route' }))).not.toContain('<g opacity="0.2">');
    });

    it('fades what „Покажи“ is not on, in „Трасе“ too, and does not draw it with „Скрий другите“', () => {
      const cable = 'stroke="#cab"', focus = new Set(['l1']);
      expect(renderPlan(scene(lit(), { mode: 'route', focus }))).toMatch(/<g opacity="0.2">.*stroke="#cab"/);
      const hidden = renderPlan(scene(lit(), { mode: 'route', focus, hideOthers: true }));
      expect([hidden.includes(cable), hidden.includes('Л1'), hidden.includes('Л2')]).toEqual([false, true, false]);
      expect(renderPlan(scene(lit(), { mode: 'route', focus: null, hideOthers: true }))).toContain(cable);
    });

    it('keeps the Кабели of an осветителна Верига', () => {
      const p = lit();
      p.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.1, side: 1, z: 1.5 });
      p.breakers.push({ id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 10, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
      p.circuits.push({ id: 'V', breakerId: 'Q1', name: '', kc: null });
      p.cables[0]!.circuitId = 'V';
      // the Кабел reaches only the lamp Л2 and the ключ: the Верига is осветителна, and it is drawn as it is
      expect(renderPlan(scene(p, { mode: 'lighting' }))).not.toContain('<g opacity="0.2"><line');
    });

    it('marks the active Клавиш', () => {
      const svg = renderPlan(scene(lit(), { mode: 'lighting', litKey: { frameId: 's', module: 0, key: 1 } }));
      expect(keys(svg).find((r) => r['data-key'] === 's:0:1')).toMatchObject({ stroke: '#acc', 'stroke-width': '3' });
    });

    it('in „Трасе“ draws the dashes of the група of the selected ключ or lamp only', () => {
      expect(renderPlan(scene(lit(), { mode: 'route' }))).not.toContain('data-link');
      for (const id of ['s', 'l1']) {
        const svg = renderPlan(scene(lit(), { mode: 'route', sel: { kind: 'device', id } }));
        expect(tags(svg, 'line').filter((l) => l['data-link']).map((l) => l['data-link'])).toEqual(['s:0:0-l1']);
        expect(keys(svg)).toEqual([]);
        // with no squares, the dash starts at the Рамка: 2 m along the wall, 0.17 m off it
        expect(tags(svg, 'line').filter((l) => l['data-link']).map((l) => [l.x1, l.y1])).toEqual([['110', '28.5']]);
      }
      expect(renderPlan(scene(lit(), { mode: 'route', sel: { kind: 'device', id: 'l2' } }))).not.toContain('data-link');
    });
  });

  describe('the layout', () => {
    it('fills a Room on the floor and writes its area in the middle', () => {
      const p = room(); p.layout.rooms.push({ id: 'r1', name: '', kind: null, bonding: false, area: 4, pts: [[0, 0], [2, 0], [2, 2], [0, 2]] });
      const svg = renderPlan(scene(p));
      expect(tags(svg, 'polygon')[0]).toMatchObject({ points: '10,20 110,20 110,120 10,120', fill: '#floor', 'fill-opacity': '0.75' });
      expect(tags(svg, 'text').find((t) => t.x === '60' && t.y === '70')).toBeDefined();
      expect(texts(svg)).toContain('4,00 м²');
    });

    it('draws the zones 0/1/2 around a вана with their layer on, and nothing of them with it off', () => {
      const p = room(); p.layout.furniture.push({ name: 'Вана', x: 1, y: 0.41, w: 1.7, d: 0.7, h: 0.55 });
      const zones = (svg: string) => tags(svg, 'polygon').filter((t) => t['data-zone']);
      expect(zones(renderPlan(scene(p)))).toEqual([]);
      const on = zones(renderPlan(scene(p, { bathZones: true })));
      expect(on.map((t) => t['data-zone'])).toEqual(['2', '1']);
      expect(on[1]!.points).toBe('17.5,23 102.5,23 102.5,58 17.5,58');
    });

    it('names a Стая over its area, and outlines it when selected or marked', () => {
      const p = room(); p.layout.rooms.push({ id: 'r1', name: 'Баня', kind: null, bonding: false, area: 4, pts: [[0, 0], [2, 0], [2, 2], [0, 2]] });
      expect(texts(renderPlan(scene(p)))).toEqual(expect.arrayContaining(['Баня', '4,00 м²']));
      expect(tags(renderPlan(scene(p, { sel: { kind: 'room', id: 'r1' } })), 'polygon')[0]).toMatchObject({ stroke: '#acc' });
      const marked = renderPlan(scene(p, { marks: new Map([['r1', 'warning']]) }));
      expect(tags(marked, 'polygon')[0]).toMatchObject({ stroke: '#warn' });
      expect(tags(marked, 'circle').filter((c) => c.fill === '#warn')).toHaveLength(1);
    });

    it('outlines furniture dashed, turned by its angle, and names it when zoomed in', () => {
      const p = emptyProject(); p.layout.furniture.push({ name: 'Легло', x: 1, y: 1, w: 2, d: 1, h: 0.5, a: Math.PI / 2 });
      const at = (s: number) => renderPlan(scene(p, { view: { s, ox: 0, oy: 0 } }));
      expect(tags(at(50), 'rect').find((r) => r['stroke-dasharray'] === '3 3')).toMatchObject({ x: '-50', y: '-25', width: '100', height: '50', transform: 'translate(50 50) rotate(90)' });
      expect(texts(at(50))).not.toContain('Легло');
      expect(texts(at(60))).toContain('Легло');
    });

    it('cuts a door out of its wall and marks it in the accent colour', () => {
      const p = room(); p.layout.doors.push({ id: 'o1', wallId: 'w1', t: 0.5, w: 1, h: 2, kind: 'door', z: 0 });
      const lines = tags(renderPlan(scene(p)), 'line');
      expect(lines.find((l) => l.stroke === '#paper')).toMatchObject({ x1: '85', x2: '135', 'stroke-width': '8', 'stroke-linecap': 'butt' });
      expect(lines.find((l) => l.stroke === '#acc')).toMatchObject({ x1: '85', x2: '135', 'stroke-width': '2' });
    });

    it('draws the grid every 10 cm when zoomed in, every 50 cm when not, metres stronger', () => {
      const grid = (s: number) => tags(renderPlan(scene(emptyProject(), { showGrid: true, W: 98, H: 98, view: { s, ox: 0, oy: 0 } })), 'line').filter((l) => l.stroke === '#gm' || l.stroke === '#gM');
      expect(grid(40)).toHaveLength(2 * 25); // 0 to 2.4 m both ways
      expect(grid(40).filter((l) => l.stroke === '#gM')).toHaveLength(2 * 3);
      expect(grid(20)).toHaveLength(2 * 10); // 0 to 4.5 m
      expect(tags(renderPlan(scene(emptyProject())), 'line').filter((l) => l.stroke === '#gm')).toHaveLength(0);
    });

    it('marks the origin with a small cross on the paper', () => {
      const svg = renderPlan(scene(emptyProject()));
      expect(tags(svg, 'rect')[0]).toMatchObject({ width: '400', height: '300', fill: '#paper' });
      expect(tags(svg, 'path').find((x) => x.stroke === '#gM')).toMatchObject({ d: 'M2 20H18M10 12V28' });
    });
  });

  describe('a device', () => {
    function withSocket(tpl: FrameTemplateId = 'socket1'): Project {
      const p = room();
      p.devices.push({ id: 'd1', type: 'frame', name: 'К1', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...frameFromTemplate(tpl, null) });
      return p;
    }

    it('is a glyph turned to face away from its wall, with its name and height below', () => {
      const svg = renderPlan(scene(withSocket(), { view: { s: 100, ox: 0, oy: 0 } }));
      // 0.11 m off the face of the 12 cm wall, r = 12 px at 100 px per metre
      const g = tags(svg, 'g').find((x) => x.transform?.startsWith('translate(200 17)'))!;
      expect(g.transform).toBe('translate(200 17) rotate(0)');
      expect(tags(svg, 'circle').find((c) => c.r === '12')).toMatchObject({ fill: '#dev', stroke: '#fg' });
      expect(texts(svg)).toEqual(expect.arrayContaining(['К1', '30 см']));
    });

    it('is haloed when selected', () => {
      const svg = renderPlan(scene(withSocket(), { sel: { kind: 'device', id: 'd1' } }));
      expect(tags(svg, 'circle').find((c) => c.fill === '#acc')).toMatchObject({ r: '11.4', 'fill-opacity': '0.3' });
    });

    it('hides its name with the labels or when zoomed out', () => {
      expect(texts(renderPlan(scene(withSocket(), { showLabels: false })))).not.toContain('К1');
      expect(texts(renderPlan(scene(withSocket(), { view: { s: 30, ox: 0, oy: 0 } })))).not.toContain('К1');
    });

    it('has another glyph for a Луна than for a Пендел: only the Пендел has a cross', () => {
      const crosses = (kind: 'pendant' | 'downlight') => {
        const p = emptyProject(); p.devices.push({ id: 'l', type: 'light', kind, name: 'Л1', wallId: null, x: 1, y: 1, z: null, power: 15, ip: 'IP20', group: null });
        return tags(renderPlan(scene(p, { showLabels: false })), 'path').length;
      };
      expect(crosses('pendant') - crosses('downlight')).toBe(1);
    });

    it('has a glyph for every type, the panel marked „Т“', () => {
      const p = emptyProject();
      const at = { wallId: null, x: 1, y: 1, z: null };
      p.devices.push(
        { id: 'panel', type: 'panel', name: 'panel', ...at }, { id: 'box', type: 'box', name: 'box', ...at },
        { id: 'frame', type: 'frame', name: 'frame', ...at, ...frameFromTemplate('socket1', null) }, { id: 'light', type: 'light', kind: 'pendant', name: 'light', ...at, power: 15, ip: 'IP20', group: null },
      );
      const svg = renderPlan(scene(p, { showLabels: false }));
      expect(texts(svg)).toEqual(['Т']);
      expect(tags(svg, 'g').filter((g) => g.transform)).toHaveLength(4);
    });

    it('shows the Модули of a Рамка side by side along its wall', () => {
      const svg = renderPlan(scene(withSocket('switchSocket'), { view: { s: 100, ox: 0, oy: 0 } }));
      expect(tags(svg, 'circle').filter((c) => c.stroke === '#fg').map((c) => [c.cx, c.r])).toEqual([['-14.4', '9.6'], ['14.4', '12']]);
    });

    it('shows a LAN розетка as a triangle at its place in the row, neither a гнездо nor a ключ', () => {
      const p = withSocket('switchSocket'), d = p.devices.at(-1)!;
      const glyphs = () => {
        const svg = renderPlan(scene(p, { view: { s: 100, ox: 0, oy: 0 }, showLabels: false }));
        return { circles: tags(svg, 'circle').filter((c) => c.stroke === '#fg').map((c) => c.cx), lan: tags(svg, 'path').filter((x) => x['data-module'] === 'lan').map((x) => x.d!.split(' ')[0]) };
      };
      expect(glyphs()).toEqual({ circles: ['-14.4', '14.4'], lan: [] });
      if (d.type === 'frame') { d.slots = 3; d.modules.splice(1, 0, { kind: 'lan', size: 1 }); }
      // between the ключ and the гнездо, its apex on the middle of the Рамка
      expect(glyphs()).toEqual({ circles: ['-28.8', '28.8'], lan: ['M0'] });
      if (d.type === 'frame') d.modules.unshift(...d.modules.splice(1, 1));
      expect(glyphs()).toEqual({ circles: ['0', '28.8'], lan: ['M-28.8'] });
    });

    it('shows a Рамка without Модули as a dashed frame', () => {
      const p = withSocket(); const d = p.devices[0]!; if (d.type === 'frame') d.modules = [];
      expect(tags(renderPlan(scene(p)), 'rect').find((x) => x['stroke-dasharray'] === '3 2')).toBeDefined();
    });

    it('has an outline and a badge in the colour of its mark: red, yellow, grey', () => {
      for (const [mark, colour] of [['error', '#bad'], ['warning', '#warn'], ['accepted', '#muted']] as const) {
        const svg = renderPlan(scene(withSocket(), { marks: new Map([['d1', mark]]) }));
        expect(tags(svg, 'circle').filter((c) => c.stroke === colour && c.fill === 'none'), mark).toHaveLength(1);
        expect(tags(svg, 'circle').filter((c) => c.fill === colour), mark).toHaveLength(1);
      }
      expect(tags(renderPlan(scene(withSocket())), 'circle').filter((c) => c.stroke === '#bad' || c.fill === '#bad')).toEqual([]);
    });

    it('has a yellow dot with a Нерешена стойност, and keeps the outline for the Проверки (§11 т. 4)', () => {
      const svg = renderPlan(scene(withSocket(), { dots: new Set(['d1']) }));
      expect(tags(svg, 'circle').filter((c) => 'data-unresolved' in c)).toHaveLength(1);
      expect(tags(svg, 'circle').filter((c) => c.fill === 'none')).toEqual([]);
      expect(tags(renderPlan(scene(withSocket())), 'circle').filter((c) => 'data-unresolved' in c)).toEqual([]);
    });
  });

  describe('a Cable', () => {
    // up the wall at x = 1, across the ceiling to (1, 2), then (3, 2)
    function cabled(): Project {
      const p = room();
      p.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points: [
        { kind: 'wall', wallId: 'w1', t: 0.25, z: 1.1, side: 1 },
        { kind: 'wall', wallId: 'w1', t: 0.25, z: 2.6, side: 1 },
        { kind: 'ceiling', x: 1, y: 2 },
        { kind: 'ceiling', x: 3, y: 2 },
      ] });
      return p;
    }
    const segments = (svg: string) => tags(svg, 'line').filter((l) => l.stroke === '#cab');

    it('runs dashed along the ceiling and skips the riser, which has no length on the Plan', () => {
      const seg = segments(renderPlan(scene(cabled())));
      expect(seg).toHaveLength(2);
      expect(seg.every((l) => l['stroke-dasharray'] === '7 5' && l['stroke-width'] === '2.2')).toBe(true);
    });

    it('marks the points where it changes height as risers', () => {
      const pts = tags(renderPlan(scene(cabled())), 'circle').filter((c) => c.stroke === '#cab');
      expect(pts.map((c) => c.r)).toEqual(['5', '5', '3', '3']);
      expect(tags(renderPlan(scene(cabled())), 'circle').filter((c) => c.fill === '#cab' && c.r === '1.5')).toHaveLength(2);
    });

    it('is highlighted when selected and shows the height of its wall points', () => {
      const svg = renderPlan(scene(cabled(), { sel: { kind: 'cable', id: 'c1' } }));
      expect(tags(svg, 'line').filter((l) => l.stroke === '#acc' && l['stroke-width'] === '7')).toHaveLength(2);
      expect(segments(svg).every((l) => l['stroke-width'] === '3')).toBe(true);
      expect(texts(svg)).toContain('110');
    });

    it('has an outline along every segment and one badge in the colour of its mark', () => {
      const svg = renderPlan(scene(cabled(), { marks: new Map([['c1', 'warning']]) }));
      expect(tags(svg, 'line').filter((l) => l.stroke === '#warn')).toHaveLength(2);
      expect(tags(svg, 'circle').filter((c) => c.fill === '#warn')).toHaveLength(1);
    });
  });

  describe('colour „по Верига“', () => {
    /** Табло T feeds the lamp L on the Верига V1 (Каб1) and the lamp M on V2 (Каб2); Каб3 to N has no Верига. */
    function fed(): Project {
      const p = room();
      const lamp = (id: string, x: number) => ({ id, type: 'light' as const, kind: 'pendant' as const, name: id, wallId: null, x, y: 2, z: null, power: 15, ip: 'IP20', group: null });
      p.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.5, side: 1, z: 1.5 }, lamp('L', 1), lamp('M', 3), lamp('N', 2));
      p.breakers.push({ id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 10, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
      p.circuits.push({ id: 'V1', breakerId: 'Q1', name: '', kc: null }, { id: 'V2', breakerId: 'Q1', name: '', kc: null });
      const cable = (id: string, to: string, circuitId: string | null) => ({ id, name: id, kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId, points: [{ kind: 'device' as const, deviceId: 'T' }, { kind: 'device' as const, deviceId: to }] });
      p.cables.push(cable('Каб1', 'L', 'V1'), cable('Каб2', 'M', 'V2'), cable('Каб3', 'N', null));
      return p;
    }
    /** What is inside each `<g opacity="0.2">`, up to its own `</g>`. */
    function fadedGroups(svg: string): string[] {
      const out: string[] = [];
      for (let at = svg.indexOf('<g opacity="0.2">'); at >= 0; at = svg.indexOf('<g opacity="0.2">', at + 1)) {
        let depth = 0, i = at;
        for (const m of svg.slice(at).matchAll(/<g\b|<\/g>/g)) { depth += m[0] === '</g>' ? -1 : 1; if (!depth) { i = at + m.index!; break; } }
        out.push(svg.slice(at + '<g opacity="0.2">'.length, i));
      }
      return out;
    }
    const strokes = (svg: string) => tags(svg, 'line').filter((l) => l['stroke-width'] === '2.2' || l['stroke-width'] === '3').map((l) => l.stroke);

    it('draws every Cable in the colour of its Верига, and one without a Верига muted', () => {
      const svg = renderPlan(scene(fed(), { colorBy: 'circuit' }));
      const [a, b, c] = strokes(svg);
      expect(a).toMatch(/^#[0-9a-f]{6}$/);
      expect(b).toMatch(/^#[0-9a-f]{6}$/);
      expect(a).not.toBe(b);
      expect(c).toBe('#muted');
      expect(strokes(renderPlan(scene(fed())))).toEqual(['#cab', '#cab', '#cab']);
    });

    it('draws every Cable in the colour of its сечение „по сечение“, and in its own colour otherwise', () => {
      const p = fed();
      p.cables[1]!.section = 2.5;
      expect(strokes(renderPlan(scene(p, { colorBy: 'section' })))).toEqual(['#d98a2b', '#2f7fd9', '#d98a2b']);
    });

    it('colours the selected Верига and fades the rest', () => {
      const svg = renderPlan(scene(fed(), { sel: { kind: 'circuit', id: 'V1' } }));
      expect(strokes(svg)[0]).not.toBe('#cab');
      const faded = fadedGroups(svg);
      // Каб2, Каб3 and the lamps M and N fade; Каб1, the Табло and L do not
      expect(faded).toHaveLength(4);
      expect(texts(faded.join(''))).toEqual(['M', 'N']);
    });
  });

  describe('drafting', () => {
    it('draws the wall being drawn up to the pointer, with the length of its last stretch', () => {
      const svg = renderPlan(scene(emptyProject(), { draft: { type: 'wall', pts: [{ x: 0, y: 0 }, { x: 2, y: 0 }] }, snap: { x: 2, y: 1.5, label: '' } }));
      expect(tags(svg, 'polyline')[0]).toMatchObject({ points: '10,20 110,20 110,95', stroke: '#acc', 'stroke-opacity': '0.7', 'stroke-width': '6' });
      expect(texts(svg)).toContain('1,50 м');
      expect(tags(svg, 'circle').filter((c) => c.r === '4')).toHaveLength(2); // the corners set so far
    });

    it('draws the Cable being drawn in the colour of its type, up to the pointer', () => {
      const svg = renderPlan(scene(emptyProject(), { draft: { type: 'cable', pts: [{ kind: 'ceiling', x: 0, y: 0 }], segs: [] }, snap: { kind: 'ceiling', x: 2, y: 0, label: 'таван' } }));
      expect(tags(svg, 'line').find((l) => l.stroke === '#draft')).toMatchObject({ x1: '10', x2: '110', 'stroke-width': '3' });
    });

    it('marks the snapped point with a crosshair and what it snapped to', () => {
      const snap = { x: 1, y: 1, label: 'ъгъл' };
      const svg = renderPlan(scene(emptyProject(), { snap }));
      expect(tags(svg, 'circle').find((c) => c.r === '8')).toMatchObject({ cx: '60', cy: '70', stroke: '#acc' });
      expect(texts(svg)).toContain('ъгъл');
    });

    it('shows no snap mark under a finger unless something is being drawn', () => {
      const snap = { x: 1, y: 1, label: 'ъгъл' };
      expect(texts(renderPlan(scene(emptyProject(), { snap, byFinger: true })))).not.toContain('ъгъл');
      expect(texts(renderPlan(scene(emptyProject(), { snap, byFinger: true, draft: { type: 'wall', pts: [{ x: 0, y: 0 }] } })))).toContain('ъгъл');
    });
  });
});

describe('Кабел в ъгъл между две стени (#157)', () => {
  type W = [id: string, x1: number, y1: number, x2: number, y2: number, th: number];
  const on = (wallId: string, t: number, z = 0.15, side: 1 | -1 = 1): CablePoint => ({ kind: 'wall', wallId, t, z, side });
  function flat(walls: W[], points: CablePoint[]): Project {
    const p = emptyProject(); p.layout.H = 2.6;
    for (const [id, x1, y1, x2, y2, th] of walls) p.layout.walls.push({ id, name: id, x1, y1, x2, y2, th, material: 'brick' });
    p.cables.push({ id: 'c', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points });
    return p;
  }
  /** The line of the Кабел as drawn at 100 px per metre from (0, 0), so in cm; the участъци have to follow one another. */
  function line(p: Project): [number, number][] {
    const segs = tags(renderPlan(scene(p, { view: { s: 100, ox: 0, oy: 0 } })), 'line').filter((l) => l.stroke === '#cab');
    segs.slice(1).forEach((l, i) => expect([l.x1, l.y1]).toEqual([segs[i]!.x2, segs[i]!.y2]));
    return [[Number(segs[0]!.x1), Number(segs[0]!.y1)], ...segs.map((l): [number, number] => [Number(l.x2), Number(l.y2)])];
  }
  // the line is drawn 3 cm off the face: 15.5 cm off the middle of a wall of 25 cm
  const thick: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 4, 0, 4, 3, 0.25]];

  it('turns once, where the lines along the two faces meet', () => {
    expect(line(flat(thick, [on('a', 0.5), on('a', 1), on('b', 0), on('b', 0.5)]))).toEqual([[200, 15.5], [384.5, 15.5], [384.5, 150]]);
  });

  it('turns the same drawn the other way, and on the outer faces', () => {
    expect(line(flat(thick, [on('b', 0.5), on('b', 0), on('a', 1), on('a', 0.5)]))).toEqual([[384.5, 150], [384.5, 15.5], [200, 15.5]]);
    expect(line(flat(thick, [on('a', 0.5, 0.15, -1), on('a', 1, 0.15, -1), on('b', 0, 0.15, -1), on('b', 0.5, 0.15, -1)])))
      .toEqual([[200, -15.5], [415.5, -15.5], [415.5, 150]]);
  });

  it('turns by the face of each wall when they are not as thick', () => {
    const walls: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 4, 0, 4, 3, 0.1]];
    expect(line(flat(walls, [on('a', 0.5), on('a', 1), on('b', 0), on('b', 0.5)]))).toEqual([[200, 15.5], [392, 15.5], [392, 150]]);
  });

  it('turns where a wall stands against the middle of another, ending at its middle or at its face', () => {
    for (const y of [0, 0.125]) {
      // the stem „b“ goes down from the bar „a“ at x = 2; its face to the right is 5 cm off its middle
      const walls: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 2, y, 2, 3, 0.1]], mid = on('b', (1.5 - y) / (3 - y), 0.15, -1);
      expect(line(flat(walls, [on('a', 0.75), on('a', 0.5125), on('b', 0, 0.15, -1), mid]))).toEqual([[300, 15.5], [208, 15.5], [208, 150]]);
      expect(line(flat(walls, [mid, on('b', 0, 0.15, -1), on('a', 0.5125), on('a', 0.75)]))).toEqual([[208, 150], [208, 15.5], [300, 15.5]]);
    }
  });

  it('turns once between walls that are not at a right angle, on both faces', () => {
    /** The line keeps 15.5 cm off the middle of both walls, all the way. */
    const check = (walls: W[], from: CablePoint, points: CablePoint[]) => {
      const p = flat(walls, [from, ...points]), l = line(p);
      expect(l).toHaveLength(3);
      const off = (id: string, [x, y]: [number, number]) => {
        const w = p.layout.walls.find((o) => o.id === id)!, L = Math.hypot(w.x2 - w.x1, w.y2 - w.y1);
        return Math.abs((w.x2 - w.x1) * (y / 100 - w.y1) - (w.y2 - w.y1) * (x / 100 - w.x1)) / L;
      };
      for (const [id, k] of [['a', 0], ['a', 1], ['b', 1], ['b', 2]] as const) expect(off(id, l[k]!)).toBeCloseTo(0.155, 3);
    };
    for (const [x, y] of [[2, 2], [6, 2], [2.5, 2.6], [7, 1]] as const) {
      const walls: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 4, 0, x, y, 0.25]];
      for (const side of [1, -1] as const) check(walls, on('a', 0.25, 0.15, side), [on('a', 1, 0.15, side), on('b', 0, 0.15, side), on('b', 0.75, 0.15, side)]);
    }
    // a slanting stem, on both sides of it: the corner of its end is 8.84 cm along the bar from its middle
    const tee: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 2, 0, 4, 2, 0.25]];
    check(tee, on('a', 0.9), [on('a', 0.5 + 0.0884 / 4), on('b', 0, 0.15, -1), on('b', 0.75, 0.15, -1)]);
    check(tee, on('a', 0.1), [on('a', 0.5 - 0.0884 / 4), on('b', 0, 0.15, 1), on('b', 0.75, 0.15, 1)]);
  });

  it('does not go into the other wall to a point put close to the corner', () => {
    expect(line(flat(thick, [on('a', 0.5), on('a', 0.98), on('a', 1), on('b', 0), on('b', 0.03), on('b', 0.03, 1), on('b', 0.5, 1)])))
      .toEqual([[200, 15.5], [384.5, 15.5], [384.5, 150]]);
  });

  it('turns as well when only one of the two points is in the corner, as after a click right in it', () => {
    const turned = [[200, 15.5], [384.5, 15.5], [384.5, 150]];
    expect(line(flat(thick, [on('a', 0.5), on('b', 0), on('b', 0.5)]))).toEqual(turned);
    expect(line(flat(thick, [on('a', 0.5), on('a', 1), on('b', 0.5)]))).toEqual(turned);
    expect(line(flat(thick, [on('b', 0.5), on('a', 1), on('a', 0.5)]))).toEqual([...turned].reverse());
  });

  it('turns at both corners of a short jog, and on the way back close to a corner', () => {
    const jog: W[] = [['a', 0, 0, 4, 0, 0.25], ['b', 4, 0, 4, 0.15, 0.25], ['c', 4, 0.15, 8, 0.15, 0.25]];
    const there = [[200, 15.5], [384.5, 15.5], [384.5, 30.5], [600, 30.5]];
    const pts = [on('a', 0.5), on('a', 1), on('b', 0), on('b', 0.5), on('b', 1), on('c', 0), on('c', 0.5)];
    expect(line(flat(jog, pts))).toEqual(there);
    expect(line(flat(jog, [...pts].reverse()))).toEqual([...there].reverse());
    expect(line(flat(thick, [on('a', 0.5), on('a', 1), on('b', 0), on('b', 0.05), on('b', 0.05, 1), on('b', 0, 1), on('a', 1, 1), on('a', 0.25, 1)])))
      .toEqual([[200, 15.5], [384.5, 15.5], [100, 15.5]]);
  });

  it('is drawn point to point as before where it goes through a wall', () => {
    // from the one face of „a“ to the other
    expect(line(flat(thick, [on('a', 0.25), on('a', 0.5), on('a', 0.5, 0.15, -1), on('a', 0.75, 0.15, -1)]))).toEqual([[100, 15.5], [200, 15.5], [200, -15.5], [300, -15.5]]);
    // at the corner, from the inner face of „a“ to the outer one of „b“
    expect(line(flat(thick, [on('a', 0.5), on('a', 1), on('b', 0, 0.15, -1), on('b', 0.5, 0.15, -1)]))).toEqual([[200, 15.5], [400, 15.5], [415.5, 0], [415.5, 150]]);
  });

  it('steps from face to face where a thinner wall goes straight on, or almost', () => {
    const step = (y: number) => line(flat([['a', 0, 0, 4, 0, 0.25], ['b', 4, 0, 8, y, 0.1]], [on('a', 0.5), on('a', 1), on('b', 0), on('b', 0.5)]));
    expect(step(0)).toEqual([[200, 15.5], [400, 15.5], [400, 8], [600, 8]]);
    for (const [x] of step(0.4).slice(1, 3)) expect(Math.abs(x - 400)).toBeLessThan(2);
  });

  it('has one mark and one height at the corner, the riser when it is one', () => {
    const p = flat(thick, [on('b', 0.5, 1), on('b', 0, 1), on('b', 0), on('a', 1), on('a', 0.5)]);
    const svg = renderPlan(scene(p, { view: { s: 100, ox: 0, oy: 0 }, sel: { kind: 'cable', id: 'c' } }));
    const at = tags(svg, 'circle').filter((c) => c.stroke === '#cab' && c.cx === '384.5' && c.cy === '15.5');
    expect(at.at(-1)).toMatchObject({ 'stroke-width': '2' });
    expect(texts(svg).filter((t) => t === '15')).toHaveLength(2); // at the corner and at the end
  });
});
