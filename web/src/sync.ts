// Saving the open Project to the server (spec #27, §4.3 т. 1). The whole
// document goes up about 1 s after the last change, and at once when the page
// is hidden or left. No diffs. One write is in flight at a time.
//
// The engine knows nothing of fetch or the DOM: `put` and `read` are given,
// so it runs the same under fake timers in tests.

/** What the indicator shows: „Записано“, „Записва…“, „Няма връзка“; `rejected` when the server refused the write. */
export type SyncStatus = 'saved' | 'saving' | 'offline' | 'rejected';

export interface SyncOptions<T> {
  /** the current document, read when a write starts */
  read: () => T;
  /** writes `data` as the next rev after `baseRev`; throws with a numeric `status` when the server refuses */
  put: (data: T, baseRev: number, keepalive: boolean) => Promise<{ rev: number }>;
  onStatus: (s: SyncStatus) => void;
  /** the server refused the write (409, 410, 400 …); autosave stops until the Project is opened again */
  onRejected?: (err: unknown) => void;
  /** the server took a write and is now at `rev`; `clean` when nothing here is unsaved any more */
  onSaved?: (rev: number, clean: boolean) => void;
  /** ms after the last change */
  delay?: number;
  /** ms between attempts while there is no connection */
  retry?: number;
}

/**
 * What to do about the rev the server has now (§4.3 т. 3): nothing
 * (`current`), load it quietly (`reload`), or look again later (`wait`: a
 * write is in flight or the Project was refused). `conflict`: something here
 * is unsaved, and it has been sent so the server answers with the Конфликт.
 * `deleted`: the Project was deleted from another device and nothing here is
 * unsaved; it is only read from now on (§4.4 т. 3–4).
 */
export type Verdict = 'current' | 'reload' | 'conflict' | 'deleted' | 'wait';

/** What the server says of the open Project (`GET /api/projects/:id/rev`). */
export interface Remote { rev: number; deletedAt: string | null }

export interface Sync {
  /** starts tracking a freshly loaded Project at `rev` */
  open(rev: number): void;
  /** the document changed: write it after the delay */
  changed(): void;
  /** writes what is unsaved now; resolves once nothing is unsaved or a write failed */
  flush(keepalive?: boolean): Promise<void>;
  /**
   * The server is at `remote.rev`. When it is ahead and something here is
   * unsaved, that is a Конфликт: what is unsaved is sent at once, so the
   * Конфликт comes back as the server's 409 through `onRejected`, the same as
   * one found by a write. A deleted Project with something unsaved is sent
   * the same way (`wait`): the server keeps it as an Автоматична Версия and
   * its 410 comes through `onRejected`.
   */
  check(remote: Remote): Verdict;
  readonly status: SyncStatus;
  readonly rev: number;
}

export function createSync<T>({ read, put, onStatus, onRejected, onSaved, delay = 1000, retry = 5000 }: SyncOptions<T>): Sync {
  let rev = 0;
  let dirty = false;
  let stopped = false;
  let status: SyncStatus = 'saved';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | null = null;
  /** goes up on every open(); a write that answers after it belongs to the Project before and is dropped */
  let gen = 0;

  const set = (s: SyncStatus) => { if (s !== status) { status = s; onStatus(s); } };
  const schedule = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { void write(false); }, ms); };

  async function write(keepalive: boolean): Promise<void> {
    clearTimeout(timer);
    if (inFlight) { await inFlight; return dirty && !stopped ? write(keepalive) : undefined; }
    if (!dirty || stopped) return;
    dirty = false;
    set('saving');
    const mine = gen;
    const attempt = (async () => {
      try {
        const r = (await put(read(), rev, keepalive)).rev;
        if (mine !== gen) return;
        rev = r;
        if (!dirty) set('saved');
        onSaved?.(r, !dirty);
      } catch (err) {
        if (mine !== gen) return;
        dirty = true;
        if (typeof (err as { status?: unknown })?.status === 'number') {
          stopped = true; set('rejected'); onRejected?.(err);
        } else {
          set('offline'); schedule(retry);
        }
      }
    })();
    inFlight = attempt;
    try { await attempt; } finally { if (inFlight === attempt) inFlight = null; }
    if (mine !== gen) return;
    // a change that came in while the write was in flight goes up next
    if (dirty && !stopped && status === 'saving') schedule(delay);
  }

  return {
    open(r) { gen++; inFlight = null; clearTimeout(timer); rev = r; dirty = false; stopped = false; set('saved'); },
    changed() {
      if (stopped) return;
      dirty = true;
      if (status !== 'offline') set('saving');
      schedule(status === 'offline' ? retry : delay);
    },
    flush: (keepalive = false) => write(keepalive),
    check(remote) {
      if (inFlight || stopped) return 'wait';
      if (remote.deletedAt) {
        if (!dirty) return 'deleted';
        void write(false);
        return 'wait';
      }
      if (remote.rev <= rev) return 'current';
      if (!dirty) return 'reload';
      // sent now, not after the delay: the server answers with its 409 and keeps the state it refuses
      void write(false);
      return 'conflict';
    },
    get status() { return status; },
    get rev() { return rev; },
  };
}
