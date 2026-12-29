import { afterEach, describe, expect, it } from 'vitest';
import { emptyProject, type Device, type Project } from '@electro/shared';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { app, focusNow, onStage, pickInViz, showNow, putView, resetViz, sheetMode, shows3, showsSheet, showsViz, splitOn } from './state.ts';

afterEach(() => { Object.assign(app, { viewMode: '3d', viewBack: '3d', split: false, sheetMode: '2d', phone: false, mode: 'route', sel: null, litKey: null, vizPick: null, S: emptyProject() }); });

/** A ключ S with a Клавиш, and a Кабел c1 to it. */
function linked(): Project {
  const P = emptyProject();
  P.devices.push({ id: 'S', name: 'S', wallId: null, x: 0, y: 0, z: 1, type: 'frame', ...frameFromTemplate('switch1', null) } as Device);
  P.cables.push({ id: 'c1', name: '', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#cab', circuitId: null, points: [{ kind: 'device', deviceId: 'S' }] });
  return P;
}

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

describe('„Покажи“', () => {
  afterEach(() => { Object.assign(app, { show: 'all', hideOthers: false, mode: 'route', sel: null }); });
  it('is the lighting in „Осветление“ until something else is picked', () => {
    app.mode = 'lighting';
    expect(showNow()).toBe('lighting');
    app.show = 'socket';
    expect(showNow()).toBe('socket');
  });
  it('is everything when its група is not in the Project', () => {
    app.show = 'g:няма';
    expect([showNow(), focusNow()]).toEqual(['all', null]);
  });
  it('takes what is hidden off the drawing, but never the selected object', () => {
    Object.assign(app, { show: 'socket', sel: { kind: 'cable', id: 'c1' } });
    expect(onStage()('c2')).toBe(true);
    app.hideOthers = true;
    expect([onStage()('c1'), onStage()('c2')]).toEqual([true, false]);
  });
});

describe('„Визуализация“', () => {
  it('takes the whole stage, with „3D + 2D“ on too', () => {
    Object.assign(app, { split: true, viewMode: 'elev', sheetMode: 'elev' });
    putView('viz');
    expect([showsViz(), splitOn(), shows3(), showsSheet()]).toEqual([true, false, false, false]);
  });
  it('gives the stage back as it was: the view worked in, the sheet and „3D + 2D“', () => {
    for (const was of [{ split: true, viewMode: '3d', sheetMode: 'elev' }, { split: true, viewMode: 'elev', sheetMode: 'elev' }, { split: false, viewMode: 'front', sheetMode: 'front' }] as const) {
      Object.assign(app, was);
      // opened twice in a row it still knows where it came from
      putView('viz'); putView('viz'); putView(app.viewBack);
      expect(app).toMatchObject(was);
      expect(splitOn()).toBe(was.split);
    }
  });
  it('starts from the beginning with another Проект', () => {
    app.viz = { ...app.viz, time: 'day', off: ['g1'] };
    resetViz();
    expect(app.viz).toMatchObject({ look: 'model', time: 'evening', off: [] });
  });
  it('gives back what was selected and the linked Клавиш, after picks in the scene', () => {
    const sel = { kind: 'cable', id: 'c1' } as const, litKey = { frameId: 'S', module: 0, key: 0 };
    app.S = linked(); Object.assign(app, { mode: 'lighting', sel, litKey });
    putView('viz'); pickInViz({ kind: 'device', id: 'S' }); pickInViz(null);
    expect([app.sel, app.litKey]).toEqual([null, null]);
    putView('2d');
    expect([app.sel, app.litKey]).toEqual([sel, litKey]);
  });
  it('leaves nothing selected when what was is gone, and keeps what is selected outside the scene', () => {
    app.S = linked(); app.sel = { kind: 'cable', id: 'c1' };
    putView('viz'); pickInViz({ kind: 'device', id: 'S' }); app.S.cables = []; putView('3d');
    expect(app.sel).toBeNull();
    putView('viz'); pickInViz({ kind: 'device', id: 'S' }); app.sel = { kind: 'wall', id: 'w1' }; putView('3d');
    expect(app.sel).toEqual({ kind: 'wall', id: 'w1' });
  });
  it('opens another view beside 3D when „3D + 2D“ was on', () => {
    Object.assign(app, { split: true, viewMode: '3d', sheetMode: 'elev' });
    putView('viz'); putView('2d');
    expect([shows3(), showsSheet(), sheetMode()]).toEqual([true, true, '2d']);
  });
});
