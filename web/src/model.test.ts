import { beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyProject } from '@electro/shared';
import { placeDevice, placeNiche, placeStrip } from '@electro/shared/devices.ts';

// what the page shows of a change: there is no page here
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock('./ui.ts', () => ({ clearPointer: vi.fn(), rebuild: vi.fn(), toast, updateUI: vi.fn() }));
vi.mock('./panel.ts', () => ({ renderSide: vi.fn() }));
vi.mock('./checksPanel.ts', () => ({ scheduleChecks: vi.fn() }));

const { deleteSelected, undo, undoStack } = await import('./model.ts');
const { app } = await import('./state.ts');

describe('Изтриване на Окачен таван с Ниши (#194)', () => {
  beforeEach(() => {
    const P = emptyProject();
    P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
    P.ceilings.push({ id: 't', name: 'ОТ1', pts: [[0, 0.06], [4, 0.06], [4, 3], [0, 3]], h: 2.3, insulation: false });
    Object.assign(app, { S: P, viewMode: '2d', mode: 'construction', sel: { kind: 'ceiling', id: 't' }, draft: null, litKey: null, readOnly: false });
    undoStack.length = 0; toast.mockClear();
  });
  const names = () => app.S.devices.map((d) => d.name);

  it('takes the ленти in its Ниши and their Кабели, leaves the Луни and the лента in a Профил, says so, and one „Отмени“ brings all back', () => {
    const S = app.S, a = placeNiche(S, S.ceilings[0]!, 0, 0, 1.5), b = placeNiche(S, S.ceilings[0]!, 0, 2, 4);
    placeDevice(S, { type: 'light', kind: 'downlight' }, { wallId: null, x: 2, y: 1, z: null });
    placeStrip(S, [[1, 2], [3, 2]]);
    S.cables.push({ id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [{}], color: '#000', circuitId: null, points: [{ kind: 'device', deviceId: a.id }, { kind: 'device', deviceId: b.id }] } as never);
    const before = structuredClone(S);
    expect(names()).toEqual(['ЛЕД1', 'ЛЕД2', 'Л1', 'ЛЕД3']);
    deleteSelected();
    expect([app.S.ceilings, names(), app.S.cables, app.sel]).toEqual([[], ['Л1', 'ЛЕД3'], [], null]);
    expect(toast).toHaveBeenLastCalledWith('Изтрит е таванът заедно с ЛЕД лентите в Нишите му: ЛЕД1, ЛЕД2');
    expect(undoStack).toHaveLength(1);
    undo();
    expect(app.S).toEqual(before);
    expect(undoStack).toHaveLength(0);
  });

  it('says only that it is deleted when no лента is in it', () => {
    deleteSelected();
    expect(app.S.ceilings).toEqual([]);
    expect(toast).toHaveBeenLastCalledWith('Изтрито');
  });
});
