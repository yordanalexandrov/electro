import { describe, expect, it } from 'vitest';
import { browserOf, buildReport, observe, POINTS, reportFileName, type RecordedEvent } from './spenReport.ts';

const VIEW = { width: 800, height: 1200 };
let t = 0;
const pen = (type: string, extra: Partial<RecordedEvent> = {}): RecordedEvent =>
  ({ t: t++, type, surface: '2d', pointerId: 2, pointerType: 'pen', isPrimary: true, button: -1, buttons: 0, pressure: 0, x: 400, y: 600, ...extra });

describe('observe', () => {
  it('counts pen hover: pointermove with no buttons, and whether CSS :hover followed it (point 1)', () => {
    const o = observe([
      pen('pointermove', { hoverCss: false }),
      pen('pointermove', { hoverCss: true }),
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.4 }),
      pen('pointermove', { buttons: 1, pressure: 0.5 }),
    ], VIEW);
    expect(o.hover.penHoverMoves).toBe(2);
    expect(o.hover.cssHoverDuringPenHover).toBe(true);
  });

  it('tells whether pen enter/leave come with hover or only around contact (point 2)', () => {
    const o = observe([
      // approach: enter, then hover moves, then contact
      pen('pointerover'), pen('pointerenter'), pen('pointermove'), pen('pointerdown', { button: 0, buttons: 1 }),
      pen('pointerup', { button: 0 }), pen('pointerout'), pen('pointerleave'),
      // a second stroke where enter comes right with the touch
      pen('pointerover'), pen('pointerenter'), pen('pointerdown', { button: 0, buttons: 1 }), pen('pointerup', { button: 0 }),
      pen('pointermove'), pen('pointerout'), pen('pointerleave'),
    ], VIEW);
    expect(o.enterLeave).toEqual({ enterOnHover: 1, enterOnContact: 1, leaveOnHover: 1, leaveOnLift: 1 });
  });

  it('collects what the side button gives: button/buttons pairs, pointerdown without contact, contextmenu (point 3)', () => {
    const o = observe([
      pen('pointermove'),
      // side button pressed in the air: Chrome reports the left button with no pressure
      pen('pointermove', { buttons: 1 }),
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0 }),
      pen('pointerup', { button: 0, buttons: 0 }),
      // a normal touch with the pen, then a contextmenu right after it
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.3 }),
      { t: t++, type: 'contextmenu', surface: '2d', pointerType: 'pen', button: 2, x: 400, y: 600 },
      pen('pointerup', { button: 0, buttons: 0 }),
    ], VIEW);
    expect(o.sideButton).toEqual({
      pairs: ['-1/0', '-1/1', '0/0', '0/1'],
      downWithoutContact: 1,
      contextmenu: 1,
      contextmenuWhilePenDown: 1,
    });
  });

  it('counts touches while the pen is down, cancels by type and fingers next to the pen per surface (points 4, 5)', () => {
    const touch = (type: string, id: number, surface: RecordedEvent['surface'] = '2d'): RecordedEvent =>
      ({ t: t++, type, surface, pointerId: id, pointerType: 'touch', button: 0, buttons: type === 'pointerdown' ? 1 : 0, x: 100, y: 100 });
    const o = observe([
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.4 }),
      // the palm lands and is cancelled
      touch('pointerdown', 10), touch('pointercancel', 10),
      pen('pointerup', { button: 0 }),
      // in 3D: two fingers pinch while the pen holds
      pen('pointerdown', { surface: '3d', button: 0, buttons: 1, pressure: 0.4 }),
      touch('pointerdown', 11, '3d'), touch('pointerdown', 12, '3d'),
      touch('pointerup', 11, '3d'), touch('pointerup', 12, '3d'),
      pen('pointercancel', { surface: '3d' }),
      // a finger alone does not count
      touch('pointerdown', 13), touch('pointerup', 13),
    ], VIEW);
    expect(o.mixed).toEqual({
      touchDownsWhilePenDown: 3,
      cancels: { pen: 1, touch: 1 },
      maxTouchesWithPen: { '2d': 1, '3d': 2 },
    });
  });

  it('gives the range of pressure, tilt and altitude of the pen while it touches, and the most coalesced events (point 7)', () => {
    const o = observe([
      pen('pointermove', { tiltX: 80, pressure: 0 }), // hover does not count
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.12, tiltX: -20, tiltY: 5, altitudeAngle: 1.1, coalesced: 1 }),
      pen('pointermove', { buttons: 1, pressure: 0.9, tiltX: 35, tiltY: -10, altitudeAngle: 0.7, coalesced: 4 }),
      pen('pointerrawupdate', { buttons: 1, pressure: 0.5 }),
      pen('pointerup', { button: 0, pressure: 0 }),
    ], VIEW);
    expect(o.pen).toEqual({
      pressure: [0.12, 0.9],
      tiltX: [-20, 35],
      tiltY: [-10, 5],
      altitudeAngle: [0.7, 1.1],
      maxCoalesced: 4,
      rawUpdates: 1,
    });
  });

  it('counts strokes cut by pointercancel near the edge of the screen (point 8)', () => {
    const o = observe([
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.3, x: 790, y: 600 }),
      pen('pointercancel', { x: 795, y: 600 }),
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.3, x: 400, y: 600 }),
      pen('pointercancel', { x: 400, y: 600 }),
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.3, x: 400, y: 1190 }),
      pen('pointerup', { button: 0, x: 400, y: 1190 }),
    ], VIEW);
    expect(o.edge).toEqual({ cancelsNearEdge: 1, cancelsElsewhere: 1, strokesNearEdge: 2 });
  });

  it('lists the keys that reached the page, right clicks and page events like back or hiding (point 10)', () => {
    const page = (type: string, extra: Partial<RecordedEvent> = {}): RecordedEvent => ({ t: t++, type, surface: 'page', ...extra });
    const o = observe([
      page('keydown', { key: 'Tab' }), page('keydown', { key: 'Escape' }), page('keydown', { key: 'Tab' }),
      page('keydown', { key: 'Shift', shiftKey: true }),
      { t: t++, type: 'pointerdown', surface: '2d', pointerId: 1, pointerType: 'mouse', button: 2, buttons: 2 },
      { t: t++, type: 'contextmenu', surface: '2d', pointerType: 'mouse', button: 2 },
      page('popstate'), page('visibilitychange:hidden'), page('visibilitychange:visible'),
    ], VIEW);
    expect(o.page).toEqual({
      keys: ['Escape', 'Shift', 'Tab'],
      rightButtonDowns: 1,
      popstate: 1,
      hidden: 1,
    });
  });
});

describe('browserOf', () => {
  it('tells Samsung Internet from Chrome by the user agent', () => {
    expect(browserOf('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Safari/537.36')).toBe('samsung');
    expect(browserOf('Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('chrome');
    expect(browserOf('Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0')).toBe('other');
  });
});

describe('buildReport', () => {
  const input = () => ({
    device: 'tab' as const,
    browser: 'chrome' as const,
    createdAt: '2026-12-02T10:15:00.000Z',
    env: { userAgent: 'UA', secureContext: true, devicePixelRatio: 2.25, maxTouchPoints: 10, screen: { width: 1280, height: 800 } },
    media: { '(hover: hover)': false, '(any-hover: hover)': true },
    viewports: [{ width: 1280, height: 712, fullscreen: false }],
    answers: { 1: { result: 'as-expected' as const, notes: 'около 1 см' }, 6: { result: 'partial' as const, notes: '' } },
    events: [
      pen('pointermove'),
      pen('pointerrawupdate'),
      pen('pointerdown', { button: 0, buttons: 1, pressure: 0.4 }),
    ],
    viewport: VIEW,
  });

  it('has all ten points in order, with the answer and what the page observed for each', () => {
    const r = buildReport(input());
    expect(r.points.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(r.points[0]).toMatchObject({ n: 1, title: POINTS[0]!.title, result: 'as-expected', notes: 'около 1 см', observed: { penHoverMoves: 1, cssHoverDuringPenHover: false } });
    expect(r.points[5]).toMatchObject({ result: 'partial', observed: { media: { '(hover: hover)': false, '(any-hover: hover)': true } } });
    expect(r.points[2]!.result).toBe('untested');
    expect(r).toMatchObject({ device: 'tab', browser: 'chrome', createdAt: '2026-12-02T10:15:00.000Z', env: { secureContext: true } });
  });

  it('keeps the tail of the event log without pointerrawupdate, which would drown it', () => {
    const r = buildReport({ ...input(), logLimit: 1 });
    expect(r.log).toHaveLength(1);
    expect(r.log[0]).toMatchObject({ type: 'pointerdown', pointerType: 'pen' });
    expect(buildReport(input()).log.map((e) => e.type)).toEqual(['pointermove', 'pointerdown']);
  });

  it('names the file after the device, the browser and the time', () => {
    expect(reportFileName(buildReport(input()))).toBe('s-pen-tab-chrome-2026-12-02T10-15.json');
  });
});
