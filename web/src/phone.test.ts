import { describe, expect, it } from 'vitest';
import { phoneLayout, phoneOffered, sheetAfterDrag, sheetAfterSelect, sheetNext, toolOnPhone } from './phone.ts';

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

describe('Долният панел в три височини (§16 т. 8)', () => {
  it('opens to half when an object is selected while it is folded', () => {
    expect(sheetAfterSelect('min')).toBe('half');
  });

  it('stays as it is when it is open already', () => {
    expect(sheetAfterSelect('half')).toBe('half');
    expect(sheetAfterSelect('full')).toBe('full');
  });

  it('goes folded → half → full → folded with a tap of its grip', () => {
    expect(sheetNext('min')).toBe('half');
    expect(sheetNext('half')).toBe('full');
    expect(sheetNext('full')).toBe('min');
  });

  it('goes one height up or down with a drag of its grip, and stays with a short one', () => {
    expect(sheetAfterDrag('min', -80)).toBe('half');
    expect(sheetAfterDrag('half', -80)).toBe('full');
    expect(sheetAfterDrag('full', -80)).toBe('full');
    expect(sheetAfterDrag('full', 80)).toBe('half');
    expect(sheetAfterDrag('half', 80)).toBe('min');
    expect(sheetAfterDrag('min', 80)).toBe('min');
    expect(sheetAfterDrag('half', 10)).toBe('half');
  });
});
