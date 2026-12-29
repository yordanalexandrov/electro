// A click on the badge of a Проверка on the drawing (§10 т. 6): which badge is under it, and which
// rows of the panel „Проверки“ are its object's.
import type { CheckReport, CheckRow } from '@electro/shared/validate.ts';
import { ZONES, type PointerKind } from './input.ts';

/** A badge on the screen: the id of its object and its middle, client px. */
export interface Badge { id: string; x: number; y: number }

/** The object of the badge nearest to (x, y) and within the reach of the pointer; the one drawn later wins a tie. */
export function nearestBadge(badges: readonly Badge[], x: number, y: number, kind: PointerKind): string | null {
  let best: string | null = null, d = ZONES[kind].grab;
  for (const b of badges) { const k = Math.hypot(b.x - x, b.y - y); if (k <= d) { d = k; best = b.id; } }
  return best;
}

/** The object of the badge in `root` under the client point (x, y), null when there is none. A hidden badge has no box. */
export function badgeAt(root: ParentNode, x: number, y: number, kind: PointerKind): string | null {
  const all = [...root.querySelectorAll<SVGElement | HTMLElement>('[data-badge]')].flatMap((el): Badge[] => {
    const r = el.getBoundingClientRect(), id = el.dataset.badge;
    return id && r.width ? [{ id, x: r.left + r.width / 2, y: r.top + r.height / 2 }] : [];
  });
  return nearestBadge(all, x, y, kind);
}

/** The rows of the object `id`, as the panel lists them: its Грешки and Предупреждения, else its Приети отклонения. */
export function rowsOfObject(r: Pick<CheckReport, 'errors' | 'warnings' | 'accepted'>, id: string): CheckRow[] {
  const of = (rows: CheckRow[]) => rows.filter((x) => x.sel?.id === id), open = [...of(r.errors), ...of(r.warnings)];
  return open.length ? open : of(r.accepted);
}
