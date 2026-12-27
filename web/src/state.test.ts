import { afterEach, describe, expect, it } from 'vitest';
import { app, sheetMode, shows3, showsSheet, splitOn } from './state.ts';

afterEach(() => { Object.assign(app, { viewMode: '3d', split: false, sheetMode: '2d', phone: false }); });

describe('„3D + 2D“', () => {
  it('shows one view when it is off', () => {
    expect([shows3(), showsSheet()]).toEqual([true, false]);
    app.viewMode = 'elev';
    expect([shows3(), showsSheet(), sheetMode()]).toEqual([false, true, 'elev']);
  });
  it('shows both, whichever is worked in, and keeps the sheet while 3D is', () => {
    Object.assign(app, { split: true, viewMode: '3d', sheetMode: 'elev' });
    expect([shows3(), showsSheet(), sheetMode()]).toEqual([true, true, 'elev']);
    app.viewMode = 'elev';
    expect([shows3(), showsSheet(), sheetMode()]).toEqual([true, true, 'elev']);
  });
  it('has no room on a phone', () => {
    Object.assign(app, { split: true, viewMode: '2d', phone: true });
    expect([splitOn(), shows3(), showsSheet()]).toEqual([false, false, true]);
  });
});
