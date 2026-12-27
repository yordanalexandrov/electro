import {
  BREAKER_FIELDS, BREAKER_KINDS_BG, BreakerKindSchema, OVERCURRENT_KINDS, SECTIONS,
  type Breaker, type Project,
} from '@electro/shared';
import {
  addBreaker, addCircuit, changeBreaker, changeCircuit, KIND_REFUSED, moveTargets, moveUnder, remove, setEnclosure, setFeed, setSupply, type BoardNode,
} from '@electro/shared/boards.ts';
import { breakerById, breakerLabel, circuitLabel, circuitOfBreaker } from '@electro/shared/circuits.ts';
import { TYPES } from '@electro/shared/constants.ts';
import { setUnresolved, UNRESOLVED_FIELDS } from '@electro/shared/unresolved.ts';
import { z } from 'zod';
import { boardsSummary } from '../boards.ts';
import { changeInput, changeProject } from '../change.ts';
import { nameOf } from '../describe.ts';
import { findObject, objectsOf } from '../objects.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const PANEL = TYPES.panel.label;
const ref = (what: string) => z.string().trim().min(1).describe(`${what}: id, единствено име или „$означение“ от по-ранна операция`);
const name = z.string().trim().min(1).max(100);
const as = z.string().refine((s) => /^[\p{L}\p{N}_-]{1,40}$/u.test(s), 'Означението е от букви, цифри, „-“ и „_“, без „$“.').optional()
  .describe('означение на новия обект само за това извикване: с as: "фурна" следващите операции го сочат с „$фурна“');
/** a value, or the field left as a Нерешена стойност */
const orUnresolved = <T extends z.ZodType>(value: T) => z.union([value, z.strictObject({
  options: z.array(value).max(10).describe('възможностите; празно, когато не се знаят'), note: z.string().max(500).default('').describe('защо е нерешена'),
})]);
const values = {
  In: orUnresolved(z.number().positive()).optional().describe('I_n, A; за всички без SPD'),
  curve: orUnresolved(z.enum(['B', 'C'])).optional().describe('характеристика; за автомат и RCBO'),
  idn: orUnresolved(z.number().positive()).optional().describe('I_Δn, mA; за ДТЗ и RCBO'),
  rcd_type: z.enum(['AC', 'A']).optional().describe('тип; за ДТЗ и RCBO'),
  delay: z.enum(['general', 'S']).optional().describe('закъснение: обикновена или S (селективна); за ДТЗ и RCBO'),
  poles: z.enum(['1P', '1P+N', '2P']).optional().describe('полюси'),
  width: z.int().min(1).max(36).optional().describe('ширина, DIN модули'),
};
type Values = { [K in keyof typeof values]?: z.output<(typeof values)[K]> };
const kind = BreakerKindSchema.describe(Object.entries(BREAKER_KINDS_BG).map(([k, v]) => `${k} (${v})`).join(', '));
const kc = z.number().min(0).max(1).nullable().optional().describe('Kс от 0 до 1; null е по Вида на Веригата');

const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add_breaker'), as, under: ref('Табло, главен прекъсвач или ДТЗ'), kind, name: name.optional().describe('без него е следващото Q… или F…'), ...values }),
  z.strictObject({ op: z.literal('change_breaker'), breaker: ref('Апарат'), kind: kind.optional(), name: name.optional(), ...values }),
  z.strictObject({ op: z.literal('add_circuit'), as, breaker: ref('Автомат или RCBO без Верига'), name: name.optional().describe('без него е по Вида и Стаите'), kc }),
  z.strictObject({ op: z.literal('change_circuit'), circuit: ref('Верига'), name: z.string().trim().max(100).optional().describe('празно е по Вида и Стаите'), kc }),
  z.strictObject({ op: z.literal('move'), object: ref('Апарат (с всичко под него) или Верига'), under: ref('За Апарат: своето Табло, главен прекъсвач или ДТЗ в него. За Верига: автомат или RCBO в своето Табло') }),
  z.strictObject({ op: z.literal('remove'), object: ref('Апарат (с всичко под него) или Верига') }),
  z.strictObject({
    op: z.literal('set_panel'), panel: ref('Табло'),
    enclosure: z.union([z.literal('auto'), z.strictObject({ count: z.int().min(1).max(10).default(1).describe('Корпуси един до друг'), rows: z.int().min(1).max(20).describe('DIN редове'), modules: z.int().min(1).max(72).describe('DIN модули на ред') })])
      .optional().describe('Корпус; auto е най-малкият, който стига'),
    feed: ref('Верига на друго Табло, която го захранва').nullable().optional().describe('Верига на друго Табло, която го захранва (id, единствено име или „$означение“), и то става подтабло; null го прави Входно Табло'),
    supply_length: z.number().min(0).nullable().optional().describe('дължина на захранващия кабел на Входно Табло, m; null я маха'),
    supply_section: z.number().refine((s) => (SECTIONS as readonly number[]).includes(s), `Сечението е едно от ${SECTIONS.join('; ')} mm².`).nullable().optional().describe('сечение на захранващия кабел на Входно Табло, mm²; null го маха'),
  }),
]);
type Operation = z.output<typeof operation>;

export const editCircuits = defineTool({
  name: 'edit_circuits',
  title: 'Вериги и Табла',
  description: 'Добавя, променя, мести и трие Апарати и Вериги в Работен Вариант и задава Корпуса и захранването на Табло. Самото Табло се поставя с друг инструмент. '
    + 'Операциите се изпълняват по реда си и се записват всички или нито една. '
    + 'Нов обект получава означение с as и по-късна операция в същото извикване го сочи с „$“ отпред. Така Верига се прави заедно с Апарата си: '
    + '[{"op":"add_breaker","as":"фурна","under":"F1","kind":"mcb","In":16},{"op":"add_circuit","breaker":"$фурна","name":"Фурна"}]. '
    + 'Означението важи само за това извикване; след него ползвай id или името. '
    + 'Апарати стоят в Таблото или под главен прекъсвач или ДТЗ, а Верига виси на автомат или RCBO. '
    + 'In, curve и idn се оставят Нерешена стойност с {"options":[16,20],"note":"според фурната"}, а подадена стойност решава Нерешената. '
    + 'Изтрита Верига оставя Кабелите си без Верига. Връща промененото, I_B ≤ I_n ≤ I_Z за засегнатите Вериги и какво е ново и отпаднало от Проверките.',
  input: z.object({ ...changeInput, operations: z.array(operation).min(1).max(100).describe('Операциите, по ред') }),
  readOnly: false,
  run: ({ operations, ...input }, ctx) => changeProject(ctx, input, (P) => {
    const before = structuredClone(P), labels = new Map<string, string>();
    operations.forEach((x, i) => {
      try {
        apply(P, x, labels);
      } catch (e) {
        if (!(e instanceof ToolRefusal)) throw e;
        // the ones after it may count on it, so it is the only one named
        throw new ToolRefusal(`Нищо не е записано. Операция ${i + 1} (${x.op}) не може: ${e.message}`);
      }
    });
    return {
      project: P,
      summary: { ...(labels.size ? { означения: Object.fromEntries([...labels].map(([l, id]) => ['$' + l, id])) } : {}), ...boardsSummary(before, P) },
    };
  }),
});

/** Does one operation on `P`, in place; `labels` are the ids of what the ones before it have named with `as`. */
function apply(P: Project, x: Operation, labels: Map<string, string>): void {
  /** the object that `to` names, of one of `kinds` */
  const find = (to: string, ...kinds: string[]) => {
    const label = to.startsWith('$') ? labels.get(to.slice(1)) : undefined;
    const all = objectsOf(P);
    if (to.startsWith('$') && !label && !all.some((o) => o.id === to || o.name === to)) throw new ToolRefusal(`няма по-ранна операция с означение (as) „${to.slice(1)}“.`);
    if (kinds.length === 1) return findObject(all, label ?? to, kinds[0]);
    return findObject(all.filter((o) => kinds.includes(o.kind)), label ?? to);
  };
  const node = (to: string, ...kinds: string[]): BoardNode => {
    const o = find(to, ...kinds);
    return { kind: o.kind === PANEL ? 'panel' : o.kind === 'Верига' ? 'circuit' : 'breaker', id: o.id };
  };
  const mark = (label: string | undefined, id: string) => {
    if (label === undefined) return;
    if (labels.has(label)) throw new ToolRefusal(`означението „${label}“ вече е дадено в това извикване.`);
    labels.set(label, id);
  };
  switch (x.op) {
    case 'add_breaker': {
      const under = node(x.under, PANEL, 'Апарат');
      if (BREAKER_FIELDS[x.kind].includes('In') && x.In === undefined) throw new ToolRefusal(`подай In на новия ${BREAKER_KINDS_BG[x.kind]}, или остави I_n нерешен с options.`);
      const b = addBreaker(P, under, x.kind, x.name);
      if (!b) throw new ToolRefusal(`„${breakerLabel(breakerById(P, under.id)!)}“ не държи Апарати: те стоят направо в Таблото или под главен прекъсвач или ДТЗ.`);
      // a new Апарат has no value of its own yet: it takes the first possibility
      for (const f of ['In', 'curve', 'idn'] as const) { const v = x[f]; if (typeof v === 'object' && v.options.length) changeBreaker(P, b.id, { [f]: v.options[0] }); }
      setValues(P, b, x);
      uniqueName(P, b);
      return mark(x.as, b.id);
    }
    case 'change_breaker': {
      const b = breakerById(P, node(x.breaker, 'Апарат').id)!;
      if (!changeBreaker(P, b.id, { kind: x.kind, name: x.name })) throw new ToolRefusal(KIND_REFUSED);
      setValues(P, b, x);
      return x.name === undefined ? undefined : uniqueName(P, b);
    }
    case 'add_circuit': {
      const b = breakerById(P, node(x.breaker, 'Апарат').id)!, c = addCircuit(P, b.id), has = circuitOfBreaker(P, b.id);
      if (!c) {
        throw new ToolRefusal(OVERCURRENT_KINDS.includes(b.kind) && has ? `на „${breakerLabel(b)}“ вече има Верига „${circuitLabel(P, has)}“, а Апарат държи една. Добави нов автомат или RCBO.`
          : `Верига виси само на автомат или RCBO, а „${b.name}“ е ${BREAKER_KINDS_BG[b.kind]}.`);
      }
      changeCircuit(P, c.id, { name: x.name, kc: x.kc });
      return mark(x.as, c.id);
    }
    case 'change_circuit':
      return changeCircuit(P, node(x.circuit, 'Верига').id, { name: x.name, kc: x.kc });
    case 'move': {
      const o = node(x.object, 'Апарат', 'Верига'), under = node(x.under, PANEL, 'Апарат');
      const panelId = (o.kind === 'circuit' ? breakerById(P, P.circuits.find((c) => c.id === o.id)!.breakerId) : breakerById(P, o.id))!.panelId;
      // „направо в Таблото“ is only in its own one
      const own = under.kind !== 'panel' || under.id === panelId;
      if (own && moveUnder(P, o, under.kind === 'panel' ? null : under.id)) return;
      const can = moveTargets(P, o).map((t) => (t.breaker ? `„${breakerLabel(t.breaker)}“ (${t.breaker.id})` : `Табло „${nameOf(P.devices, panelId)}“`));
      throw new ToolRefusal(`${o.kind === 'circuit' ? 'Верига се мести само на автомат или RCBO в своето Табло' : 'Апарат се мести само в своето Табло: направо в него или под главен прекъсвач или ДТЗ, извън собствения си клон'}. Може под: ${can.join(', ')}.`);
    }
    case 'remove':
      return remove(P, node(x.object, 'Апарат', 'Верига'));
    case 'set_panel': {
      const { id } = node(x.panel, PANEL);
      if (x.enclosure !== undefined) setEnclosure(P, id, x.enclosure === 'auto' ? null : x.enclosure);
      if (x.feed !== undefined && !setFeed(P, id, x.feed === null ? null : node(x.feed, 'Верига').id)) {
        throw new ToolRefusal(`Верига „${x.feed}“ тръгва от Табло „${nameOf(P.devices, id)}“ или от Табло, което то захранва, и захранването би станало цикъл. Избери Верига на Табло преди него.`);
      }
      if ((x.supply_length !== undefined || x.supply_section !== undefined) && !setSupply(P, id, { length: x.supply_length, section: x.supply_section })) {
        throw new ToolRefusal(`Табло „${nameOf(P.devices, id)}“ е подтабло: захранва се от Верига и няма собствен захранващ кабел.`);
      }
    }
  }
}

/** Sets the values given for the Апарат; refuses one that its kind does not have. */
function setValues(P: Project, b: Breaker, x: Values): void {
  const lacks = (field: 'In' | 'curve' | 'idn', what: string) => {
    if (!BREAKER_FIELDS[b.kind].includes(field)) throw new ToolRefusal(`${BREAKER_KINDS_BG[b.kind]} няма ${what}.`);
  };
  for (const field of ['In', 'curve', 'idn'] as const) {
    const v = x[field];
    if (v === undefined) continue;
    lacks(field, UNRESOLVED_FIELDS[field].label);
    if (typeof v === 'object') setUnresolved(P, { owner: 'breaker', id: b.id, field }, v); else changeBreaker(P, b.id, { [field]: v });
  }
  if (x.rcd_type !== undefined) lacks('idn', 'тип на ДТЗ');
  if (x.delay !== undefined) lacks('idn', 'закъснение на ДТЗ');
  changeBreaker(P, b.id, { rcdType: x.rcd_type, rcdDelay: x.delay, poles: x.poles, width: x.width });
}

/** Two Апарати of one name in a Табло cannot be told apart in the answers, and neither can their Вериги. */
function uniqueName(P: Project, b: Breaker): void {
  if (P.breakers.some((o) => o !== b && o.panelId === b.panelId && o.name === b.name)) throw new ToolRefusal(`в Таблото вече има Апарат „${b.name}“. Подай друго name.`);
}
