// The S Pen test page (issue #66): what it records and the report the user copies
// into the issue. It checks the ten points left unconfirmed in docs/research/s-pen.md
// on Galaxy Tab, S24 Ultra and in DeX (spec #27, §18 „Устройства“).

/** Where an event happened: the 2D canvas, the three.js scene or the page itself. */
export type Surface = '2d' | '3d' | 'page';

/** One event as the test page records it. */
export interface RecordedEvent {
  /** ms since the page opened */
  t: number;
  type: string;
  surface: Surface;
  pointerId?: number;
  pointerType?: string;
  isPrimary?: boolean;
  button?: number;
  buttons?: number;
  pressure?: number;
  tiltX?: number;
  tiltY?: number;
  altitudeAngle?: number;
  x?: number;
  y?: number;
  /** the viewport when the event came, for „near the edge“; it changes on rotation and in a DeX window */
  view?: { width: number; height: number };
  coalesced?: number;
  /** whether the hover target matched CSS `:hover` at this event */
  hoverCss?: boolean;
  key?: string;
  shiftKey?: boolean;
}

export interface Observations {
  hover: { penHoverMoves: number; cssHoverDuringPenHover: boolean };
  /**
   * Pen `pointerover`/`pointerenter` followed by hover moves (the pen came near) or straight
   * by `pointerdown` (only at contact); `pointerout`/`pointerleave` after hover or straight after `pointerup`.
   */
  boundary: {
    overOnHover: number; overOnContact: number; enterOnHover: number; enterOnContact: number;
    outOnHover: number; outOnLift: number; leaveOnHover: number; leaveOnLift: number;
  };
  sideButton: {
    /** distinct pen `button/buttons` pairs, sorted */
    pairs: string[];
    /** pen `pointerdown` with zero pressure: the side button pressed in the air */
    downWithoutContact: number;
    contextmenu: number;
    contextmenuWhilePenDown: number;
  };
  mixed: {
    /** touch `pointerdown`s (palm, thumb, fingers) while a pen is down */
    touchDownsWhilePenDown: number;
    /** `pointercancel` by pointerType */
    cancels: Record<string, number>;
    /** the most touch pointers down at once next to a pen, on the 2D canvas and in the three.js scene */
    maxTouchesWithPen: Record<Exclude<Surface, 'page'>, number>;
  };
  /** [min, max] while the pen touches; null when never seen */
  pen: {
    pressure: Range;
    tiltX: Range;
    tiltY: Range;
    altitudeAngle: Range;
    maxCoalesced: number;
    /** `pointerrawupdate` events from the pen (Chrome sends them only in a secure context) */
    rawUpdates: number;
  };
  /** pen strokes started within EDGE px of the viewport edge, and pen `pointercancel`s there and elsewhere */
  edge: { strokesNearEdge: number; cancelsNearEdge: number; cancelsElsewhere: number };
  page: {
    /** distinct `key` values of `keydown`, sorted */
    keys: string[];
    /** `pointerdown` with the right mouse button (DeX) */
    rightMouseDowns: number;
    /** history back (Esc or a Back gesture/action in DeX) */
    popstate: number;
    /** times the page went hidden (e.g. DeX minimised the browser) */
    hidden: number;
  };
}

/** How close to the edge of the viewport counts as „near the edge“ for system gestures, in CSS px. */
export const EDGE = 32;

export type Range = [number, number] | null;
const widen = (r: Range, v: number | undefined): Range =>
  v === undefined || Number.isNaN(v) ? r : r ? [Math.min(r[0], v), Math.max(r[1], v)] : [v, v];

const isPen = (e: RecordedEvent) => e.pointerType === 'pen';
const isPenHover = (e: RecordedEvent) => isPen(e) && e.type === 'pointermove' && e.buttons === 0;
const nearEdge = ({ x, y, view }: RecordedEvent) =>
  x !== undefined && y !== undefined && view !== undefined &&
  (x < EDGE || y < EDGE || x > view.width - EDGE || y > view.height - EDGE);

export interface Observer {
  add(e: RecordedEvent): void;
  result(): Observations;
}

/**
 * Takes events one by one and keeps only counters, so a long session on the device
 * loses nothing and the page does not have to keep every event.
 */
export function createObserver(): Observer {
  const hover = { penHoverMoves: 0, cssHoverDuringPenHover: false };
  const boundary: Observations['boundary'] = {
    overOnHover: 0, overOnContact: 0, enterOnHover: 0, enterOnContact: 0,
    outOnHover: 0, outOnLift: 0, leaveOnHover: 0, leaveOnLift: 0,
  };
  const pairs = new Set<string>();
  const sideButton = { downWithoutContact: 0, contextmenu: 0, contextmenuWhilePenDown: 0 };
  const mixed: Observations['mixed'] = { touchDownsWhilePenDown: 0, cancels: {}, maxTouchesWithPen: { '2d': 0, '3d': 0 } };
  const pen: Observations['pen'] = { pressure: null, tiltX: null, tiltY: null, altitudeAngle: null, maxCoalesced: 0, rawUpdates: 0 };
  const edge = { strokesNearEdge: 0, cancelsNearEdge: 0, cancelsElsewhere: 0 };
  const keys = new Set<string>();
  const page = { rightMouseDowns: 0, popstate: 0, hidden: 0 };
  const penDown = new Set<number>();
  const touchDown = new Set<number>();
  /** pen over/enter waiting for the next pen event that is not over/enter/out/leave */
  const pending = new Set<'over' | 'enter'>();
  /** the last pen event that is not over/enter/out/leave, for out/leave */
  let lastPen: RecordedEvent | undefined;

  function addPen(e: RecordedEvent): void {
    if (e.type === 'pointerrawupdate') { pen.rawUpdates++; return; }
    pairs.add(`${e.button ?? ''}/${e.buttons ?? ''}`);
    if (e.buttons && (e.type === 'pointerdown' || e.type === 'pointermove')) {
      pen.pressure = widen(pen.pressure, e.pressure);
      pen.tiltX = widen(pen.tiltX, e.tiltX);
      pen.tiltY = widen(pen.tiltY, e.tiltY);
      pen.altitudeAngle = widen(pen.altitudeAngle, e.altitudeAngle);
      pen.maxCoalesced = Math.max(pen.maxCoalesced, e.coalesced ?? 0);
    }

    if (e.type === 'pointerover' || e.type === 'pointerenter') { pending.add(e.type === 'pointerover' ? 'over' : 'enter'); return; }
    if (e.type === 'pointerout' || e.type === 'pointerleave') {
      const which = e.type === 'pointerout' ? 'out' : 'leave';
      if (lastPen?.type === 'pointerup' || lastPen?.type === 'pointercancel') boundary[`${which}OnLift`]++;
      else if (lastPen && isPenHover(lastPen)) boundary[`${which}OnHover`]++;
      return;
    }
    for (const which of pending) {
      if (e.type === 'pointerdown') boundary[`${which}OnContact`]++;
      else if (isPenHover(e)) boundary[`${which}OnHover`]++;
    }
    pending.clear();
    lastPen = e;

    if (isPenHover(e)) {
      hover.penHoverMoves++;
      if (e.hoverCss) hover.cssHoverDuringPenHover = true;
    } else if (e.type === 'pointerdown') {
      penDown.add(e.pointerId ?? 0);
      if (nearEdge(e)) edge.strokesNearEdge++;
      if (!e.pressure) sideButton.downWithoutContact++;
    } else if (e.type === 'pointerup' || e.type === 'pointercancel') {
      penDown.delete(e.pointerId ?? 0);
      if (e.type === 'pointercancel') {
        if (nearEdge(e)) edge.cancelsNearEdge++;
        else edge.cancelsElsewhere++;
      }
    }
  }

  function addTouch(e: RecordedEvent): void {
    if (e.type === 'pointerdown') {
      touchDown.add(e.pointerId ?? 0);
      if (penDown.size) {
        mixed.touchDownsWhilePenDown++;
        if (e.surface !== 'page') mixed.maxTouchesWithPen[e.surface] = Math.max(mixed.maxTouchesWithPen[e.surface], touchDown.size);
      }
    } else if (e.type === 'pointerup' || e.type === 'pointercancel') {
      touchDown.delete(e.pointerId ?? 0);
    }
  }

  return {
    add(e) {
      if (e.type === 'keydown' && e.key) keys.add(e.key);
      else if (e.type === 'popstate') page.popstate++;
      else if (e.type === 'visibilitychange:hidden') page.hidden++;
      else if (e.type === 'contextmenu') {
        sideButton.contextmenu++;
        if (penDown.size) sideButton.contextmenuWhilePenDown++;
        return;
      }
      if (e.type === 'pointerdown' && e.button === 2 && e.pointerType === 'mouse') page.rightMouseDowns++;
      if (e.type === 'pointercancel' && e.pointerType) mixed.cancels[e.pointerType] = (mixed.cancels[e.pointerType] ?? 0) + 1;
      if (e.pointerType === 'touch') addTouch(e);
      else if (isPen(e)) addPen(e);
    },
    result: () => structuredClone({
      hover, boundary, sideButton: { pairs: [...pairs].sort(), ...sideButton }, mixed, pen, edge,
      page: { keys: [...keys].sort(), ...page },
    }),
  };
}

/** What the recorded events show for each of the ten points; the user still judges them. */
export function observe(events: RecordedEvent[]): Observations {
  const o = createObserver();
  events.forEach(o.add);
  return o.result();
}

/** One of the ten points from „Непроверено (тест на таблета)“ in docs/research/s-pen.md. */
export interface Point {
  n: number;
  title: string;
  /** what the user does on the device */
  how: string;
  /** what the research expects */
  expected: string;
}

export const POINTS: readonly Point[] = [
  {
    n: 1,
    title: 'Hover с писалката',
    how: 'Дръжте писалката над платното, без да го докосвате, и бавно я вдигайте. Отбележете от какво разстояние спира hover. Минете над сивото квадратче: оцветява ли се (CSS :hover)? Повторете в Chrome и в Samsung Internet, с Air view включен и изключен.',
    expected: 'pointermove с pen и buttons 0; CSS :hover вероятно се обновява.',
  },
  {
    n: 2,
    title: 'pointerover/enter/out/leave при доближаване',
    how: 'Доближете писалката до платното отдалеч, задръжте, докоснете, вдигнете и я махнете далеч. Повторете няколко пъти.',
    expected: 'Chromium игнорира Android HOVER_ENTER/EXIT, затова enter/leave може да идват само около допира.',
  },
  {
    n: 3,
    title: 'Бутонът отстрани',
    how: 'Във въздуха над платното натиснете бутона отстрани, после докоснете с натиснат бутон. Направете го с „Open Air command with Pen button“ включено и изключено (Settings → Advanced features → S Pen).',
    expected: 'При hover buttons става 1 (не 2); при включен Air command страницата не получава натискането.',
  },
  {
    n: 4,
    title: 'Длан на екрана (palm rejection)',
    how: 'Опрете длан на платното, докато чертаете с писалката. После опрете палец.',
    expected: 'Дланта или не идва като touch, или идва и после pointercancel.',
  },
  {
    n: 5,
    title: 'Пръсти и писалка едновременно',
    how: 'Задръжте писалката долу и мащабирайте с два пръста: веднъж в 2D, веднъж в 3D (OrbitControls).',
    expected: 'pen и touch са primary едновременно; дали OrbitControls приема пръстите до писалката, не е известно.',
  },
  {
    n: 6,
    title: 'matchMedia за hover и pointer',
    how: 'Вижте таблицата „matchMedia“. Запишете я в двата браузъра, със и без Book Cover Keyboard / тъчпад.',
    expected: 'hover: none и pointer: coarse; any-hover: hover само с външна мишка.',
  },
  {
    n: 7,
    title: 'pressure, tilt, altitudeAngle',
    how: 'Чертайте с различен натиск и наклон.',
    expected: 'pressure и tiltX/Y идват за S Pen (само за пълнота).',
  },
  {
    n: 8,
    title: 'Системни жестове от ръба',
    how: 'Чертайте от средата към всеки ръб на екрана и започвайте черти до ръба (навигация, Edge panel).',
    expected: 'Жест на системата прекъсва чертата с pointercancel.',
  },
  {
    n: 9,
    title: 'Същото на S24 Ultra',
    how: 'Повторете 1, 3 и 6 на телефона. Отбележете hover обхвата, бутона, Air command и ширината на viewport-а в портрет и пейзаж.',
    expected: 'Като таблета; viewport около 384–412 CSS px в портрет.',
  },
  {
    n: 10,
    title: 'DeX',
    how: 'В DeX с мишка и клавиатура: таблицата „matchMedia“; натиснете Tab, Esc, Shift и десен бутон на мишката върху платното; запишете размера на прозореца и на цял екран (бутон „Цял екран“).',
    expected: 'hover: none, any-hover: hover; Tab и Esc стигат до страницата; Esc може да е „назад“; десният бутон може да минимизира.',
  },
];

/** The phone or tablet under test; not a Device in the sense of the glossary. */
export type TestDevice = 'tab' | 's24' | 'dex';
export type Browser = 'chrome' | 'samsung' | 'other';
export type Result = 'as-expected' | 'differs' | 'partial' | 'untested';

export const DEVICES: Record<TestDevice, string> = { tab: 'Galaxy Tab', s24: 'S24 Ultra', dex: 'DeX' };
export const BROWSERS: Record<Browser, string> = { chrome: 'Chrome', samsung: 'Samsung Internet', other: 'друг' };
export const RESULTS: Record<Result, string> = {
  'as-expected': 'Както в проучването',
  differs: 'Различно',
  partial: 'Частично',
  untested: 'Непроверено',
};

export function browserOf(ua: string): Browser {
  if (/SamsungBrowser\//.test(ua)) return 'samsung';
  if (/Chrome\//.test(ua) && !/Edg\/|OPR\//.test(ua)) return 'chrome';
  return 'other';
}

/** What the page reads once about the device: user agent, screen, DPR. */
export interface Env {
  userAgent: string;
  secureContext: boolean;
  devicePixelRatio: number;
  maxTouchPoints: number;
  screen: { width: number; height: number };
  [more: string]: unknown;
}

export interface Viewport { width: number; height: number; fullscreen: boolean }
export interface Answer { result: Result; notes: string }

export interface ReportInput {
  device: TestDevice;
  browser: Browser;
  /** ISO time */
  createdAt: string;
  env: Env;
  media: Record<string, boolean>;
  /** every distinct viewport size seen, with whether it was fullscreen */
  viewports: Viewport[];
  answers: Partial<Record<number, Answer>>;
  /** what the observer saw over the whole session */
  observed: Observations;
  /** the last events, for reading by hand */
  log: RecordedEvent[];
}

export interface Report {
  kind: 'electro-s-pen-test';
  device: TestDevice;
  browser: Browser;
  createdAt: string;
  env: Env;
  points: { n: number; title: string; result: Result; notes: string; observed: unknown }[];
  log: RecordedEvent[];
}

/** The JSON the user puts in issue #66: per point the answer and what the page saw. */
export function buildReport(input: ReportInput): Report {
  const o = input.observed;
  const observed: Record<number, unknown> = {
    1: o.hover,
    2: o.boundary,
    3: o.sideButton,
    4: { touchDownsWhilePenDown: o.mixed.touchDownsWhilePenDown, cancels: o.mixed.cancels },
    5: { maxTouchesWithPen: o.mixed.maxTouchesWithPen },
    6: { media: input.media },
    7: o.pen,
    8: o.edge,
    9: { viewports: input.viewports, hover: o.hover, sideButton: o.sideButton },
    10: { media: input.media, ...o.page, viewports: input.viewports },
  };
  return {
    kind: 'electro-s-pen-test',
    device: input.device,
    browser: input.browser,
    createdAt: input.createdAt,
    env: input.env,
    points: POINTS.map((p) => {
      const a = input.answers[p.n];
      return { n: p.n, title: p.title, result: a?.result ?? 'untested', notes: a?.notes ?? '', observed: observed[p.n] };
    }),
    log: input.log,
  };
}

/** e.g. `s-pen-tab-chrome-2026-12-02T10-15.json` */
export function reportFileName(r: Report): string {
  return `s-pen-${r.device}-${r.browser}-${r.createdAt.slice(0, 16).replace(':', '-')}.json`;
}
