// How the ways past the obstacles of a Трасе read: what was taken, and why a Кабел cannot be drawn (spec #140, „Трасе“).
import type { CablePoint, Project } from '@electro/shared';
import { obstacleText, type Cleared, type Obstacle, type Passed, type Tried } from '@electro/shared/detour.ts';
import { wallById, wallLen } from '@electro/shared/geometry.ts';
import { fmt as m } from '@electro/shared/util.ts';
import { pointText } from './places.ts';

/** The most ways a refusal names. */
const MAX_TRIED = 8;

/** „Греда Г1: през Отвор О1 (Ø 50 mm)“, one for each obstacle on the way. */
export const passedText = (P: Project, passed: readonly Passed[]): string[] => passed.map((x) => `${obstacleText(P, x.obstacle)}: ${x.label}`);

const runText = (P: Project, points: readonly CablePoint[], i: number) => `участъкът от „${pointText(P, points[i]!)}“ до „${pointText(P, points[i + 1]!)}“`;

/** What is in the way, with where it is on the wall when no list of the Конструкция says it. */
function place(P: Project, o: Obstacle): string {
  const name = obstacleText(P, o), zone = o.kind === 'zone' ? P.zones.find((z) => z.id === o.id)?.reason.trim() : '';
  if (zone) return `${name} (${zone})`;
  const b = o.block;
  return b && !(o.through && o.kind === 'beam') ? `${name} (по стената ${m(b.u0)}–${m(b.u1)} m, височина ${m(b.z0)}–${m(Math.min(b.z1, P.layout.H))} m)` : name;
}

/** What участък `o.i` of a Трасе goes through: „участъкът от … до … минава през Греда Г1“. */
export const throughText = (P: Project, points: readonly CablePoint[], o: Obstacle): string => `${runText(P, points, o.i)} минава през ${o.kind === 'opening' ? 'отвора на ' : ''}${place(P, o)}`;

function triedText(P: Project, { ways, length, why }: Tried): string {
  const how = ways.length ? passedText(P, ways).join('; ') : 'направо';
  const reason = 'findings' in why
    ? `води до ${[...new Set(why.findings.map((f) => `${f.check.id} „${f.check.title}“ (${f.name}${f.detail ? `, ${f.detail}` : ''})`))].join(', ')}`
    : `${why.obstacle.kind === 'opening' ? 'минава през' : 'пречи'} ${place(P, why.obstacle)}`;
  return `- ${how}: ${m(length)} m; ${reason}`;
}

/** Why the Трасе is refused, the possibilities with their length, and what else can be done. */
export function blockedText(P: Project, x: Extract<Cleared, { ok: false }>): string {
  const { obstacle: o, points, hosts, straight, inside } = x, out: string[] = [];
  if (o.kind === 'opening') {
    const door = P.layout.doors.find((d) => d.id === o.id)!, top = door.z + door.h, w = wallById(P, door.wallId)!;
    return `${throughText(P, points, o)}. Мини над него (над ${m(top)} m, например с belt: "ceiling"), ${door.z > 0 ? `под него (под ${m(door.z)} m), ` : ''}`
      + `в пода или по друга стена. Стена ${w.name} е дълга ${m(wallLen(w))} m.`;
  }
  out.push(`${throughText(P, points, o)} и няма допустим обход.`);
  const others = x.all.filter((y) => y.id !== o.id);
  if (others.length) out.push(`По Трасето са още: ${others.map((y) => place(P, y)).join('; ')}.`);
  // the ones that only stop at the obstacle itself say nothing new
  const tried = x.tried.filter((t) => t.ways.length || !('obstacle' in t.why));
  if (tried.length) out.push('Възможности:', ...tried.slice(0, MAX_TRIED).map((t) => triedText(P, t)), ...(tried.length > MAX_TRIED ? [`- и още ${tried.length - MAX_TRIED} по-дълги`] : []));
  for (const h of hosts) {
    const has = P.holes.some((k) => k.hostId === h.id);
    out.push(`- през нов Отвор в ${obstacleText(P, h)}: направо Кабелът е ${m(straight)} m; ${has ? 'сегашните Отвори в нея не вършат работа тук' : 'сега там няма Отвор'}. Може да се направи Отвор, но само ако потребителят каже: попитай го.`);
  }
  if (inside) out.push(`${obstacleText(P, inside)} е по дължината на стената: води Кабела по тавана пред нея или по-ниско по стената и слизай право при устройството.`);
  out.push('Може да избереш и друго Трасе с други места във via.');
  return out.join('\n');
}
