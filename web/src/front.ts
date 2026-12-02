// Изглед отпред на Таблото (spec #27, §6 т. 7): the Корпуси, their DIN редове and the Апарати on them.
// The подредба comes from the tree of the Табло, and a ДТЗ starts a new row with its group when the
// group does not fit in what is left of the row but fits in one. Once an Апарат is dragged, the rows
// are the Табло's own (`front`, the ръчни места): a change to the tree does not move them, a new Апарат
// goes to the first free place after the one before it in the tree, and „Подреди отново автоматично“
// drops them. The Проверки of the view, Л8–Л10, and the Корпуси Л8 offers. Pure functions of the Project.
import { ENCLOSURE_SIZES, enclosureText, num, type Breaker, type Device, type Enclosure, type Project } from '@electro/shared';
import { boardTree, branch, trimRows } from './boards.ts';
import type { XY } from './geometry.ts';
import type { Finding, Selection } from './validate.ts';

/** A Табло: the device of type `panel`. */
export type Panel = Extract<Device, { type: 'panel' }>;

/** The Табло `id`, if there is one. */
export const panelById = (P: Project, id: string): Panel | undefined => P.devices.find((d): d is Panel => d.id === id && d.type === 'panel');
/**
 * The Корпус of a Табло: the one chosen in its properties, else the automatic one, the smallest usual one its
 * Апарати fit in (`autoEnclosure`).
 */
export const enclosureOf = (P: Project, d: Panel): Enclosure => d.enclosure ?? autoEnclosure(P, d.id);
/** The DIN редове in all the Корпуси of `e`. */
const rowsIn = (e: Enclosure) => e.count * e.rows;
/** The places in all the Корпуси of `e`, DIN модули. */
export const placesIn = (e: Enclosure): number => rowsIn(e) * e.modules;

/** The Апарати of the Табло in the order of its tree. */
const treeBreakers = (P: Project, panelId: string): Breaker[] => boardTree(P, panelId).flatMap((r) => (r.kind === 'breaker' ? [r.breaker] : []));
/** The group of a ДТЗ: it and every Апарат under it, in the order of the tree. */
function group(P: Project, rcd: Breaker): Breaker[] {
  const ids = branch(P, rcd.id);
  return treeBreakers(P, rcd.panelId).filter((b) => ids.has(b.id));
}
/** The DIN модули the Апарати `bs` take side by side. */
const widthOf = (bs: Breaker[]) => bs.reduce((s, b) => s + b.width, 0);

/** The rows by the tree: a ДТЗ whose group fits in one row is not split between rows. */
function autoRows(P: Project, panelId: string, M: number): string[][] {
  const rows: string[][] = [[]];
  let w = 0;
  const newRow = () => { rows.push([]); w = 0; };
  for (const b of treeBreakers(P, panelId)) {
    if (b.kind === 'rcd') { const gw = widthOf(group(P, b)); if (w > 0 && gw <= M && w + gw > M) newRow(); }
    if (w > 0 && w + b.width > M) newRow();
    rows[rows.length - 1]!.push(b.id); w += b.width;
  }
  return rows[0]!.length ? rows : [];
}

/** The ръчни места, with every Апарат that has none put at the first free place after the one before it in the tree. */
function manualRows(P: Project, panelId: string, front: string[][], e: Enclosure): string[][] {
  const tree = treeBreakers(P, panelId), own = new Map(tree.map((b) => [b.id, b]));
  const seen = new Set<string>();
  const rows = front.map((r) => r.filter((id) => own.has(id) && !seen.has(id) && !!seen.add(id)));
  while (rows.length < rowsIn(e)) rows.push([]);
  const used = (r: string[]) => widthOf(r.map((id) => own.get(id)!));
  const find = (id: string): [number, number] | null => { for (const [r, row] of rows.entries()) { const i = row.indexOf(id); if (i >= 0) return [r, i]; } return null; };
  const after = (a: [number, number], b: [number, number]) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);
  let prev: [number, number] = [0, -1];
  for (const b of tree) {
    const at = find(b.id);
    if (at) { prev = at; continue; }
    // its group is the one of the Апарат it is under: it goes after the last of that group that has a place
    let [r, i] = prev;
    if (b.parentId !== null) {
      const own = branch(P, b.id);
      for (const id of branch(P, b.parentId)) {
        const p = own.has(id) ? null : find(id);
        if (p && after(p, [r, i])) [r, i] = p;
      }
    }
    if (used(rows[r]!) + b.width <= e.modules) { rows[r]!.splice(i + 1, 0, b.id); prev = [r, i + 1]; continue; }
    let k = rows.findIndex((row, j) => j > r && used(row) + b.width <= e.modules);
    if (k < 0) { rows.push([]); k = rows.length - 1; }
    rows[k]!.push(b.id); prev = [k, rows[k]!.length - 1];
  }
  return rows;
}

/** The DIN редове of the Табло with the ids of their Апарати, at least as many as its Корпуси have; with `e`, as if it had that Корпус. */
export function frontRows(P: Project, panelId: string, e?: Enclosure): string[][] {
  const d = panelById(P, panelId);
  if (!d) return [];
  const enc = e ?? enclosureOf(P, d);
  const rows = d.front ? manualRows(P, panelId, d.front, enc) : autoRows(P, panelId, enc.modules);
  while (rows.length < rowsIn(enc)) rows.push([]);
  // an empty row outside the Корпус is not a row of the Табло
  const inside = rows.slice(0, rowsIn(enc));
  return [...inside, ...trimRows(rows.slice(rowsIn(enc)))];
}

export interface FrontItem { breaker: Breaker; /** from the left of the row, DIN модули */ col: number }
export interface FrontRow {
  items: FrontItem[];
  /** DIN модули taken */
  used: number;
  /** in a Корпус; else „извън Корпуса“ */
  inside: boolean;
}
export interface FrontLayout {
  enclosure: Enclosure;
  rows: FrontRow[];
  /** the rows are the ръчни места of the Табло, not the tree's */
  manual: boolean;
  /** the Корпус is not chosen: it is the smallest that is enough */
  auto: boolean;
  /** DIN модули of all the Апарати */
  used: number;
}

/** The Изглед отпред of the Табло `panelId`; with `e`, as if it had that Корпус. */
export function frontLayout(P: Project, panelId: string, e?: Enclosure): FrontLayout {
  const d = panelById(P, panelId);
  const enc = e ?? (d ? enclosureOf(P, d) : SIZES[0]!);
  const byId = new Map(P.breakers.map((b) => [b.id, b]));
  const rows = frontRows(P, panelId, enc).map((ids, i): FrontRow => {
    let col = 0;
    const items = ids.map((id) => { const breaker = byId.get(id)!, it = { breaker, col }; col += breaker.width; return it; });
    return { items, used: col, inside: i < rowsIn(enc) };
  });
  return { enclosure: enc, rows, manual: !!d?.front, auto: !e && !d?.enclosure, used: rows.reduce((s, r) => s + r.used, 0) };
}

/** Whether the Апарати do not fit in the Корпус: a row outside it, or one wider than it (Л8). */
export const overflows = (L: FrontLayout): boolean => L.rows.some((r) => (!r.inside && r.items.length) || r.used > L.enclosure.modules);
/** Whether fewer than `share` of the places of the Корпус are free (Л9). */
const tight = (L: FrontLayout, share: number) => placesIn(L.enclosure) - L.used < share * placesIn(L.enclosure) - 1e-9;

/**
 * Drags the Апарат `id` in the Изглед отпред: before the Апарат `before` in the row `row`, or at the end of
 * that row. The rows become the ръчни места of the Табло. Nothing changes, and false comes back, when the
 * row has no room for it. The tree is not changed (§6 т. 7).
 */
export function moveInFront(P: Project, panelId: string, id: string, to: { row: number; before: string | null }): boolean {
  const d = panelById(P, panelId), b = P.breakers.find((x) => x.id === id);
  if (!d || !b || b.panelId !== panelId || to.before === id || to.row < 0) return false;
  const byId = new Map(P.breakers.map((x) => [x.id, x]));
  const before = frontRows(P, panelId), rows = before.map((r) => r.filter((x) => x !== id));
  while (rows.length <= to.row) rows.push([]);
  const row = rows[to.row]!;
  if (widthOf(row.map((x) => byId.get(x)!)) + b.width > enclosureOf(P, d).modules) return false;
  const i = to.before ? row.indexOf(to.before) : -1;
  if (i < 0) row.push(id); else row.splice(i, 0, id);
  // dropped where it was: the подредба stays as it is, by the tree or by hand
  if (JSON.stringify(trimRows(rows)) === JSON.stringify(trimRows(before.map((r) => [...r])))) return false;
  d.front = trimRows(rows);
  return true;
}

/** „Подреди отново автоматично“: the Апарати of the Табло go back to the подредба from the tree. */
export function autoArrange(P: Project, panelId: string): void {
  const d = panelById(P, panelId);
  if (d) delete d.front;
}

/** The usual Корпуси, one or two side by side, from the smallest: by places, then one before two, then fewer rows. */
const SIZES: readonly Enclosure[] = [1, 2].flatMap((count) => ENCLOSURE_SIZES.map(([rows, modules]) => ({ count, rows, modules })))
  .sort((a, b) => placesIn(a) - placesIn(b) || a.count - b.count || a.rows - b.rows);

/**
 * The usual Корпуси that are enough for the Апарати of the Табло, from the smallest: those in which they fit
 * (no Л8) and leave the reserve of Л9. Each is tried with its own layout, by the tree or the ръчни места,
 * so the Корпус of the Табло itself is not read.
 */
function enoughFor(P: Project, panelId: string): Enclosure[] {
  return SIZES.filter((e) => { const L = frontLayout(P, panelId, e); return !overflows(L) && !tight(L, P.settings.spareShare); });
}

/** The smallest Корпуси that are enough for the Апарати of the Табло, the three that Л8 offers. */
export const enclosureOffers = (P: Project, panelId: string): Enclosure[] => enoughFor(P, panelId).slice(0, 3);

/**
 * The automatic Корпус of a Табло whose Корпус is not chosen: the smallest usual one that is enough (the
 * smallest of all for a Табло without Апарати). When none is enough, the largest, and Л8 shows it.
 */
export function autoEnclosure(P: Project, panelId: string): Enclosure {
  return enoughFor(P, panelId)[0] ?? SIZES.reduce((a, b) => (placesIn(b) > placesIn(a) ? b : a));
}

/** An Апарат as a finding names it: its name (Q1, F1), or its id while it has none. */
const nm = (b: Breaker) => b.name || b.id;
/** „ред“ or „реда“ after `n`. */
const rowWord = (n: number) => (n === 1 ? 'ред' : 'реда');

/** Л8, Л9 and Л10 of every Табло (§10). */
export function frontFindings(P: Project): Finding[] {
  const out: Finding[] = [];
  for (const d of P.devices) {
    if (d.type !== 'panel') continue;
    const L = frontLayout(P, d.id), e = L.enclosure, places = placesIn(e);
    const sel = { kind: 'device' as const, id: d.id }, name = 'Табло ' + d.name;
    if (overflows(L)) {
      const outside = L.rows.filter((r) => !r.inside && r.items.length).length;
      const wide = L.rows.flatMap((r, i) => (r.used > e.modules ? [`ред ${i + 1}: ${r.used} > ${e.modules} модула`] : []));
      const parts = [`${L.used} DIN модула в ${enclosureText(e)}`, ...(outside ? [`${outside} ${rowWord(outside)} извън Корпуса`] : []), ...wide];
      out.push({ check: 'Л8', sel, name, detail: parts.join('; ') });
    } else if (L.used && tight(L, P.settings.spareShare)) {
      const free = places - L.used;
      out.push({ check: 'Л9', sel, name, detail: `свободни ${free} от ${places} места (${num(100 * free / places, 0)} %) < ${num(100 * P.settings.spareShare, 0)} %` });
    }
    // Л10: a ДТЗ and the Апарати under it on one row, side by side, so that the гребенна шина reaches them
    const at = new Map<string, [number, number]>();
    L.rows.forEach((r, i) => r.items.forEach((it, j) => at.set(it.breaker.id, [i, j])));
    for (const b of P.breakers) {
      if (b.panelId !== d.id || b.kind !== 'rcd') continue;
      const g = group(P, b);
      if (g.length < 2) continue;
      const [row] = at.get(b.id)!, sel = { kind: 'breaker' as const, id: b.id }, name = 'Апарат ' + nm(b);
      const away = g.filter((x) => at.get(x.id)![0] !== row);
      if (away.length) { out.push({ check: 'Л10', sel, name, detail: `${away.map(nm).join(', ')} на друг ред` }); continue; }
      const idx = g.map((x) => at.get(x.id)![1]), ids = new Set(g.map((x) => x.id));
      const between = L.rows[row]!.items.slice(Math.min(...idx), Math.max(...idx) + 1).filter((it) => !ids.has(it.breaker.id));
      if (between.length) out.push({ check: 'Л10', sel, name, detail: `между тях е ${between.map((it) => nm(it.breaker)).join(', ')}` });
    }
  }
  return out;
}

/**
 * The гребенни шини of a row: over each ДТЗ in it, from its first to its last Апарат side by side with it
 * that is in its group; `whole` when the whole group is under it (else it is drawn dashed, Л10).
 */
export function busesOf(P: Project, row: FrontRow): { rcd: Breaker; from: number; to: number; whole: boolean }[] {
  const out: { rcd: Breaker; from: number; to: number; whole: boolean }[] = [];
  row.items.forEach((it, i) => {
    if (it.breaker.kind !== 'rcd') return;
    const g = group(P, it.breaker), ids = new Set(g.map((b) => b.id));
    let a = i, z = i;
    while (a > 0 && ids.has(row.items[a - 1]!.breaker.id)) a--;
    while (z < row.items.length - 1 && ids.has(row.items[z + 1]!.breaker.id)) z++;
    const last = row.items[z]!;
    out.push({ rcd: it.breaker, from: row.items[a]!.col, to: last.col + last.breaker.width, whole: z - a + 1 === g.length });
  });
  return out;
}

// ---- the sheet: world units are DIN модули, x to the right and y down ----

/** The height of a DIN ред and of an Апарат on it, the gap over it for the шина, and the margins, DIN модули. */
export const ROW_H = 6, AP_H = 4, AP_TOP = 1.4, PAD = 1, ENC_GAP = 2, BOARD_GAP = 6, HEAD = 3, OUT_GAP = 2;

export interface Box { x: number; y: number; w: number; h: number }
export interface FrontRowBox extends Box { row: number; inside: boolean; layout: FrontRow }
export interface FrontApBox extends Box { breaker: Breaker; row: number }
export interface FrontBoard extends Box {
  panel: Panel;
  layout: FrontLayout;
  /** the Корпуси, side by side */
  enclosures: Box[];
  /** the red frame „извън Корпуса“, when a row is outside */
  outside: Box | null;
  rows: FrontRowBox[];
  aps: FrontApBox[];
}

/** Every Табло of the Project, side by side, with where its Корпуси, rows and Апарати are on the sheet. */
export function frontScene(P: Project): FrontBoard[] {
  const out: FrontBoard[] = [];
  let x0 = 0;
  for (const panel of P.devices) {
    if (panel.type !== 'panel') continue;
    const L = frontLayout(P, panel.id), e = L.enclosure, M = e.modules, R = rowsIn(e);
    const encW = M + 2 * PAD, encH = PAD + e.rows * ROW_H, top = HEAD;
    const enclosures = Array.from({ length: e.count }, (_, k) => ({ x: x0 + k * (encW + ENC_GAP), y: top, w: encW, h: encH }));
    const outRows = L.rows.length - R, outY = top + encH + OUT_GAP;
    const rows = L.rows.map((layout, g): FrontRowBox => {
      const inside = g < R;
      const x = inside ? enclosures[Math.floor(g / e.rows)]!.x + PAD : x0 + PAD;
      const y = inside ? top + PAD + (g % e.rows) * ROW_H : outY + PAD + (g - R) * ROW_H;
      return { x, y, w: M, h: ROW_H, row: g, inside, layout };
    });
    const aps = rows.flatMap((r) => r.layout.items.map((it): FrontApBox => ({ breaker: it.breaker, row: r.row, x: r.x + it.col, y: r.y + AP_TOP, w: it.breaker.width, h: AP_H })));
    const widest = Math.max(M, ...L.rows.map((r) => r.used)) + 2 * PAD;
    const outside = outRows > 0 ? { x: x0, y: outY, w: widest, h: PAD + outRows * ROW_H } : null;
    const w = Math.max(e.count * encW + (e.count - 1) * ENC_GAP, widest), h = outside ? outside.y + outside.h : top + encH;
    out.push({ panel, layout: L, x: x0, y: 0, w, h, enclosures, outside, rows, aps });
    x0 += w + BOARD_GAP;
  }
  return out;
}

/** The middle of what `sel` is in the Изглед отпред: an Апарат, the Апарат of a Верига, or a Табло; else null. */
export function frontCentre(P: Project, sel: Selection): XY | null {
  const id = sel.kind === 'circuit' ? P.circuits.find((c) => c.id === sel.id)?.breakerId : sel.id;
  for (const b of frontScene(P)) {
    const ap = (sel.kind === 'breaker' || sel.kind === 'circuit') && b.aps.find((a) => a.breaker.id === id);
    if (ap) return { x: ap.x + ap.w / 2, y: ap.y + ap.h / 2 };
    if (sel.kind === 'device' && b.panel.id === sel.id) return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  }
  return null;
}

/** Whether `p` is in the box `b`, its edges with it. */
const inBox = (b: Box, p: XY) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;

/** The Апарат at `p`, else the Табло whose Корпус or name is there. */
export function frontHit(scene: FrontBoard[], p: XY): { kind: 'breaker' | 'device'; id: string } | null {
  for (const b of scene) {
    const ap = b.aps.find((a) => inBox(a, p));
    if (ap) return { kind: 'breaker', id: ap.breaker.id };
    if (inBox(b, p)) return { kind: 'device', id: b.panel.id };
  }
  return null;
}

/**
 * Where an Апарат of the Табло `panelId` dropped at `p` goes: the row under `p`, before the first Апарат
 * whose middle is right of `p`, or at the end of the row. Null off the rows of that Табло.
 */
export function frontDrop(scene: FrontBoard[], panelId: string, p: XY): { row: number; before: string | null } | null {
  const b = scene.find((x) => x.panel.id === panelId);
  const r = b?.rows.find((x) => p.y >= x.y && p.y < x.y + x.h && p.x >= x.x - PAD && p.x <= x.x + Math.max(x.w, x.layout.used) + PAD);
  if (!b || !r) return null;
  const next = b.aps.find((a) => a.row === r.row && a.x + a.w / 2 > p.x);
  return { row: r.row, before: next?.breaker.id ?? null };
}
