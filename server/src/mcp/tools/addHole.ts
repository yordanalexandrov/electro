// A разрешен Отвор in a Греда, a Колона or a стоманобетонна стена, only on the word of the user (#149, ADR 0005).
// The one thing of the Конструкция that MCP can change.
import type { Project } from '@electro/shared';
import { WALL_MATERIALS } from '@electro/shared/constants.ts';
import { addHole as addHoleTo, holeHostSpan, holeMisfit, permitHole } from '@electro/shared/holes.ts';
import { obstacleName } from '@electro/shared/obstacles.ts';
import { beamAxis, HOLE_DIA, holePos, holeThrough, type HoleAt } from '@electro/shared/structure.ts';
import { z } from 'zod';
import { changeInput, changeProject } from '../change.ts';
import { describeHole } from '../describe.ts';
import { m } from '../places.ts';
import { resolve } from '../resolve.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const NO_REASON = 'Разрешеният Отвор иска причина: кой и как го е съгласувал. Не я измисляй, попитай потребителя.';
/** How far off its host a given point may be, m. */
const AT_TOL = 0.02;

export const addHole = defineTool({
  name: 'add_hole',
  title: 'Нов Отвор',
  description: 'Прави разрешен Отвор в Греда, Колона или стоманобетонна стена. Само когато потребителят изрично е поръчал Отвора и е казал защо е разрешен; иначе първо го попитай. '
    + 'Приложението не преценява носимостта. Отговорът дава мястото, височината, диаметъра и причината: изброй ги на потребителя за конструктора. '
    + 'После прекарай Кабелите с edit_cables и място { hole } във via, с id от отговора. '
    + 'За Кабел по стена, в която опира Греда, сложи Отвора близо до лицето на стената и на височината на пояса, ако Гредата стига дотам. Друго от Конструкцията не може да се променя.',
  input: z.object({
    ...changeInput,
    in: z.string().describe('Греда, Колона или стоманобетонна стена: id или единствено име от get_routing_context'),
    along: z.number().min(0).optional().describe('метри от началото („от“) на Гредата или стената до центъра на Отвора'),
    at: z.tuple([z.number(), z.number()]).optional().describe('вместо along: [x, y] на центъра по Плана, в метри. За Колона само то; без него е средата ѝ'),
    height: z.number().min(0).optional().describe('метри от готовия под до центъра; без нея е средата на височината на Гредата, Колоната или стената'),
    diameter: z.number().min(5).max(1000).default(HOLE_DIA * 1000).describe('диаметър, mm'),
    reason: z.string({ error: NO_REASON }).trim().min(1, NO_REASON).max(1000).describe('защо е разрешен, с думите на потребителя, напр. „съгласуван с конструктора“'),
  }),
  readOnly: false,
  run: ({ in: ref, along, at, height, diameter, reason, ...input }, ctx) => changeProject(ctx, input, (P) => {
    const host = hostOf(P, ref), name = obstacleName(P, { kind: host.host, id: host.hostId }), span = holeHostSpan(P, host)!;
    if (height !== undefined && (height < span.z0 || height > span.z1)) throw new ToolRefusal(heightText(name, span, diameter));
    const [x, y] = pointOf(P, host, name, along, at);
    const o = addHoleTo(P, host, x, y, height ?? null);
    if (!o || !permitHole(o, reason)) throw new ToolRefusal(NO_REASON);
    o.dia = diameter / 1000;
    const p = holePos(P, o), off = Math.hypot(p.x - x, p.y - y);
    if (off > holeThrough(P, o) / 2 + AT_TOL) throw new ToolRefusal(`Точката [${x.toFixed(2)}, ${y.toFixed(2)}] не е в ${name}, а на ${m(off)} m от оста.`);
    const bad = holeMisfit(P, o);
    switch (bad?.why) {
      case 'length': throw new ToolRefusal(`Отвор Ø${diameter} mm там излиза от края на ${name}: дължината е ${m(span.length)} m.`);
      case 'height': throw new ToolRefusal(heightText(name, span, diameter));
      case 'opening': throw new ToolRefusal(`Отворът попада във врата или прозорец в ${name}.`);
      case 'hole': { const other = P.holes.find((h) => h.id === bad.id)!; throw new ToolRefusal(`Там вече има Отвор ${other.name} (Ø${Math.round(other.dia * 1000)} mm). Ползвай него или избери друго място.`); }
    }
    return {
      project: P,
      summary: {
        'нов Отвор': { id: o.id, име: o.name, ...describeHole(P, o) },
        носимост: `Приложението не преценява дали ${name} може да понесе Отвора. Кажи го на потребителя и му изброй мястото, височината, диаметъра и причината, за да ги даде на конструктора.`,
      },
    };
  }),
});

/** To the millimetre: half a diameter is not a whole centimetre. */
const mm = (v: number) => v.toFixed(3).replace('.', ',');
const heightText = (name: string, s: { z0: number; z1: number }, diameter: number) =>
  `Отвор Ø${diameter} mm не е целият в ${name} на тази височина: тя е от ${m(s.z0)} до ${m(s.z1)} m, а центърът може да е от ${mm(s.z0 + diameter / 2000)} до ${mm(s.z1 - diameter / 2000)} m.`;

/** What `ref` names of the things an Отвор can be in. */
function hostOf(P: Project, ref: string): HoleAt {
  const of = (host: HoleAt['host'], kind: string, items: readonly { id: string; name: string }[]) => items.map((x) => ({ id: x.id, name: x.name, host, kind }));
  const x = resolve([...of('beam', 'Греда', P.beams), ...of('column', 'Колона', P.columns), ...of('wall', 'стена', P.layout.walls)], ref, {
    one: 'Греда, Колона или стена', hint: 'get_routing_context ги показва.', describe: (o) => ({ вид: o.kind }),
  });
  const w = x.host === 'wall' ? P.layout.walls.find((o) => o.id === x.id)! : undefined;
  if (w && w.material !== 'concrete') throw new ToolRefusal(`Стена ${w.name} е от ${WALL_MATERIALS[w.material]}. Отвор има само в Греда, Колона или стоманобетонна стена; през тази стена Кабелът минава и без него.`);
  return { host: x.host, hostId: x.id };
}

/** Where along the host, in the plan. */
function pointOf(P: Project, { host, hostId }: HoleAt, name: string, along: number | undefined, at: [number, number] | undefined): [number, number] {
  if (along !== undefined && at) throw new ToolRefusal('Дай само едно от along и at.');
  if (at) return at;
  if (host === 'column') {
    if (along !== undefined) throw new ToolRefusal(`За ${name} дай at: [x, y] по Плана, или нищо за средата ѝ.`);
    const c = P.columns.find((x) => x.id === hostId)!;
    return [c.x, c.y];
  }
  const L = holeHostSpan(P, { host, hostId })!.length;
  if (along === undefined) throw new ToolRefusal(`Кажи къде в ${name} е Отворът: along или at.`);
  if (along > L + 1e-6) throw new ToolRefusal(`${name} е с дължина ${m(L)} m, а along е ${m(along)}.`);
  const line = host === 'wall' ? P.layout.walls.find((w) => w.id === hostId)! : beamAxis(P.beams.find((b) => b.id === hostId)!), k = L ? along / L : 0;
  return [line.x1 + (line.x2 - line.x1) * k, line.y1 + (line.y2 - line.y1) * k];
}
