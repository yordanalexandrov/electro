import { describe, expect, it } from 'vitest';
import type { Frame } from './index.ts';
import { addModule, frameFromTemplate, frameTemplate, frameSummary, FRAME_TEMPLATES, freeSlots, moduleLabel, moveModule, removeModule, setKeys, setSlots, slotCells, symbolKey, type FrameTemplateId } from './frames.ts';

describe('шаблони на Рамка', () => {
  it('has the templates of §7 т. 1', () => {
    expect(FRAME_TEMPLATES.map((t) => t.label)).toEqual(['1 гнездо', '2 гнезда', 'Ключ с 1 Клавиш', 'Ключ с 2 Клавиша', 'Ключ + гнездо', 'LAN розетка', 'Гнездо за пералня', 'Гнездо за съдомиялна']);
  });

  it('puts a гнездо at 30 cm and a ключ at 100 cm', () => {
    expect(FRAME_TEMPLATES.map((t) => [t.id, t.z])).toEqual([['socket1', 0.3], ['socket2', 0.3], ['switch1', 1], ['switch2', 1], ['switchSocket', 1], ['lan', 0.3], ['washer', 1.1], ['dishwasher', 0.3]]);
  });

  it('makes the гнездо of a Уред on its own контакт with the height and IP of the Уред (§7 т. 5)', () => {
    expect(frameTemplate('washer')).toMatchObject({ appliance: 'washer', z: 1.1 });
    expect(frameFromTemplate('washer', null)).toEqual({ slots: 1, ip: 'IP44', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko-ip44' }] });
    expect(frameFromTemplate('dishwasher', 'kitchen')).toEqual({ slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }] });
    expect(frameFromTemplate('dishwasher', 'bathroom')).toMatchObject({ ip: 'IP44', modules: [{ socket: 'schuko-ip44' }] });
  });

  it('makes a horizontal IP20 Рамка with as many places as its Модули take', () => {
    expect(frameFromTemplate('socket2', null)).toEqual({
      slots: 2, ip: 'IP20', orient: 'h',
      modules: [{ kind: 'socket', size: 1, socket: 'schuko' }, { kind: 'socket', size: 1, socket: 'schuko' }],
    });
    expect(frameFromTemplate('switchSocket', 'kitchen')).toEqual({
      slots: 2, ip: 'IP20', orient: 'h',
      modules: [{ kind: 'switch', size: 1, keys: [{ group: null }] }, { kind: 'socket', size: 1, socket: 'schuko' }],
    });
  });

  it('gives a ключ with 2 Клавиша two Клавиша without a group', () => {
    expect(frameFromTemplate('switch2', null).modules).toEqual([{ kind: 'switch', size: 1, keys: [{ group: null }, { group: null }] }]);
  });

  it('makes a гнездо in a баня IP44, and leaves a ключ there IP20', () => {
    expect(frameFromTemplate('socket1', 'bathroom')).toMatchObject({ ip: 'IP44', modules: [{ socket: 'schuko-ip44' }] });
    expect(frameFromTemplate('switch1', 'bathroom').ip).toBe('IP20');
  });
});

describe('редактор на Модулите', () => {
  it('shows the places 1–5: taken, free and not in the Рамка', () => {
    const f = frameFromTemplate('switchSocket', null); f.slots = 3;
    expect(slotCells(f)).toEqual([
      { kind: 'module', index: 0, first: true }, { kind: 'module', index: 1, first: true },
      { kind: 'free' }, { kind: 'none' }, { kind: 'none' },
    ]);
  });

  it('shows a Модул over every place it takes', () => {
    const f = frameFromTemplate('socket1', null); f.slots = 3; f.modules[0]!.size = 2;
    expect(slotCells(f).slice(0, 3)).toEqual([{ kind: 'module', index: 0, first: true }, { kind: 'module', index: 0, first: false }, { kind: 'free' }]);
  });

  it('adds a Модул only into a free place', () => {
    const f = frameFromTemplate('socket1', null);
    expect(addModule(f, 'switch')).toBe(false);
    expect(setSlots(f, 2)).toBe(true);
    expect(addModule(f, 'switch')).toBe(true);
    expect(f.modules.map((m) => m.kind)).toEqual(['socket', 'switch']);
    expect(freeSlots(f)).toBe(0);
  });

  it('adds a гнездо IP44 to an IP44 Рамка', () => {
    const f = frameFromTemplate('socket1', 'bathroom'); setSlots(f, 2); addModule(f, 'socket');
    expect(f.modules[1]).toEqual({ kind: 'socket', size: 1, socket: 'schuko-ip44' });
  });

  it('keeps the places from 1 to 5 and not below what the Модули take', () => {
    const f = frameFromTemplate('socket2', null);
    expect([1, 0, 6, 2.5].map((n) => setSlots(f, n))).toEqual([false, false, false, false]);
    expect(setSlots(f, 5)).toBe(true);
    removeModule(f, 0); removeModule(f, 0);
    expect(setSlots(f, 1)).toBe(true);
    expect(f).toMatchObject({ slots: 1, modules: [] });
  });

  it('changes the Клавиши of a ключ and keeps the group of the first', () => {
    const m = frameFromTemplate('switch1', null).modules[0]!;
    if (m.kind === 'switch') m.keys[0]!.group = 'g1';
    setKeys(m, 2);
    expect(m).toMatchObject({ keys: [{ group: 'g1' }, { group: null }] });
    setKeys(m, 1);
    expect(m).toMatchObject({ keys: [{ group: 'g1' }] });
  });

  it('says what a Рамка holds', () => {
    const ids: FrameTemplateId[] = ['socket1', 'socket2', 'switch2', 'switchSocket'];
    expect(ids.map((id) => frameSummary(frameFromTemplate(id, null)))).toEqual(['гнездо', '2 гнезда', 'ключ', 'ключ + гнездо']);
    expect(frameSummary({ slots: 1, ip: 'IP20', orient: 'h', modules: [] })).toBe('празна');
  });

  it('puts a LAN before the гнезда that are there, which keep their Уред', () => {
    const f = frameFromTemplate('socket2', null); setSlots(f, 3);
    if (f.modules[0]!.kind === 'socket') f.modules[0]!.appliance = 'u1';
    expect(addModule(f, 'lan', 0)).toBe(true);
    expect(f.modules).toEqual([{ kind: 'lan', size: 1 }, { kind: 'socket', size: 1, socket: 'schuko', appliance: 'u1' }, { kind: 'socket', size: 1, socket: 'schuko' }]);
    expect(addModule(f, 'lan')).toBe(false);
  });

  it('moves a Модул to another place in the row, and nowhere outside it', () => {
    const f = frameFromTemplate('switchSocket', null); setSlots(f, 4); addModule(f, 'lan');
    expect(moveModule(f, 2, 0)).toBe(true);
    expect(f.modules.map((m) => m.kind)).toEqual(['lan', 'switch', 'socket']);
    expect(moveModule(f, 0, 1)).toBe(true);
    expect(f.modules.map((m) => m.kind)).toEqual(['switch', 'lan', 'socket']);
    expect([moveModule(f, 0, -1), moveModule(f, 2, 3), moveModule(f, 3, 0)]).toEqual([false, false, false]);
    expect(f.modules.map((m) => m.kind)).toEqual(['switch', 'lan', 'socket']);
  });

  it('names a LAN apart from the гнезда and the ключове', () => {
    const f = frameFromTemplate('socket2', null); setSlots(f, 5); addModule(f, 'lan');
    expect(frameSummary(f)).toBe('2 гнезда + LAN');
    addModule(f, 'lan');
    expect(frameSummary(f)).toBe('2 гнезда + 2 LAN');
    expect(frameSummary(frameFromTemplate('lan', null))).toBe('LAN');
    expect(moduleLabel(f.modules[2]!)).toBe('LAN розетка');
  });

  it('gives a Рамка with a LAN a symbol of its own, by the order of its Модули', () => {
    const key = (kinds: ('socket' | 'switch' | 'lan')[]) => {
      const f = frameFromTemplate('lan', null); f.slots = 5; f.modules = []; kinds.forEach((k) => addModule(f, k));
      return symbolKey({ id: 'd', name: 'd', wallId: null, x: 0, y: 0, z: 0, type: 'frame', ...f } satisfies Frame);
    };
    expect(new Set([key(['lan']), key(['socket']), key(['switch']), key(['lan', 'socket']), key(['socket', 'lan'])]).size).toBe(5);
  });
});
