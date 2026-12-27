import { LAYING_PLACES, LayingPlaceSchema, SECTIONS, type Cable, type CablePoint, type Project } from '@electro/shared';
import { addCable, changeCable, removeCable, segmentsAlong } from '@electro/shared/cables.ts';
import { TYPES } from '@electro/shared/constants.ts';
import { clearRoute, type Draft, type Passed } from '@electro/shared/detour.ts';
import { cableLength } from '@electro/shared/geometry.ts';
import { layRoute } from '@electro/shared/route.ts';
import { newSegments } from '@electro/shared/segments.ts';
import { z } from 'zod';
import { changeInput, changeProject } from '../change.ts';
import { describeCable, round } from '../describe.ts';
import { blockedText, passedText } from '../detours.ts';
import { findObject, objectsOf } from '../objects.ts';
import { placeInput, placePoint, pointText, problemText, type Place } from '../places.ts';
import { resolve } from '../resolve.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const via = z.array(placeInput).max(100);
const section = z.number().refine((s) => (SECTIONS as readonly number[]).includes(s), `Сечението е едно от ${SECTIONS.join('; ')} mm².`).describe('сечение, mm²');
const cores = z.int().min(2).max(5);
const place = `Къде е положен по цялата дължина: ${Object.entries(LAYING_PLACES).map(([k, v]) => `${k} (${v})`).join(', ')}`;

const addInput = z.strictObject({
  from: z.string().describe('Устройство, от което тръгва (Табло, Разклонителна кутия, Рамка, Лампа, Извод за кабел): id или единствено име'),
  to: z.string().describe('Устройство, до което стига: id или единствено име'),
  via: via.default([]).describe('Местата между тях, по реда на Кабела. Ъглите се добавят сами'),
  circuit: z.string().describe('Верига: id или единствено име'),
  section,
  cores: cores.default(3).describe('брой Жила'),
  name: z.string().trim().min(1).max(100).optional().describe('име; без него е следващото „Каб…“'),
  place: LayingPlaceSchema.default('plaster').describe(place),
  conduit: z.boolean().default(true).describe('в гофре'),
});
type Add = z.output<typeof addInput>;

const cableRef = z.string().describe('Кабел: id или единствено име');
const changeCableInput = z.strictObject({
  cable: cableRef,
  via: via.optional().describe('Ново Трасе: всички места между двата края, по реда на Кабела, както при нов. [] е направо. Без него Трасето остава'),
  from: z.string().optional().describe('друго устройство в началото; само заедно с via'),
  to: z.string().optional().describe('друго устройство в края; само заедно с via'),
  circuit: z.string().nullable().optional().describe('Верига: id или единствено име; null го оставя без Верига'),
  section: section.optional(),
  cores: cores.optional().describe('брой Жила'),
  place: LayingPlaceSchema.optional().describe(place),
  conduit: z.boolean().optional().describe('в гофре, по цялата дължина'),
});
type Change = z.output<typeof changeCableInput>;

export const editCables = defineTool({
  name: 'edit_cables',
  title: 'Чертане на Кабели',
  description: 'Добавя, променя и трие Кабели, всичко в едно извикване; първо се трие, после се променя и добавя. За нов Кабел се дават двете устройства и местата, през които минава; виж ги с get_routing_context. '
    + 'За съществуващ се дава само каквото се сменя: името, id-то и останалото се запазват, затова го променяй, вместо да го триеш и чертаеш наново. Дадено сечение или брой Жила решава Нерешената стойност. '
    + 'Сървърът добавя ъглите: на същата стена, между стени, които се допират, и до тавана или пода. Участък, който не лежи на стена, таван или под, се отказва. '
    + 'През тухлена стена или гипсокартон се минава по тавана или с две точки една срещу друга: същото място и височина, по една на всяко лице. '
    + 'Записва се всичко или нищо. Връща Трасетата, дължините с разликата и какво е ново и отпаднало от Проверките. '
    + 'Пътят не се търси сам, но при Греда, Колона, стоманобетонна стена и Забранена зона се избира най-късият обход без нова Грешка; „препятствия“ в отговора казва как. '
    + 'Без такъв обход, и през отвора на врата или прозорец, Кабелът се отказва с възможностите. Провери новите Грешки и виж с render_view.',
  input: z.object({
    ...changeInput,
    add: z.array(addInput).max(100).default([]).describe('Нови Кабели'),
    change: z.array(changeCableInput).max(100).default([]).describe('Промени в съществуващи Кабели'),
    remove: z.array(cableRef).max(100).default([]).describe('Кабели за триене'),
  }),
  readOnly: false,
  run: ({ add, change, remove, ...input }, ctx) => changeProject(ctx, input, (P) => {
    const asked = add.length + change.length + remove.length;
    if (!asked) throw new ToolRefusal('Няма какво да се направи: дай add, change или remove.');
    const lengthBefore = lengthOf(P), refused: string[] = [];
    /** `fn` for each; what it refuses is put together, so that every invalid one is named at once */
    const each = <T, R>(what: string, items: readonly T[], name: (x: T) => string, fn: (x: T) => R): R[] => items.flatMap((x, i) => {
      try { return [fn(x)]; } catch (e) {
        if (!(e instanceof ToolRefusal)) throw e;
        refused.push(`${what} ${i + 1}. ${name(x)}: ${e.message}`);
        return [];
      }
    });

    // the Кабели are found before anything changes, each at most once
    const used = new Set<string>();
    const find = (ref: string): Cable => {
      const c = resolve(P.cables, ref, { one: 'Кабел', hint: 'get_project показва Кабелите.', describe: (x) => describeCable(P, x) });
      if (used.has(c.id)) throw new ToolRefusal('посочен е повече от веднъж. Събери промените му в една, а за триене го дай само в remove.');
      used.add(c.id);
      return c;
    };
    const going = each('Триене', remove, (ref) => ref, find);
    const changing = new Map<Change, Cable>();
    each('Промяна', change, (x) => x.cable, (x) => changing.set(x, find(x.cable)));

    const removed = going.map((c) => describeCable(P, c));
    for (const c of going) removeCable(P, c.id);
    const changed = each('Промяна', change, (x) => changing.get(x)?.name ?? x.cable, (x) => { const c = changing.get(x); return c ? [changeOne(P, c, x)] : []; }).flat();
    const made = each('Добавяне', add, (x) => `${x.name ?? 'Кабел'} (${x.from} → ${x.to})`, (x) => {
      const { project, cable, passed } = newCable(P, x);
      P = project;
      return { ...describeCable(P, cable), Трасе: routeText(P, cable), ...obstaclesOf(P, passed) };
    });
    if (refused.length) throw new ToolRefusal(`Нищо не е записано. ${refused.length === asked ? '' : `От ${asked} действия останалите ${asked - refused.length} са наред. `}Отказани:\n${refused.join('\n')}`);
    return {
      project: P,
      summary: {
        ...(made.length ? { 'добавени Кабели': made } : {}), ...(changed.length ? { 'променени Кабели': changed } : {}), ...(removed.length ? { 'изтрити Кабели': removed } : {}),
        'разлика в дължината, m': round(lengthOf(P) - lengthBefore, 2),
      },
    };
  }),
});

const lengthOf = (P: Project) => P.cables.reduce((sum, c) => sum + cableLength(P, c).value, 0);
const routeText = (P: Project, c: Cable) => c.points.map((p) => pointText(P, p));
const obstaclesOf = (P: Project, passed: readonly Passed[] = []) => (passed.length ? { препятствия: passedText(P, passed) } : {});
const circuitIdOf = (P: Project, ref: string) => findObject(objectsOf(P), ref, 'Верига').id;
const deviceEnd = (P: Project, ref: string): CablePoint => ({
  kind: 'device',
  deviceId: resolve(P.devices, ref, { one: 'устройство', hint: 'get_routing_context и get_project показват устройствата.', describe: (d) => ({ вид: TYPES[d.type].label }) }).id,
});

/** The Трасе between two ends through `places`, past what is in the way, by the same rules for a new Кабел and for a changed one. */
function layCable(P: Project, from: CablePoint, places: readonly Place[], to: CablePoint, draft: Draft): { points: CablePoint[]; passed: Passed[] } {
  if (from.kind === 'device' && to.kind === 'device' && from.deviceId === to.deviceId) throw new ToolRefusal('двата края са едно и също устройство.');
  const route = layRoute(P, [from, ...places.map((p) => placePoint(P, p)), to]);
  if (!route.ok) throw new ToolRefusal(problemText(P, route));
  const clear = clearRoute(P, route.points, draft);
  if (!clear.ok) throw new ToolRefusal(blockedText(P, clear));
  return clear;
}

function newCable(P: Project, x: Add) {
  const from = deviceEnd(P, x.from), to = deviceEnd(P, x.to);
  if (x.name && P.cables.some((c) => c.name === x.name)) throw new ToolRefusal(`вече има Кабел с име „${x.name}“.`);
  const circuitId = circuitIdOf(P, x.circuit);
  const segments = (points: CablePoint[]) => newSegments(points).map((s) => ({ ...s, place: x.place, conduit: x.conduit }));
  const add = (points: CablePoint[]) => addCable(P, { points, circuitId, cores: x.cores, section: x.section, name: x.name, segments: segments(points) });
  const { points, passed } = layCable(P, from, x.via, to, { segments, project: (p) => add(p).project });
  return { ...add(points), passed };
}

/** Changes the Кабел as asked and says how it is now and how much longer it got. */
function changeOne(P: Project, c: Cable, { cable: _, via, from, to, circuit, ...rest }: Change) {
  if (!via && (from !== undefined || to !== undefined)) throw new ToolRefusal('за друго устройство в края дай и via: местата, през които минава новото Трасе ([] е направо).');
  if (!via && circuit === undefined && Object.values(rest).every((v) => v === undefined)) throw new ToolRefusal('не е казано какво да се промени.');
  const before = cableLength(P, c).value;
  const change = { ...rest, circuitId: typeof circuit === 'string' ? circuitIdOf(P, circuit) : circuit };
  const laid = via && layCable(P, from === undefined ? c.points[0]! : deviceEnd(P, from), via, to === undefined ? c.points.at(-1)! : deviceEnd(P, to), {
    segments: (points) => segmentsAlong(P, c, points),
    // on a copy: `changeCable` writes in place
    project: (points) => { const Q = structuredClone(P); changeCable(Q, Q.cables.find((o) => o.id === c.id)!, { ...change, points }); return Q; },
  });
  changeCable(P, c, { ...change, points: laid?.points });
  return {
    ...describeCable(P, c), 'беше, m': round(before, 2), 'разлика, m': round(cableLength(P, c).value - before, 2),
    ...(laid ? { Трасе: routeText(P, c), ...obstaclesOf(P, laid.passed) } : {}),
  };
}
