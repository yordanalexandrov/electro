// Откачените обекти (spec #27, §14 т. 14, Л11): what is left on a wall a Повторен внос took away.
import type { Project, ReportObject } from './index.ts';

/** An Откачен обект (§14 т. 14, Л11): one on a wall a Повторен внос took away. */
export interface Detached { kind: ReportObject['kind']; id: string; name: string }

/** Every Откачен обект of `P`, in the order of the document. */
export function detachedObjects(P: Project): Detached[] {
  const gone = new Set(P.goneWalls.map((w) => w.id));
  if (!gone.size) return [];
  const out: Detached[] = [];
  for (const d of P.devices) if (d.wallId && gone.has(d.wallId)) out.push({ kind: 'device', id: d.id, name: d.name });
  for (const c of P.cables) if (c.points.some((p) => p.kind === 'wall' && gone.has(p.wallId))) out.push({ kind: 'cable', id: c.id, name: c.name });
  for (const o of P.holes) if (o.host === 'wall' && gone.has(o.hostId)) out.push({ kind: 'hole', id: o.id, name: o.name });
  for (const o of P.linings) if (gone.has(o.wallId)) out.push({ kind: 'lining', id: o.id, name: o.name });
  for (const o of P.zones) if (o.on === 'wall' && gone.has(o.wallId)) out.push({ kind: 'zone', id: o.id, name: o.name });
  return out;
}

/** Drops the gone walls nothing is on any more: an Откачен обект dragged onto a wall or deleted lets its wall go. */
export function pruneGoneWalls(P: Project): void {
  if (!P.goneWalls.length) return;
  const used = new Set<string>();
  for (const d of P.devices) if (d.wallId) used.add(d.wallId);
  for (const c of P.cables) for (const p of c.points) if (p.kind === 'wall') used.add(p.wallId);
  for (const o of P.holes) if (o.host === 'wall') used.add(o.hostId);
  for (const o of P.linings) used.add(o.wallId);
  for (const o of P.zones) if (o.on === 'wall') used.add(o.wallId);
  P.goneWalls = P.goneWalls.filter((w) => used.has(w.id));
}
