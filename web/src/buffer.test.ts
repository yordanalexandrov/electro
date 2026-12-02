import { emptyProject } from '@electro/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { dropUnsaved, loadUnsaved, saveUnsaved, toSend } from './buffer.ts';

/** localStorage as the browser has it, with a size cap to stand in for the quota */
function memoryStorage(cap = Infinity): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { if (v.length > cap) throw new DOMException('full', 'QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
  };
}

let store: Storage;
beforeEach(() => { store = memoryStorage(); });

describe('the unsaved buffer', () => {
  it('keeps what is unsaved in a Project with the rev it was based on', () => {
    const p = { ...emptyProject(), name: 'Кухня' };
    saveUnsaved(store, 'a', p, 7);
    expect(loadUnsaved(store, 'a')).toEqual({ data: p, baseRev: 7 });
    expect(loadUnsaved(store, 'b')).toBeNull();
  });

  it('keeps the writeId of the write that was sent from it, and none when nothing was sent yet (#82)', () => {
    const p = emptyProject();
    saveUnsaved(store, 'a', p, 7, 'w-1');
    expect(loadUnsaved(store, 'a')).toEqual({ data: p, baseRev: 7, writeId: 'w-1' });
    saveUnsaved(store, 'a', p, 8);
    expect(loadUnsaved(store, 'a')).toEqual({ data: p, baseRev: 8 });
  });

  it('reads a buffer written before a deploy through the migration chain', () => {
    // a v3 buffer, as a client from before the v4 schema left it
    const wall = { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 3, y2: 0, th: 0.1, material: 'brick' };
    store.setItem('electro.unsaved.a', JSON.stringify({ baseRev: 4, data: { v: 3, name: 'Стар', H: 2.6, walls: [wall] } }));
    expect(loadUnsaved(store, 'a')).toMatchObject({ baseRev: 4, data: { v: 17, layout: { H: 2.6, walls: [wall] } } });
  });

  it('is gone once dropped, and only for that Project', () => {
    saveUnsaved(store, 'a', emptyProject(), 1);
    saveUnsaved(store, 'b', emptyProject(), 2);
    dropUnsaved(store, 'a');
    expect(loadUnsaved(store, 'a')).toBeNull();
    expect(loadUnsaved(store, 'b')).toMatchObject({ baseRev: 2 });
  });

  it('says so, without throwing, when the browser will not take it', () => {
    expect(saveUnsaved(memoryStorage(10), 'a', emptyProject(), 1)).toBe(false);
  });

  it('sets aside an entry it cannot read, so the next change does not overwrite it', () => {
    const bad = JSON.stringify({ baseRev: 1, data: { v: 4, layout: { walls: 'x' } } });
    store.setItem('electro.unsaved.a', bad);
    expect(loadUnsaved(store, 'a')).toBe('unreadable');
    expect(loadUnsaved(store, 'a')).toBeNull();
    expect(store.getItem('electro.unreadable.a')).toBe(bad);
    store.setItem('electro.unsaved.b', '{not json');
    expect(loadUnsaved(store, 'b')).toBe('unreadable');
  });
});

describe('what goes up when a Project is opened', () => {
  const server = { ...emptyProject(), name: 'Баня' };
  const mine = { ...server, name: 'Моята баня' };

  it('is nothing when there is no buffer, or it holds what the server has', () => {
    expect(toSend(null, { data: server, rev: 3, writeId: null })).toBeNull();
    expect(toSend({ data: server, baseRev: 2 }, { data: server, rev: 3, writeId: null })).toBeNull();
  });

  it('is the buffer against the rev it was based on: a write from elsewhere since then is a Конфликт', () => {
    expect(toSend({ data: mine, baseRev: 2, writeId: 'w-1' }, { data: server, rev: 3, writeId: 'w-other' }))
      .toEqual({ data: mine, baseRev: 2, writeId: 'w-1' });
    expect(toSend({ data: mine, baseRev: 2 }, { data: server, rev: 3, writeId: null })).toEqual({ data: mine, baseRev: 2 });
  });

  it('is nothing when the write sent from the buffer was taken but the page did not hear back (a reload)', () => {
    expect(toSend({ data: mine, baseRev: 2, writeId: 'w-1' }, { data: mine, rev: 3, writeId: 'w-1' })).toBeNull();
  });

  it('is what changed after that write, against the rev the server gave it, so no Конфликт with itself', () => {
    const more = { ...mine, name: 'Още по-моята баня' };
    expect(toSend({ data: more, baseRev: 2, writeId: 'w-1' }, { data: mine, rev: 3, writeId: 'w-1' }))
      .toEqual({ data: more, baseRev: 3 });
  });
});
