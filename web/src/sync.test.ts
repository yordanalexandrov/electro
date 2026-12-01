import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSync, type SyncStatus } from './sync.ts';

type Call = { data: unknown; baseRev: number; keepalive: boolean; resolve: (rev: number) => void; reject: (e: unknown) => void };

let calls: Call[];
let statuses: SyncStatus[];
let doc: { name: string };

/** the server's answer to GET /api/projects/:id/rev */
const at = (rev: number, deletedAt: string | null = null) => ({ rev, deletedAt });

function setup() {
  return createSync({
    read: () => doc,
    put: (data, baseRev, keepalive) => new Promise<{ rev: number }>((res, reject) => {
      calls.push({ data, baseRev, keepalive, resolve: (rev) => res({ rev }), reject });
    }),
    onStatus: (s) => statuses.push(s),
  });
}

beforeEach(() => { vi.useFakeTimers(); calls = []; statuses = []; doc = { name: 'А' }; });
afterEach(() => vi.useRealTimers());

describe('sync', () => {
  it('writes the whole Project about 1 s after the last change, against the rev it last saw', async () => {
    const sync = setup();
    sync.open(5);
    sync.changed();
    await vi.advanceTimersByTimeAsync(600);
    doc = { name: 'Б' };
    sync.changed();
    await vi.advanceTimersByTimeAsync(900);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(calls).toMatchObject([{ data: { name: 'Б' }, baseRev: 5, keepalive: false }]);
  });

  it('shows „Записва…“ from the change until the server answers, then „Записано“', async () => {
    const sync = setup();
    sync.open(1);
    expect(sync.status).toBe('saved');
    sync.changed();
    expect(sync.status).toBe('saving');
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status).toBe('saving');
    calls[0]!.resolve(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses).toEqual(['saving', 'saved']);
    expect(sync.rev).toBe(2);
  });

  it('writes at once on flush, with keepalive when the page is going away', async () => {
    const sync = setup();
    sync.open(1);
    sync.changed();
    const done = sync.flush(true);
    expect(calls).toMatchObject([{ baseRev: 1, keepalive: true }]);
    calls[0]!.resolve(2);
    await done;
    expect(sync.status).toBe('saved');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
  });

  it('does not write when nothing changed', async () => {
    const sync = setup();
    sync.open(1);
    await sync.flush();
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(0);
  });

  it('shows „Няма връзка“ when the request fails and tries again every few seconds', async () => {
    const sync = setup();
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]!.reject(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status).toBe('offline');
    await vi.advanceTimersByTimeAsync(4999);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls[1]).toMatchObject({ baseRev: 1 });
    calls[1]!.resolve(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(statuses).toEqual(['saving', 'offline', 'saving', 'saved']);
  });

  it('sends a change made during a write after it, against the new rev', async () => {
    const sync = setup();
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    doc = { name: 'Б' };
    sync.changed();
    calls[0]!.resolve(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status).toBe('saving');
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls[1]).toMatchObject({ data: { name: 'Б' }, baseRev: 2 });
    calls[1]!.resolve(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.status).toBe('saved');
  });

  it('stops and reports when the server refuses the write, until the Project is opened again', async () => {
    const rejected: unknown[] = [];
    const sync = createSync({
      read: () => doc,
      put: () => Promise.reject({ status: 409 }),
      onStatus: (s) => statuses.push(s),
      onRejected: (e) => rejected.push(e),
    });
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    expect(sync.status).toBe('rejected');
    expect(rejected).toEqual([{ status: 409 }]);
    sync.changed();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sync.status).toBe('rejected');
    sync.open(7);
    expect(sync.status).toBe('saved');
  });

  it('ignores a write that answers after another Project was opened', async () => {
    const sync = setup();
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    sync.open(40);
    calls[0]!.resolve(2);
    await vi.advanceTimersByTimeAsync(0);
    expect(sync.rev).toBe(40);
    expect(sync.status).toBe('saved');
    calls.length = 0;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(0);
  });

  it('does not retry the old Project once another one is opened', async () => {
    const sync = setup();
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    calls[0]!.reject(new TypeError('Failed to fetch'));
    await vi.advanceTimersByTimeAsync(0);
    sync.open(40);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toHaveLength(1);
  });

  it('reports every write the server took, with the new rev and whether anything is still unsaved', async () => {
    const saved: [number, boolean][] = [];
    const sync = createSync({
      read: () => doc,
      put: (data, baseRev, keepalive) => new Promise<{ rev: number }>((res, reject) => {
        calls.push({ data, baseRev, keepalive, resolve: (rev) => res({ rev }), reject });
      }),
      onStatus: () => {},
      onSaved: (rev, clean) => saved.push([rev, clean]),
    });
    sync.open(1);
    sync.changed();
    await vi.advanceTimersByTimeAsync(1000);
    sync.changed();
    calls[0]!.resolve(2);
    await vi.advanceTimersByTimeAsync(1000);
    calls[1]!.resolve(3);
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).toEqual([[2, false], [3, true]]);
  });

  describe('a change from another device (check)', () => {
    it('reloads when the server is ahead and nothing here is unsaved', () => {
      const sync = setup();
      sync.open(3);
      expect(sync.check(at(3))).toBe('current');
      expect(sync.check(at(4))).toBe('reload');
    });

    it('sends what is unsaved at once when the server is ahead, so the Конфликт comes from the server with its 409', async () => {
      const rejected: unknown[] = [];
      const sync = createSync({
        read: () => doc,
        put: (data, baseRev, keepalive) => new Promise<{ rev: number }>((res, reject) => {
          calls.push({ data, baseRev, keepalive, resolve: (rev) => res({ rev }), reject });
        }),
        onStatus: () => {},
        onRejected: (e) => rejected.push(e),
      });
      sync.open(3);
      doc = { name: 'моето' };
      sync.changed();
      expect(sync.check(at(4))).toBe('conflict');
      // no waiting for the delay: the server keeps mine as an Автоматична Версия and answers with theirs
      expect(calls).toMatchObject([{ data: { name: 'моето' }, baseRev: 3 }]);
      calls[0]!.reject({ status: 409, body: { error: 'conflict', rev: 4 } });
      await vi.advanceTimersByTimeAsync(0);
      expect(rejected).toEqual([{ status: 409, body: { error: 'conflict', rev: 4 } }]);
      expect(sync.status).toBe('rejected');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(calls).toHaveLength(1);
    });

    it('is a Конфликт while there is no connection and something is unsaved', async () => {
      const sync = setup();
      sync.open(3);
      sync.changed();
      await vi.advanceTimersByTimeAsync(1000);
      calls[0]!.reject(new TypeError('Failed to fetch'));
      await vi.advanceTimersByTimeAsync(0);
      expect(sync.check(at(4))).toBe('conflict');
    });

    it('waits while a write is in flight, since the newer rev may be its own', async () => {
      const sync = setup();
      sync.open(3);
      sync.changed();
      await vi.advanceTimersByTimeAsync(1000);
      expect(sync.check(at(4))).toBe('wait');
      calls[0]!.resolve(4);
      await vi.advanceTimersByTimeAsync(0);
      expect(sync.check(at(4))).toBe('current');
    });

    it('does nothing more once the Project was refused', async () => {
      const sync = createSync({ read: () => doc, put: () => Promise.reject({ status: 409 }), onStatus: () => {} });
      sync.open(3);
      sync.changed();
      await vi.advanceTimersByTimeAsync(1000);
      expect(sync.check(at(9))).toBe('wait');
    });
  });

  describe('a Project deleted from another device (check)', () => {
    const DEL = '2026-12-01T10:00:00.000Z';

    it('is deleted when nothing here is unsaved', () => {
      const sync = setup();
      sync.open(3);
      expect(sync.check(at(3, DEL))).toBe('deleted');
      expect(calls).toHaveLength(0);
    });

    it('sends what is unsaved at once, so the server keeps it as an Автоматична Версия and answers 410', async () => {
      const rejected: unknown[] = [];
      const sync = createSync({
        read: () => doc,
        put: (data, baseRev, keepalive) => new Promise<{ rev: number }>((res, reject) => {
          calls.push({ data, baseRev, keepalive, resolve: (rev) => res({ rev }), reject });
        }),
        onStatus: () => {},
        onRejected: (e) => rejected.push(e),
      });
      sync.open(3);
      doc = { name: 'моето' };
      sync.changed();
      expect(sync.check(at(3, DEL))).toBe('wait');
      expect(calls).toMatchObject([{ data: { name: 'моето' }, baseRev: 3 }]);
      calls[0]!.reject({ status: 410, body: { error: 'deleted' } });
      await vi.advanceTimersByTimeAsync(0);
      expect(rejected).toEqual([{ status: 410, body: { error: 'deleted' } }]);
      expect(sync.check(at(3, DEL))).toBe('wait');
    });

    it('waits while a write is in flight: its 410 tells', async () => {
      const sync = setup();
      sync.open(3);
      sync.changed();
      await vi.advanceTimersByTimeAsync(1000);
      expect(sync.check(at(3, DEL))).toBe('wait');
      expect(calls).toHaveLength(1);
    });
  });
});
