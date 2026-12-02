import { describe, expect, it } from 'vitest';
import { fieldOnPhone, onDrawing, phoneLayout, phoneOffered, sheetAfterGrip, sheetAfterSelect, toolOnPhone } from './phone.ts';

describe('Телефонна подредба (§16 т. 10)', () => {
  it('turns on by itself when the shorter side of the screen is under 600 CSS px', () => {
    expect(phoneLayout(412, null)).toBe(true);
    expect(phoneLayout(599, null)).toBe(true);
  });

  it('is off from 600 CSS px up: a tablet, a computer and DeX, whose screen is the monitor', () => {
    expect(phoneLayout(600, null)).toBe(false);
    expect(phoneLayout(800, null)).toBe(false);
    expect(phoneLayout(1080, 'on')).toBe(false);
  });

  it('stays off on a phone once the user takes it off, and on again when ticked', () => {
    expect(phoneLayout(412, 'off')).toBe(false);
    expect(phoneLayout(412, 'on')).toBe(true);
  });

  it('is offered as a tick only on a screen small enough for it', () => {
    expect(phoneOffered(412)).toBe(true);
    expect(phoneOffered(1080)).toBe(false);
  });
});

describe('Телефонът е без геометрия (§16 т. 8–9)', () => {
  it('has only „Избор“ and „Ръка“ of the tools', () => {
    expect(toolOnPhone('select')).toBe(true);
    expect(toolOnPhone('pan')).toBe(true);
    for (const t of ['wall', 'cable', 'panel', 'frame', 'box', 'light', 'outlet', 'beam', 'column', 'hole', 'ceiling', 'lining', 'zone', 'material'] as const) expect(toolOnPhone(t)).toBe(false);
  });
});

describe('Чертежът на телефона (§16 т. 9)', () => {
  it('holds what is drawn: those are not deleted on a phone', () => {
    for (const k of ['device', 'cable', 'wall', 'room', 'beam', 'column', 'hole', 'ceiling', 'lining', 'zone'] as const) expect(onDrawing(k)).toBe(true);
  });

  it('does not hold the tree of a Табло and the групи: they are changed on a phone too', () => {
    for (const k of ['breaker', 'circuit', 'group'] as const) expect(onDrawing(k)).toBe(false);
  });
});

describe('Полетата в „Свойства“ на телефона (§16 т. 9)', () => {
  it('only shows where the Конструкция is and how big', () => {
    for (const f of ['x1', 'y1', 'x2', 'y2', 'w', 'depth', 'off']) expect(fieldOnPhone('beam', f)).toBe(false);
    for (const f of ['x', 'y', 'w', 'd', 'a']) expect(fieldOnPhone('column', f)).toBe(false);
    for (const f of ['dia', 'z', 't']) expect(fieldOnPhone('hole', f)).toBe(false);
    expect(fieldOnPhone('ceiling', 'h')).toBe(false);
    for (const f of ['t1', 't2', 'depth', 'side']) expect(fieldOnPhone('lining', f)).toBe(false);
    for (const f of ['t1', 't2', 'z1', 'z2', 'x1', 'y1', 'x2', 'y2']) expect(fieldOnPhone('zone', f)).toBe(false);
  });

  it('only shows where an element is and the thickness of a wall', () => {
    for (const f of ['z', 't', 'side']) expect(fieldOnPhone('device', f)).toBe(false);
    expect(fieldOnPhone('wall', 'th')).toBe(false);
  });

  it('changes what an element is: its power, IP and Верига', () => {
    for (const f of ['name', 'power', 'ip', 'circuitId']) expect(fieldOnPhone('device', f)).toBe(true);
  });

  it('only shows the heights of the points of a Кабел', () => {
    expect(fieldOnPhone('cable', 'pointZ')).toBe(false);
  });

  it('changes the name, the Материал, the notes and the rest', () => {
    for (const k of ['beam', 'column', 'hole', 'ceiling', 'lining', 'zone', 'cable', 'wall'] as const) expect(fieldOnPhone(k, 'name')).toBe(true);
    expect(fieldOnPhone('wall', 'material')).toBe(true);
    expect(fieldOnPhone('hole', 'status')).toBe(true);
    expect(fieldOnPhone('hole', 'reason')).toBe(true);
    expect(fieldOnPhone('zone', 'reason')).toBe(true);
    expect(fieldOnPhone('ceiling', 'insulation')).toBe(true);
    expect(fieldOnPhone('lining', 'insulation')).toBe(true);
    for (const f of ['section', 'cores', 'circuitId', 'color']) expect(fieldOnPhone('cable', f)).toBe(true);
  });
});

describe('Долният панел в три височини (§16 т. 8)', () => {
  it('opens to half when an object is selected while it is folded', () => {
    expect(sheetAfterSelect('min')).toBe('half');
  });

  it('stays as it is when it is open already', () => {
    expect(sheetAfterSelect('half')).toBe('half');
    expect(sheetAfterSelect('full')).toBe('full');
  });

  it('goes folded → half → full → folded with a tap of its grip', () => {
    expect(sheetAfterGrip('min', 0)).toBe('half');
    expect(sheetAfterGrip('half', 3)).toBe('full');
    expect(sheetAfterGrip('full', -3)).toBe('min');
  });

  it('goes one height up or down with a drag of its grip', () => {
    expect(sheetAfterGrip('min', -80)).toBe('half');
    expect(sheetAfterGrip('half', -20)).toBe('full');
    expect(sheetAfterGrip('full', -80)).toBe('full');
    expect(sheetAfterGrip('full', 80)).toBe('half');
    expect(sheetAfterGrip('half', 20)).toBe('min');
    expect(sheetAfterGrip('min', 80)).toBe('min');
  });
});
