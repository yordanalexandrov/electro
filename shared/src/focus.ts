// What „Покажи“ leaves on the drawing: a Вид на Верига, one Верига or one Осветителна група. The rest
// fades, or with „Скрий другите“ is not drawn. Pure functions of the Project.
import type { Project } from './index.ts';
import { circuitKind, type CircuitKind } from './circuits.ts';
import { groupKeys, groupMembers, lightingDevice } from './lighting.ts';

/** The choice of „Покажи“: everything, a Вид на Верига, a Верига (`c:<id>`) or an Осветителна група (`g:<id>`). */
export type Show = 'all' | CircuitKind | `c:${string}` | `g:${string}`;

/** Whether `show` is of this Project: its Верига or its група is there. */
export function showExists(P: Project, show: Show): boolean {
  if (show.startsWith('c:')) return P.circuits.some((c) => c.id === show.slice(2));
  if (show.startsWith('g:')) return P.groups.some((g) => g.id === show.slice(2));
  return true;
}

const devicesOf = (c: Project['cables'][number]): string[] => c.points.flatMap((p) => (p.kind === 'device' ? [p.deviceId] : []));

/** What a way pays to go through a Рамка or a lamp of something else, or to join at the Табло instead of in a кутия. */
const DETOUR = 1000;

/**
 * The way of a група: from its first lamp to the Табло, then from each other lamp and Рамка of it to the nearest
 * кутия already on the way, all by its Вериги. It goes round a Рамка or a lamp that is not of the група when it can. What
 * is inside a кутия is not in the Project, so two Кабели between the same кутия and Рамка both stay.
 */
function groupWay(P: Project, id: string): Set<string> {
  const members = groupMembers(P, id).map((d) => d.id), own = new Set([...members, ...groupKeys(P, id).map((k) => k.frame.id)]);
  const circuits = new Set(P.cables.filter((c) => c.circuitId && devicesOf(c).some((d) => members.includes(d))).map((c) => c.circuitId));
  const type = new Map(P.devices.map((d) => [d.id, d.type])), next = new Map<string, Map<string, string[]>>();
  const link = (a: string, b: string, cable: string) => { const to = next.get(a) ?? new Map<string, string[]>(); to.set(b, [...(to.get(b) ?? []), cable]); next.set(a, to); };
  for (const c of P.cables) {
    const at = circuits.has(c.circuitId) ? devicesOf(c) : [], a = at[0], b = at.at(-1);
    if (a && b && a !== b) { link(a, b, c.id); link(b, a, c.id); }
  }
  const price = (d: string) => (own.has(d) || type.get(d) === 'box' ? 1 : DETOUR);
  const nodes = new Set<string>(), cables = new Set<string>();
  /** The cheapest way from `from` to a place that is `there` joins what is kept. */
  const join = (from: string, there: (d: string) => boolean) => {
    const cost = new Map([[from, 0]]), back = new Map<string, string>(), open = new Set([from]);
    while (open.size) {
      const at = [...open].reduce((a, b) => (cost.get(b)! < cost.get(a)! ? b : a)); open.delete(at);
      if (there(at)) { for (let d: string | undefined = at; d; d = back.get(d)) { nodes.add(d); const b = back.get(d); if (b) for (const c of next.get(d)!.get(b)!) cables.add(c); } return; }
      for (const to of next.get(at)?.keys() ?? []) { const k = cost.get(at)! + price(to); if (k < (cost.get(to) ?? Infinity)) { cost.set(to, k); back.set(to, at); open.add(to); } }
    }
  };
  for (const [i, d] of [...own].entries()) if (!nodes.has(d)) join(d, (x) => (i === 0 ? type.get(x) === 'panel' : nodes.has(x)));
  return new Set([...own, ...nodes, ...cables]);
}

/** The ids of the устройства and the Кабели that `show` leaves as they are; null for all of them. */
export function focusIds(P: Project, show: Show): Set<string> | null {
  if (show === 'all' || !showExists(P, show)) return null;
  if (show.startsWith('g:')) return groupWay(P, show.slice(2));
  const circuits = new Set(P.circuits.filter((c) => (show.startsWith('c:') ? c.id === show.slice(2) : circuitKind(P, c).value === show)).map((c) => c.id));
  const out = new Set<string>();
  for (const c of P.cables) if (c.circuitId && circuits.has(c.circuitId)) { out.add(c.id); for (const d of devicesOf(c)) out.add(d); }
  // the lamps and the Ключове are of the lighting before they have a Кабел too
  if (show === 'lighting') for (const d of P.devices) if (lightingDevice(d)) out.add(d.id);
  return out;
}
