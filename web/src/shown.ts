// The computed values the panel shows, each with its derivation (ADR 0001).
// The panel takes its numbers only from here and shows each with ⓘ, and
// explanation.test.ts checks every value here for a complete derivation.
import type { Cable, Derived, Project } from '@electro/shared';
import { cableLength, totalsByType, withReserve } from './geometry.ts';

export interface CableShown { length: Derived<number>; withReserve: Derived<number> }
export function cableShown(P: Project, c: Cable): CableShown {
  const length = cableLength(P, c);
  return { length, withReserve: withReserve(P, length) };
}

export interface ProjectShown {
  total: CableShown;
  /** by cable type, in the order the types first appear */
  byType: [type: string, values: CableShown][];
  cables: [cable: Cable, values: CableShown][];
}
export function projectShown(P: Project): ProjectShown {
  const t = totalsByType(P);
  const pair = (L: Derived<number>): CableShown => ({ length: L, withReserve: withReserve(P, L) });
  return {
    total: pair(t.all),
    byType: Object.entries(t.by).map(([k, L]) => [k, pair(L)]),
    cables: P.cables.map((c) => [c, cableShown(P, c)]),
  };
}
