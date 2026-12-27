import { LAYING_PLACES, LayingPlaceSchema, SECTIONS, type CablePoint, type Project } from '@electro/shared';
import { addCable } from '@electro/shared/cables.ts';
import { TYPES } from '@electro/shared/constants.ts';
import { layRoute } from '@electro/shared/route.ts';
import { newSegments } from '@electro/shared/segments.ts';
import { z } from 'zod';
import { changeInput, changeProject } from '../change.ts';
import { describeCable } from '../describe.ts';
import { findObject, objectsOf } from '../objects.ts';
import { placeInput, placePoint, pointText, problemText } from '../places.ts';
import { resolve } from '../resolve.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const addInput = z.strictObject({
  from: z.string().describe('Устройство, от което тръгва (Табло, Разклонителна кутия, Рамка, Лампа, Извод за кабел): id или единствено име'),
  to: z.string().describe('Устройство, до което стига: id или единствено име'),
  via: z.array(placeInput).max(100).default([]).describe('Местата между тях, по реда на Кабела. Ъглите се добавят сами'),
  circuit: z.string().describe('Верига: id или единствено име'),
  section: z.number().refine((s) => (SECTIONS as readonly number[]).includes(s), `Сечението е едно от ${SECTIONS.join('; ')} mm².`).describe('сечение, mm²'),
  cores: z.int().min(2).max(5).default(3).describe('брой Жила'),
  name: z.string().trim().min(1).max(100).optional().describe('име; без него е следващото „Каб…“'),
  place: LayingPlaceSchema.default('plaster').describe(`Къде е положен по цялата дължина: ${Object.entries(LAYING_PLACES).map(([k, v]) => `${k} (${v})`).join(', ')}`),
  conduit: z.boolean().default(true).describe('в гофре'),
});
type Add = z.output<typeof addInput>;

export const editCables = defineTool({
  name: 'edit_cables',
  title: 'Чертане на Кабели',
  description: 'Добавя един или повече Кабели в Работен Вариант. За всеки се дават двете устройства и местата, през които минава; виж ги с get_routing_context. '
    + 'Сървърът добавя ъглите: на същата стена, между стени, които се допират, и до тавана или пода. Участък, който не лежи на стена, таван или под, се отказва. '
    + 'Записват се всички или нито един. Връща Трасетата, дължините и какво е ново и отпаднало от Проверките. Пътят не се търси сам и препятствията не се заобикалят: провери новите Грешки и виж с render_view.',
  input: z.object({
    ...changeInput,
    add: z.array(addInput).min(1).max(100).describe('Новите Кабели'),
  }),
  readOnly: false,
  run: ({ add, ...input }, ctx) => changeProject(ctx, input, (P) => {
    const made: object[] = [], refused: string[] = [];
    add.forEach((x, i) => {
      try {
        const { project, cable } = newCable(P, x);
        P = project;
        made.push({ ...describeCable(P, cable), Трасе: cable.points.map((p) => pointText(P, p)) });
      } catch (e) {
        if (!(e instanceof ToolRefusal)) throw e;
        refused.push(`${i + 1}. ${x.name ?? 'Кабел'} (${x.from} → ${x.to}): ${e.message}`);
      }
    });
    if (refused.length) throw new ToolRefusal(`Нищо не е записано. ${refused.length === add.length ? '' : `От ${add.length} Кабела останалите ${add.length - refused.length} са наред. `}Отказани:\n${refused.join('\n')}`);
    return { project: P, summary: { 'добавени Кабели': made } };
  }),
});

function newCable(P: Project, x: Add) {
  const device = (ref: string): CablePoint => ({
    kind: 'device',
    deviceId: resolve(P.devices, ref, { one: 'устройство', hint: 'get_routing_context и get_project показват устройствата.', describe: (d) => ({ вид: TYPES[d.type].label }) }).id,
  });
  const from = device(x.from), to = device(x.to);
  if (from.kind === 'device' && to.kind === 'device' && from.deviceId === to.deviceId) throw new ToolRefusal('двата края са едно и също устройство.');
  if (x.name && P.cables.some((c) => c.name === x.name)) throw new ToolRefusal(`вече има Кабел с име „${x.name}“.`);
  const circuitId = findObject(objectsOf(P), x.circuit, 'Верига').id;
  const route = layRoute(P, [from, ...x.via.map((p) => placePoint(P, p)), to]);
  if (!route.ok) throw new ToolRefusal(problemText(P, route));
  const segments = newSegments(route.points).map((s) => ({ ...s, place: x.place, conduit: x.conduit }));
  return addCable(P, { points: route.points, circuitId, cores: x.cores, section: x.section, name: x.name, segments });
}
