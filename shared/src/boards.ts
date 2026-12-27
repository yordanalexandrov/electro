// The tree of a Табло (spec #27, §6 т. 1, 6): Апарати under Апарати, Вериги on the
// автомати and RCBO. The edits of the panel „Табла“ — „+“, „↳“ and „✕“ — as pure
// functions of the Project; a Cable of a deleted Верига is left without one.
import { freeCircuitColour } from './circuits.ts';
import { breakerUnresolved, breakerWidth, OVERCURRENT_KINDS, PARENT_KINDS, type Breaker, type BreakerKind, type Circuit, type Project } from './index.ts';

/** A row of the tree: the Табло itself, an Апарат or a Верига. */
export type BoardNode = { kind: 'panel' | 'breaker' | 'circuit'; id: string };

export type TreeRow = ({ kind: 'breaker'; breaker: Breaker } | { kind: 'circuit'; circuit: Circuit }) & { depth: number };

/** The rows of the tree of the Табло `panelId`, depth first, with their depth under the Табло. */
export function boardTree(P: Project, panelId: string): TreeRow[] {
  const out: TreeRow[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const b of P.breakers) {
      if (b.panelId !== panelId || b.parentId !== parentId) continue;
      out.push({ kind: 'breaker', breaker: b, depth });
      for (const c of P.circuits) if (c.breakerId === b.id) out.push({ kind: 'circuit', circuit: c, depth: depth + 1 });
      walk(b.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

const breaker = (P: Project, id: string) => P.breakers.find((b) => b.id === id);
/** „+“ puts under an Апарат the next kind down: Табло → главен прекъсвач → ДТЗ → автомат. */
const CHILD_KIND: Partial<Record<BreakerKind | 'panel', BreakerKind>> = { panel: 'main', main: 'rcd', rcd: 'mcb' };
/** The letter of the name: Q for a прекъсвач or автомат, F for a ДТЗ or SPD. */
const NAME_PREFIX: Record<BreakerKind, string> = { main: 'Q', mcb: 'Q', rcbo: 'Q', rcd: 'F', spd: 'F' };

/** An id no object of the Project has, from the counter `seq[kind]`: `prefix` and the next number. */
export function freshId(P: Project, kind: string, prefix: string): string {
  const taken = new Set([...P.layout.walls, ...P.layout.doors, ...P.layout.rooms, ...P.devices, ...P.cables, ...P.breakers, ...P.circuits, ...P.groups, ...P.beams, ...P.columns, ...P.holes, ...P.appliances, ...P.ceilings, ...P.linings, ...P.zones].map((o) => o.id));
  let id: string;
  do { P.seq[kind] = (P.seq[kind] || 0) + 1; id = prefix + P.seq[kind]; } while (taken.has(id));
  return id;
}
/** The next name of an Апарат of `kind`: Q1, Q2… or F1, F2… */
function nextName(P: Project, kind: BreakerKind): string {
  const prefix = NAME_PREFIX[kind], key = 'breaker' + prefix;
  P.seq[key] = (P.seq[key] || 0) + 1;
  return prefix + P.seq[key];
}

/** Whether „+“ on the row adds something under it: an Апарат under a Табло, главен прекъсвач or ДТЗ, a Верига on an автомат or RCBO without one. */
export function canHaveChild(P: Project, node: BoardNode): boolean {
  if (node.kind === 'panel') return true;
  if (node.kind === 'circuit') return false;
  const b = breaker(P, node.id);
  if (!b) return false;
  // one Верига per автомат or RCBO: the Верига reads by the name of its Апарат (Q1)
  return PARENT_KINDS.includes(b.kind) || (OVERCURRENT_KINDS.includes(b.kind) && !P.circuits.some((c) => c.breakerId === b.id));
}

/** „+“: an Апарат under the row (the next kind down), or a Верига on an автомат or RCBO; null where nothing goes. */
export function plus(P: Project, node: BoardNode): Breaker | Circuit | null {
  if (!canHaveChild(P, node)) return null;
  const parent = node.kind === 'breaker' ? breaker(P, node.id)! : null;
  if (parent && OVERCURRENT_KINDS.includes(parent.kind)) {
    const c: Circuit = { id: freshId(P, 'circuit', 'V'), breakerId: parent.id, name: '', kc: null, color: freeCircuitColour(P) };
    P.circuits.push(c);
    return c;
  }
  const kind = CHILD_KIND[parent ? parent.kind : 'panel'] ?? 'mcb';
  const small = kind === 'mcb';
  const b: Breaker = {
    id: freshId(P, 'breaker', 'A'), panelId: parent ? parent.panelId : node.id, parentId: parent?.id ?? null,
    kind, name: nextName(P, kind), In: small ? 16 : 40, curve: 'B', idn: 30, rcdType: 'A', poles: small ? '1P+N' : '2P', width: breakerWidth(kind),
  };
  P.breakers.push(b);
  return b;
}

/** Changes the kind of an Апарат, with the width of the new kind, unless it then cannot hold the Апарати or Вериги under it. */
export function setBreakerKind(P: Project, id: string, kind: BreakerKind): boolean {
  const b = breaker(P, id); if (!b) return false;
  if (P.breakers.some((x) => x.parentId === id) && !PARENT_KINDS.includes(kind)) return false;
  if (P.circuits.some((c) => c.breakerId === id) && !OVERCURRENT_KINDS.includes(kind)) return false;
  b.kind = kind; b.width = breakerWidth(kind);
  // the Нерешени стойности of fields the new kind does not have go with them (§11)
  const u = breakerUnresolved(kind, b.unresolved);
  if (u) b.unresolved = u; else delete b.unresolved;
  return true;
}

/** The Апарат `id` and every Апарат under it. */
export function branch(P: Project, id: string): Set<string> {
  const out = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const b of P.breakers) if (b.parentId && out.has(b.parentId) && !out.has(b.id)) { out.add(b.id); grew = true; }
  }
  return out;
}

/**
 * Where „↳“ can move the row: an Апарат under its Табло (null) or under another of its
 * Апарати that takes Апарати, outside its own branch; a Верига onto another автомат or RCBO of its Табло.
 */
export function moveTargets(P: Project, node: BoardNode): { id: string | null; breaker?: Breaker }[] {
  if (node.kind === 'circuit') {
    // within its Табло: on another one its Cables would not reach their Табло (Л1)
    const panelId = P.breakers.find((b) => b.id === P.circuits.find((c) => c.id === node.id)?.breakerId)?.panelId;
    return P.breakers.filter((b) => b.panelId === panelId && OVERCURRENT_KINDS.includes(b.kind)).map((b) => ({ id: b.id, breaker: b }));
  }
  const b = node.kind === 'breaker' ? breaker(P, node.id) : undefined;
  if (!b) return [];
  const own = branch(P, b.id);
  return [{ id: null }, ...P.breakers.filter((x) => x.panelId === b.panelId && !own.has(x.id) && PARENT_KINDS.includes(x.kind)).map((x) => ({ id: x.id, breaker: x }))];
}

/** „↳“: moves the row under `target`, if it is one of its `moveTargets`. */
export function moveUnder(P: Project, node: BoardNode, target: string | null): boolean {
  if (!moveTargets(P, node).some((t) => t.id === target)) return false;
  if (node.kind === 'circuit') {
    const c = P.circuits.find((x) => x.id === node.id); if (!c || target === null) return false;
    c.breakerId = target; return true;
  }
  const b = breaker(P, node.id); if (!b) return false;
  b.parentId = target;
  return true;
}

/** Drops the Вериги `ids`; their Cables are left without a Верига, and the Табла they fed without a захранваща Верига. */
function dropCircuits(P: Project, ids: Set<string>): void {
  P.circuits = P.circuits.filter((c) => !ids.has(c.id));
  for (const c of P.cables) if (c.circuitId !== null && ids.has(c.circuitId)) c.circuitId = null;
  // a подтабло fed by a deleted Верига becomes a Входно Табло
  for (const d of P.devices) if (d.type === 'panel' && d.feed !== undefined && ids.has(d.feed)) delete d.feed;
}
/** The DIN редове of the Изглед отпред without the empty ones at the end. */
export function trimRows(rows: string[][]): string[][] {
  while (rows.length && !rows[rows.length - 1]!.length) rows.pop();
  return rows;
}
/** Drops the Апарати `gone` with the Вериги on them, and from the ръчни места of their Табло (§6 т. 7). */
function dropBreakers(P: Project, gone: Set<string>): void {
  P.breakers = P.breakers.filter((b) => !gone.has(b.id));
  for (const d of P.devices) {
    if (d.type !== 'panel' || !d.front) continue;
    const rows = trimRows(d.front.map((r) => r.filter((id) => !gone.has(id))));
    // with no Апарат left on a ръчно място, the подредба is the tree's again
    if (rows.length) d.front = rows; else delete d.front;
  }
  dropCircuits(P, new Set(P.circuits.filter((c) => gone.has(c.breakerId)).map((c) => c.id)));
}

/** „✕“: deletes an Апарат with all under it, or a Верига. The Cables stay, without a Верига. */
export function remove(P: Project, node: BoardNode): void {
  if (node.kind === 'circuit') dropCircuits(P, new Set([node.id]));
  else if (node.kind === 'panel') removePanel(P, node.id);
  else dropBreakers(P, branch(P, node.id));
}

/** The Апарати and Вериги of a deleted Табло go with it; its Cables stay without a Верига. */
export function removePanel(P: Project, panelId: string): void {
  dropBreakers(P, new Set(P.breakers.filter((b) => b.panelId === panelId).map((b) => b.id)));
}

/**
 * The захранване of a Табло (§5, §6 т. 2): the Верига `feed` makes it a подтабло, null a Входно Табло.
 * A подтабло has no захранващ кабел of its own, so the one entered before is dropped and does not
 * come back (with its В1) when the feed is taken away again.
 */
export function setFeed(P: Project, panelId: string, feed: string | null): void {
  const d = P.devices.find((x) => x.id === panelId);
  if (d?.type !== 'panel') return;
  if (feed === null) { delete d.feed; return; }
  d.feed = feed;
  delete d.supplyLength; delete d.supplySection;
}
