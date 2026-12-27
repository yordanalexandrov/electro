// The ids and the names of new objects, counted in `seq` of the Project, which they change.
import type { Project } from './index.ts';

/** An id no object of the Project has, from the counter `seq[kind]`: `prefix` and the next number. */
export function freshId(P: Project, kind: string, prefix: string): string {
  const taken = new Set([...P.layout.walls, ...P.layout.doors, ...P.layout.rooms, ...P.devices, ...P.cables, ...P.breakers, ...P.circuits, ...P.groups, ...P.beams, ...P.columns, ...P.holes, ...P.appliances, ...P.ceilings, ...P.linings, ...P.zones].map((o) => o.id));
  let id: string;
  do id = nextName(P, kind, prefix); while (taken.has(id));
  return id;
}
/** Keeps the id of a deleted object from `freshId`, or a Прието отклонение of it would pass on to a later one. */
export function retireId(P: Project, kind: string, prefix: string, id: string): void {
  const n = id.startsWith(prefix) ? Number(/^\d+$/.exec(id.slice(prefix.length))?.[0] ?? 0) : 0;
  if (n > (P.seq[kind] ?? 0)) P.seq[kind] = n;
}
/** The next name counted in `seq[kind]`: „К3“, „Каб7“. */
export function nextName(P: Project, kind: string, prefix: string): string { P.seq[kind] = (P.seq[kind] || 0) + 1; return prefix + P.seq[kind]; }
