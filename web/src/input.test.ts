import { describe, expect, it } from 'vitest';
import { classifyTap, commandsFor, commandBarShown, FingerTaps, pickWhich, pressMode, PressTrack, pointerKind, penPrefAfter, roleOf, whichShown, yieldsToPen, ZONES } from './input.ts';
import type { Selection } from '@electro/shared/validate.ts';

describe('Вид на въвеждането (§16 т. 1)', () => {
  it('comes from the pointerType of the event', () => {
    expect(pointerKind('mouse')).toBe('mouse');
    expect(pointerKind('pen')).toBe('pen');
    expect(pointerKind('touch')).toBe('touch');
  });

  it('takes the eraser for a pen and an unknown type for a mouse', () => {
    expect(pointerKind('eraser')).toBe('pen');
    expect(pointerKind('')).toBe('mouse');
  });
});

describe('Зоните (§16 т. 3)', () => {
  it('are those of the table, in px', () => {
    expect(ZONES.mouse).toMatchObject({ grab: 8, snap: 10, handle: 8 });
    expect(ZONES.pen).toMatchObject({ grab: 16, snap: 14, handle: 12 });
    expect(ZONES.touch).toMatchObject({ grab: 24, snap: 24, handle: 20 });
  });
});

describe('Режим писалка (§16 т. 6)', () => {
  it('turns on by itself with the first touch of a pen', () => {
    expect(penPrefAfter(null, 'pen')).toBe('on');
  });

  it('stays as it is for a finger or a mouse', () => {
    expect(penPrefAfter(null, 'touch')).toBeNull();
    expect(penPrefAfter(null, 'mouse')).toBeNull();
  });

  it('stays off once the user turns it off, pen or not', () => {
    expect(penPrefAfter('off', 'pen')).toBe('off');
  });
});

describe('what a press on the drawing does', () => {
  it('draws with every pointer outside Режим писалка', () => {
    for (const k of ['mouse', 'pen', 'touch'] as const) expect(roleOf(k, false, false)).toBe('tool');
  });

  it('draws only with the pen in Режим писалка: a finger moves the view', () => {
    expect(roleOf('pen', true, false)).toBe('tool');
    expect(roleOf('mouse', true, false)).toBe('tool');
    expect(roleOf('touch', true, false)).toBe('view');
  });

  it('leaves out the palm: a touch while the pen is near', () => {
    expect(roleOf('touch', true, true)).toBe('ignore');
  });

  it('gives way to the pen in Режим писалка: a palm that came first only moved the view', () => {
    expect(yieldsToPen('view', 'pen', true)).toBe(true);
    expect(yieldsToPen('tool', 'pen', true)).toBe(false);
    expect(yieldsToPen('view', 'touch', true)).toBe(false);
    expect(yieldsToPen('view', 'pen', false)).toBe(false);
  });
});

describe('a tap of a finger', () => {
  const r = 0.24; // the reach, m

  it('is measured in screen px: the reach of a finger', () => {
    expect(classifyTap({ x: 100, y: 100, t: 0 }, { x: 120, y: 100, t: 100 }, ZONES.touch.grab)).toBe('double');
    expect(classifyTap({ x: 100, y: 100, t: 0 }, { x: 130, y: 100, t: 100 }, ZONES.touch.grab)).toBe('new');
  });

  it('is a double tap when it comes soon after the last, at the same place', () => {
    expect(classifyTap({ x: 1, y: 1, t: 1000 }, { x: 1.1, y: 1, t: 1250 }, r)).toBe('double');
  });

  it('is a second tap at the same place when it comes later', () => {
    expect(classifyTap({ x: 1, y: 1, t: 1000 }, { x: 1.1, y: 1, t: 1600 }, r)).toBe('again');
  });

  it('is a new tap elsewhere or with none before', () => {
    expect(classifyTap({ x: 1, y: 1, t: 1000 }, { x: 2, y: 1, t: 1100 }, r)).toBe('new');
    expect(classifyTap(null, { x: 1, y: 1, t: 1000 }, r)).toBe('new');
  });
});

describe('Лента с команди (§16 т. 7)', () => {
  it('shows with a drawing tool when the last touch was a pen or a finger', () => {
    expect(commandBarShown('cable', 'pen')).toBe(true);
    expect(commandBarShown('frame', 'touch')).toBe(true);
  });

  it('does not show with a mouse, nor with „Избор“ and „Ръка“', () => {
    expect(commandBarShown('cable', 'mouse')).toBe(false);
    expect(commandBarShown('select', 'pen')).toBe(false);
    expect(commandBarShown('pan', 'touch')).toBe(false);
  });

  it('has every key of the Кабел, and „Към Разгъвката“ in 3D', () => {
    expect(commandsFor('cable', '3d')).toEqual(['snap', 'level', 'undoPt', 'cancel', 'finish', 'undo', 'redo', 'toElev']);
    expect(commandsFor('cable', '2d')).toEqual(['snap', 'level', 'undoPt', 'cancel', 'finish', 'undo', 'redo']);
  });

  it('has no Ниво on the Разгъвка: a point there has a height of its own', () => {
    expect(commandsFor('cable', 'elev')).toEqual(['snap', 'undoPt', 'cancel', 'finish', 'undo', 'redo']);
  });

  it('has only the keys of the tool', () => {
    expect(commandsFor('wall', '2d')).toEqual(['undoPt', 'cancel', 'finish', 'undo', 'redo']);
    expect(commandsFor('beam', '3d')).toEqual(['snap', 'cancel', 'undo', 'redo']);
    expect(commandsFor('light', '2d')).toEqual(['undo', 'redo']);
    // a ЛЕД лента is drawn point by point, in the Plan only
    expect(commandsFor('light', '2d', 'profile')).toEqual(['snap', 'undoPt', 'cancel', 'finish', 'undo', 'redo']);
    expect(commandsFor('light', '3d', 'profile')).toEqual(['undo', 'redo']);
    // in a Ниша it is two clicks
    expect(commandsFor('light', '2d', 'niche')).toEqual(['snap', 'cancel', 'undo', 'redo']);
  });

  it('has the keys of the Конструкция with a cavity: a polygon for the Окачен таван, two clicks for the Обшивка and the Забранена зона', () => {
    expect(commandsFor('ceiling', '2d')).toEqual(['snap', 'undoPt', 'cancel', 'finish', 'undo', 'redo']);
    expect(commandsFor('lining', 'elev')).toEqual(['snap', 'cancel', 'undo', 'redo']);
    // the ceiling or the floor in the Plan and in 3D; on the Разгъвка the zone is on the wall
    expect(commandsFor('zone', '2d')).toEqual(['snap', 'level', 'cancel', 'undo', 'redo']);
    expect(commandsFor('zone', 'elev')).toEqual(['snap', 'cancel', 'undo', 'redo']);
  });
});

describe('„Кое?“ (§16 т. 3)', () => {
  const a = { kind: 'device', id: 'd1' } as const, b = { kind: 'cable', id: 'c1' } as const, c = { kind: 'wall', id: 'w1' } as const;

  it('takes the first object at a new place', () => {
    expect(pickWhich(null, [a, b, c], 'new')).toEqual({ list: [a, b, c], i: 0 });
  });

  it('takes the next object with a second tap at the same place, and comes round', () => {
    expect(pickWhich({ list: [a, b, c], i: 0 }, [a, b, c], 'again')).toEqual({ list: [a, b, c], i: 1 });
    expect(pickWhich({ list: [a, b, c], i: 2 }, [a, b, c], 'again')).toEqual({ list: [a, b, c], i: 0 });
  });

  it('starts again when the objects under the finger are others', () => {
    expect(pickWhich({ list: [a, b], i: 1 }, [b, c], 'again')).toEqual({ list: [b, c], i: 0 });
  });

  it('is nothing with no object under the finger', () => {
    expect(pickWhich({ list: [a, b], i: 1 }, [], 'again')).toBeNull();
  });
});

describe('the taps of a finger on a drawing', () => {
  const a: Selection = { kind: 'device', id: 'd1' }, b: Selection = { kind: 'cable', id: 'c1' }, room: Selection = { kind: 'room', id: 'r1' };
  const tap = (f: FingerTaps<string>, x: number, t: number, o: Partial<Parameters<FingerTaps<string>['tap']>[1]> = {}) =>
    f.tap({ x, y: 0, t }, { tool: 'select', role: 'tool', here: 'p' + x, list: () => [a, b], ...o });

  it('with „Избор“ selects the first object, the next with a second tap at the same place', () => {
    const f = new FingerTaps<string>();
    expect(tap(f, 100, 0)).toEqual({ do: 'select', sel: a, list: [a, b], i: 0 });
    expect(tap(f, 105, 1000)).toEqual({ do: 'select', sel: b, list: [a, b], i: 1 });
  });

  it('zooms in with a double tap, also with a finger in Режим писалка', () => {
    const f = new FingerTaps<string>();
    tap(f, 100, 0); expect(tap(f, 100, 200)).toEqual({ do: 'zoom' });
    const g = new FingerTaps<string>();
    expect(tap(g, 100, 0, { tool: 'cable', role: 'view' })).toEqual({ do: 'nothing' });
    expect(tap(g, 100, 200, { tool: 'cable', role: 'view' })).toEqual({ do: 'zoom' });
  });

  it('with a drawing tool shows where the point goes, and puts it with a second tap there', () => {
    const f = new FingerTaps<string>();
    expect(tap(f, 100, 0, { tool: 'cable' })).toEqual({ do: 'preview', at: 'p100' });
    expect(tap(f, 300, 1000, { tool: 'cable' })).toEqual({ do: 'preview', at: 'p300' });
    expect(tap(f, 310, 1200, { tool: 'cable' })).toEqual({ do: 'confirm', at: 'p300' });
    expect(tap(f, 310, 1400, { tool: 'cable' })).toEqual({ do: 'preview', at: 'p310' });
  });

  it('forgets the preview when it is cleared: after Отказ, Undo or „← Точка“', () => {
    const f = new FingerTaps<string>();
    tap(f, 100, 0, { tool: 'cable' }); f.clear();
    expect(tap(f, 100, 1000, { tool: 'cable' })).toEqual({ do: 'preview', at: 'p100' });
  });

  it('does not count the background for „Кое?“', () => {
    const bg = (s: Selection) => s.kind === 'room';
    expect(whichShown([a, room], bg)).toBe(false);
    expect(whichShown([a, b, room], bg)).toBe(true);
  });
});

describe('a press of a mouse or a pen', () => {
  it('is a tap when it does not move', () => {
    expect(new PressTrack('mouse').release()).toBe('tap');
  });

  it('is a drag once it moves past the zone of its kind', () => {
    const p = new PressTrack('mouse');
    expect(p.move(3, 0)).toBe(false);
    expect(p.move(5, 0)).toBe(true);
    expect(p.release()).toBe('moved');
    const f = new PressTrack('touch');
    expect(f.move(6, 0)).toBe(false);
  });

  it('after a long press offers „Кое?“ and the release does not tap', () => {
    const p = new PressTrack('pen');
    expect(p.longPress()).toBe(true);
    expect(p.release()).toBe('offered');
  });

  it('still drags after a long press: „Кое?“ does not hold it', () => {
    const p = new PressTrack('mouse');
    p.longPress();
    expect(p.move(20, 0)).toBe(true);
    expect(p.release()).toBe('moved');
  });

  it('offers no „Кое?“ once it has moved', () => {
    const p = new PressTrack('mouse');
    p.move(20, 0);
    expect(p.longPress()).toBe(false);
  });
});

describe('what a press on a drawing moves (§16 т. 4)', () => {
  const press = (kind: 'mouse' | 'pen' | 'touch', o: Partial<Parameters<typeof pressMode>[1]> = {}) => pressMode(kind, { role: 'tool', tool: 'select', button: 0, space: false, ...o });

  it('with a finger moves only the view, whatever is under it, with Режим писалка or without', () => {
    expect(press('touch')).toBe('view');
    expect(press('touch', { tool: 'cable' })).toBe('view');
    expect(press('touch', { role: 'view' })).toBe('view');
  });

  it('with a mouse or a pen is the tool: it drags, draws or selects', () => {
    expect(press('mouse')).toBe('tool');
    expect(press('pen', { tool: 'cable' })).toBe('tool');
  });

  it('moves the view with the middle or right button, „Ръка“ or the space bar', () => {
    expect(press('mouse', { button: 1 })).toBe('view');
    expect(press('mouse', { button: 2 })).toBe('view');
    expect(press('pen', { tool: 'pan' })).toBe('view');
    expect(press('mouse', { space: true })).toBe('view');
  });
});
