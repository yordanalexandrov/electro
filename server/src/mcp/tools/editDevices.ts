import { ApplianceTemplateSchema, FRAME_SLOTS_MAX, PointLampKindSchema, SocketKindSchema, type Appliance, type ApplianceTemplate, type Device, type Frame, type Lamp, type LampKind, type Module, type NicheStrip, type Project, type Strip } from '@electro/shared';
import {
  APPLIANCE_TEMPLATES, applianceById, applianceEndpoint, applianceTemplate, connectAppliance, connectionOf, deviceEndpoints, endpointAppliance, endpointLabel,
  removeAppliance, templatesOf, type Endpoint,
} from '@electro/shared/appliances.ts';
import { circuitName, powerText } from '@electro/shared/circuits.ts';
import { IP_CHOICES, LAMP_KINDS, TYPES } from '@electro/shared/constants.ts';
import { cableObstacles } from '@electro/shared/detour.ts';
import { addAppliance, canPlace, changeAppliance, changeDevice, defaultHeight, moveDevice, placeDevice, placeNiche, placeStrip, removeDevices, setLampKind, type NewDevice } from '@electro/shared/devices.ts';
import { addModule, FRAME_TEMPLATES, freeSlots, MODULE_KINDS, removeModule, setKeys, setSlots, usedSlots, type FrameTemplateId } from '@electro/shared/frames.ts';
import { ceilH, deviceCables, isNiche, isStrip, placeFace } from '@electro/shared/geometry.ts';
import { groupLabel, pruneGroups } from '@electro/shared/lighting.ts';
import { edgeLength, NICHE_GAP_MAX, NICHE_GAP_MIN, nicheCeiling, nicheOn, nicheProblem } from '@electro/shared/niche.ts';
import { outlineOf, type Outline } from '@electro/shared/outline.ts';
import { runProblem } from '@electro/shared/route.ts';
import { tidyLine } from '@electro/shared/strips.ts';
import { fmt as metres } from '@electro/shared/util.ts';
import { z } from 'zod';
import { changeInput, changeProject } from '../change.ts';
import { deviceDetails } from '../describe.ts';
import { throughText } from '../detours.ts';
import { findObject, objectsOf } from '../objects.ts';
import { devicePlaceInput, devicePlacement, lineInput, problemText, stripLineOf, type DevicePlace } from '../places.ts';
import { Refusals } from '../refusals.ts';
import { resolve } from '../resolve.ts';
import { defineTool, ToolRefusal } from '../tool.ts';

const name = z.string().trim().min(1).max(100);
const deviceRef = z.string().describe('устройство: id или единствено име');
const applianceRef = z.string().describe('Уред: id или единствено име');
const moduleNumber = z.int().min(1).max(FRAME_SLOTS_MAX);
const ip = z.enum(IP_CHOICES).optional().describe('IP на самото устройство; гнездо IP44 в Рамка се задава отделно, със socket: schuko-ip44');
const watts = z.number().min(0);
const lampKind = PointLampKindSchema.optional();
const stripInput = {
  watts_per_metre: watts.optional().describe('мощност на метър на ЛЕД лента, W/m; мощността ѝ е дължината × тази. При нова без нея е „Мощност на ЛЕД лента“ от Настройките'),
  fed: z.enum(['start', 'end']).optional().describe('захранен край на ЛЕД лента, до който стига Кабелът: start (първата точка на line, а в Ниша краят при from; по подразбиране) или end (другият)'),
  driver_place: z.string().trim().max(500).optional().describe('място на Драйвера на ЛЕД лента с думи: къде е и как се стига до него, например „в шкафа под тавана“. Размерът му се избира от приложението'),
};
const ceilingRef = z.string().describe('Окачен таван: id или единствено име');
const nicheInput = {
  edge: z.int().min(1).max(1000).describe('номер на края на Окачения таван: край 1 е от първия му ъгъл до втория. Стават само изброените в „краища за Ниша“ от get_routing_context'),
  from: z.number().min(0).optional().describe('начало на лентата, метри по края от първия му ъгъл; без него е от самия ъгъл'),
  to: z.number().min(0).optional().describe('край на лентата, метри по края от първия му ъгъл; без него е до другия ъгъл'),
  gap: z.number().min(NICHE_GAP_MIN).max(NICHE_GAP_MAX).optional().describe('ширина на процепа до стената, m; без нея е 0.10'),
};

const powerInput = {
  power: watts.optional().describe('мощност, W, когато е известна. Без нея се приема тази от шаблона'),
  unresolved: z.strictObject({
    options: z.array(watts).max(20).default([]).describe('възможните мощности, W; празно, ако не се знаят'),
    note: z.string().trim().min(1).max(500).describe('защо не е решена и от какво зависи'),
  }).optional().describe('вместо power: мощността остава Нерешена стойност'),
};
const template = ApplianceTemplateSchema.describe(`шаблон: ${APPLIANCE_TEMPLATES.map((t) => `${t.id} (${t.label}, ${t.power ? `${t.power} W` : 'мощността се въвежда'}, ${t.connection === 'direct' ? 'на Извод за кабел' : 'на гнездо'})`).join('; ')}`);
const newAppliance = z.strictObject({ template, name: name.optional().describe('име; без него е това на шаблона'), ...powerInput });
type ApplianceValues = Pick<z.output<typeof newAppliance>, 'name' | 'power' | 'unresolved'>;

const socketModule = { socket: SocketKindSchema.optional().describe('вид на гнездо: schuko, schuko-ip44, usb') };
const switchModule = { keys: z.union([z.literal(1), z.literal(2)]).optional().describe('Клавиши на ключ') };
const newModuleAt = { at: moduleNumber.optional().describe('кой поред Модул да е, от 1; следващите се отместват. Без него е последен') };
const frameInput = {
  slots: z.int().min(1).max(FRAME_SLOTS_MAX).optional().describe('места в Рамката; без него тя расте колкото е нужно за новите Модули'),
  orient: z.enum(['h', 'v']).optional().describe('хоризонтална или вертикална'),
  add_modules: z.array(z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('socket'), ...socketModule, ...newModuleAt }), z.strictObject({ kind: z.literal('switch'), ...switchModule, ...newModuleAt }), z.strictObject({ kind: z.literal('lan'), ...newModuleAt }),
  ])).max(FRAME_SLOTS_MAX).optional().describe('още Модули: гнездо, ключ или LAN розетка'),
};

const add = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('panel'), name: name.optional(), place: devicePlaceInput }),
  z.strictObject({ type: z.literal('box'), name: name.optional(), place: devicePlaceInput, access: z.boolean().optional().describe('с ревизионен отвор') }),
  z.strictObject({
    type: z.literal('frame'), name: name.optional(), place: devicePlaceInput, ip, ...frameInput,
    template: z.enum(FRAME_TEMPLATES.map((t) => t.id) as [FrameTemplateId, ...FrameTemplateId[]]).describe(FRAME_TEMPLATES.map((t) => `${t.id} (${t.label})`).join('; ')),
    appliance: newAppliance.optional().describe('нов Уред на първото гнездо. Шаблоните за пералня и съдомиялна идват с Уреда си и без това'),
  }),
  z.strictObject({ 
    type: z.literal('light'), name: name.optional(), place: devicePlaceInput, ip,
    lamp_kind: lampKind.describe('вид: pendant (Пендел, виси под тавана) или downlight (Луна, вградена в Окачен таван, свети надолу). Без него е Пендел'),
    power: watts.optional().describe('W; без нея е тази за вида от Настройките: „Мощност на лампа“ за Пендел, „Мощност на луна“ за Луна'),
  }),
  z.strictObject({ type: z.literal('strip'), name: name.optional(), line: lineInput.describe('линията на ЛЕД лентата по тавана: [[x, y], …], поне 2 точки, в метри по Плана'), ip, ...stripInput }),
  z.strictObject({ type: z.literal('niche'), name: name.optional(), ceiling: ceilingRef, ...nicheInput, ip, ...stripInput }),
  z.strictObject({ type: z.literal('outlet'), name: name.optional(), place: devicePlaceInput, ip, appliance: newAppliance.optional().describe('новият Уред на Извода; височината и IP са по шаблона му') }),
]);
type Add = z.output<typeof add>;

const change = z.strictObject({
  device: deviceRef,
  name: name.optional(),
  place: devicePlaceInput.optional().describe('ново място'),
  height: z.number().min(0).optional().describe('само нова височина на същото място по стената, метри от готовия под'),
  ip: ip.describe('за Рамка, Лампа и Извод за кабел; гнездо IP44 се задава отделно, в set_modules'),
  power: watts.optional().describe('на Пендел или Луна, W. Мощността на Уред е в change_appliances'),
  lamp_kind: lampKind.describe('нов вид на Лампа: pendant (Пендел) или downlight (Луна). Кабелите и групата остават; мощност, която е била подразбиращата се, става тази на новия вид'),
  line: lineInput.optional().describe('нова линия на ЛЕД лента в Профил, всичките ѝ точки: така се мести и удължава'),
  niche: z.strictObject({ ceiling: ceilingRef.optional(), ...nicheInput, edge: nicheInput.edge.optional() }).optional().describe('ново място на ЛЕД лента в Ниша; което не е дадено, остава, а при нов край без from и to лентата е по целия'),
  ...stripInput,
  access: z.boolean().optional().describe('кутия с ревизионен отвор'),
  ...frameInput,
  set_modules: z.array(z.strictObject({ module: moduleNumber, ...socketModule, ...switchModule })).max(FRAME_SLOTS_MAX).optional().describe('промяна на Модули по номер'),
  remove_modules: z.array(moduleNumber).max(FRAME_SLOTS_MAX).optional().describe('номера на Модули за махане, както са преди промяната'),
  order_modules: z.array(moduleNumber).max(FRAME_SLOTS_MAX).optional().describe('нов ред: номерата на всички оставащи Модули, както са преди промяната; новите от add_modules влизат след подреждането'),
});
type ChangeDevice = z.output<typeof change>;

const endpoint = {
  device: z.string().describe('Извод за кабел или Рамка: id или единствено име, може и от add'),
  module: moduleNumber.optional().describe('на Рамка: номер на Модула с гнездото. Не е нужен, ако гнездото е едно'),
};
const applianceChange = z.strictObject({
  appliance: applianceRef,
  name: name.optional(),
  ...powerInput,
  to: z.union([z.strictObject(endpoint), z.null()]).optional().describe('Крайна точка, с която да се свърже; null го откача'),
});

const input = z.object({
  ...changeInput,
  remove_appliances: z.array(applianceRef).max(100).default([]).describe('Уреди за изтриване'),
  remove: z.array(deviceRef).max(100).default([]).describe('Устройства за изтриване. Поставено от потребителя се трие само по негова заръка'),
  add: z.array(add).max(200).default([]).describe('Нови устройства'),
  change: z.array(change).max(200).default([]).describe('Промени по устройства. Поставено от потребителя се мести и променя само по негова заръка'),
  add_appliances: z.array(z.strictObject({ ...newAppliance.shape, to: z.strictObject(endpoint) })).max(100).default([]).describe('Нови Уреди на Крайни точки, които вече ги има'),
  change_appliances: z.array(applianceChange).max(100).default([]).describe('Промени по Уреди'),
});

export const editDevices = defineTool({
  name: 'edit_devices',
  title: 'Устройства и Уреди',
  description: 'Добавя, променя и маха Табла, Разклонителни кутии, Рамки с Модули, Лампи и Изводи за кабел и Уредите, свързани с тях. '
    + 'Без посочени височина, IP и мощност важат подразбиранията на приложението. Табло и Рамка са на стена, Лампа е на тавана, кутия и Извод са на стена или на тавана; за готово осветително тяло на стена или над огледало сложи Извод с Уред led. '
    + 'ЛЕД лента е type strip: Лампа, която е линия в Профил на тавана, вграден под Окачен таван и открит без него. Води я по един таван, успоредно на стените или под 45°: през стена, Греда или стъпало между тавани е Предупреждение Л23. '
    + 'ЛЕД лента в Ниша е type niche: скрита е в процепа между край на Окачен таван и стената до него и облива стената. Дава се с таван и край, а не с точки, и следва тавана; ъгъл с две страни са две ленти. Край без стена до 5 cm от него се отказва. '
    + 'Драйверът е част от лентата и няма място в чертежа: опиши го в driver_place. При вграден Профил без него е Предупреждение Л24; ако потребителят не е казал къде е, предложи достъпно място и му го кажи накрая. '
    + 'Луна слагай само под Окачен таван (иначе е Предупреждение Л22), обикновено няколко в Стая; Пендел – където няма Окачен таван или лампата трябва да виси, например над маса. '
    + 'LAN розетка е слаботоков Модул: не е контакт и не носи Уред, а до Рамка само с LAN не се прекарва Кабел 230 V. '
    + 'Изпълнява се в реда remove_appliances, remove, add, change, add_appliances, change_appliances и се записва всичко или нищо. '
    + 'При местене Кабелите остават закачени, но другите точки на Трасетата им не се местят. Кабел, чието Трасе вече не е наред, е отбелязан в „Кабели на преместените“: прекарай го веднага с edit_cables. '
    + 'Триене маха и Кабелите без втори край, а на Табло и неговите Апарати и Вериги: виж „последици“. Апаратите, Корпусът и захранването на Табло не се правят тук.',
  input,
  readOnly: false,
  run: ({ project, rev, dry_run, ...x }, ctx) => changeProject(ctx, { project, rev, dry_run }, (P) => {
    const total = Object.values(x).reduce((n, list) => n + list.length, 0);
    if (!total) throw new ToolRefusal('Няма какво да се промени: дай поне едно от add, change, remove, add_appliances, change_appliances, remove_appliances.');
    const before = structuredClone(P), refusals = new Refusals();
    const made: string[] = [], changed = new Set<string>(), assumed = new Map<string, string>(), newOnes = new Set<string>();
    /** the values given to a new Уред; its power is an assumed one when nothing is said of it */
    const settle = (a: Appliance, v: ApplianceValues) => {
      newOnes.add(a.id);
      setAppliance(P, a, v);
      if (v.power === undefined && !a.unresolved?.power) assumed.set(a.id, `шаблон „${applianceTemplate(a.template).label}“`);
    };

    refusals.each('remove_appliances', x.remove_appliances, String, (ref) => removeAppliance(P, findAppliance(P, ref).id));
    refusals.each('remove', x.remove, String, (ref) => removeDevices(P, new Set([findDevice(P, ref).id])));
    refusals.each('add', x.add, (d) => `${d.type === 'strip' || d.type === 'niche' ? 'ЛЕД лента' : TYPES[d.type].label}${d.name ? ` ${d.name}` : ''}`, (item) => {
      const d = addDevice(P, item), wanted = 'appliance' in item ? item.appliance : undefined;
      made.push(d.id);
      if (d.type === 'light' && (item.type === 'light' ? item.power : item.type === 'strip' || item.type === 'niche' ? item.watts_per_metre : 0) === undefined) assumed.set(d.id, powerSetting(d.kind));
      const ep = deviceEndpoints(d)[0], own = ep && endpointAppliance(P, ep);
      if (own && wanted && wanted.template !== own.template) throw new ToolRefusal(`Рамката е за Уред „${applianceTemplate(own.template).label}“, а appliance е с друг шаблон.`);
      if (own) settle(own, wanted ?? {});
      else if (wanted) settle(connectNew(P, ep, wanted.template), wanted);
    });
    refusals.each('change', x.change, (c) => c.device, (c) => {
      const d = findDevice(P, c.device);
      const power = d.type === 'light' ? ownPower(d) : null;
      editDevice(P, d, c);
      changed.add(d.id);
      if (c.power !== undefined || c.watts_per_metre !== undefined) assumed.delete(d.id);
      else if (d.type === 'light' && ownPower(d) !== power) assumed.set(d.id, powerSetting(d.kind));
    });
    refusals.each('add_appliances', x.add_appliances, (a) => a.name ?? applianceTemplate(a.template).label, (a) => settle(connectNew(P, findEndpoint(P, a.to), a.template), a));
    refusals.each('change_appliances', x.change_appliances, (a) => a.appliance, (c) => {
      const a = findAppliance(P, c.appliance);
      if (c.to) { const ep = findEndpoint(P, c.to); checkFits(P, ep, a.template); connectAppliance(P, ep, a.id); }
      else if (c.to === null) { const ep = applianceEndpoint(P, a.id); if (ep) connectAppliance(P, ep, null); }
      setAppliance(P, a, c);
      if (c.power !== undefined || c.unresolved) assumed.delete(a.id);
      newOnes.add(a.id);
    });
    if (refusals.lines.length) throw new ToolRefusal(`Нищо не е записано. Отказани са ${refusals.lines.length} от ${total}:\n${refusals.lines.join('\n')}`);

    const outline = outlineOf(P);
    const devices = (ids: Iterable<string>) => [...ids].flatMap((id) => { const d = P.devices.find((o) => o.id === id); return d ? [deviceDetails(P, d)] : []; });
    const gone = (list: 'devices' | 'appliances') => before[list].filter((o) => !P[list].some((n) => n.id === o.id)).map((o) => o.name);
    return {
      project: P,
      summary: some({
        'добавени устройства': devices(made),
        'променени устройства': devices([...changed].filter((id) => !made.includes(id))),
        'изтрити устройства': gone('devices'),
        Уреди: P.appliances.filter((a) => newOnes.has(a.id)).map((a) => {
          const ep = applianceEndpoint(P, a.id);
          return { id: a.id, име: a.name, шаблон: applianceTemplate(a.template).label, мощност: powerText(a), 'свързан с': ep ? endpointLabel(P, ep) : null };
        }),
        'изтрити Уреди': gone('appliances'),
        'приети мощности': [...assumed].flatMap(([id, from]): object[] => {
          const a = applianceById(P, id), d = P.devices.find((o) => o.id === id);
          return a ? [{ id, Уред: a.name, 'мощност, W': a.power, от: from }] : d?.type === 'light' ? [{ id, Лампа: d.name, [isStrip(d) ? 'мощност, W/m' : 'мощност, W']: ownPower(d), от: from }] : [];
        }),
        'Кабели на преместените': P.devices.filter((d) => { const was = before.devices.find((o) => o.id === d.id); return was && placeOf(before, was) !== placeOf(P, d); }).flatMap((d) => followers(P, d, outline)),
        последици: aftermath(before, P),
      }),
    };
  }),
});

/** Only the keys with something under them. */
const some = (o: Record<string, object>) => Object.fromEntries(Object.entries(o).filter(([, v]) => (Array.isArray(v) ? v.length : Object.keys(v).length)));

/** The power entered for a Лампа: W, and W/m of a ЛЕД лента. */
const ownPower = (d: Lamp): number => (isStrip(d) ? d.wattsPerMetre : d.power);
/** Where the power of a Лампа comes from when nothing is said of it. */
const powerSetting = (kind: LampKind): string => `настройката „${LAMP_KINDS[kind].setting}“`;

const findDevice = (P: Project, ref: string): Device =>
  resolve(P.devices, ref, { one: 'устройство', hint: 'get_routing_context и get_project показват устройствата.', describe: (d) => ({ вид: TYPES[d.type].label }) });
const findAppliance = (P: Project, ref: string): Appliance => applianceById(P, findObject(objectsOf(P), ref, 'Уред').id)!;

function findEndpoint(P: Project, { device, module }: { device: string; module?: number }): Endpoint {
  const d = findDevice(P, device), all = deviceEndpoints(d);
  if (!all.length) throw new ToolRefusal(`${TYPES[d.type].label} ${d.name} няма Крайна точка за Уред. Уред се свързва с Извод за кабел или с гнездо в Рамка.`);
  if (d.type === 'outlet' && module !== undefined) throw new ToolRefusal(`Извод за кабел ${d.name} няма Модули: махни module.`);
  const found = module === undefined ? (all.length === 1 ? all[0] : undefined) : all.find((ep) => ep.module === module - 1);
  if (!found) throw new ToolRefusal(`${module === undefined ? 'Посочи module' : `Модул ${module} на Рамка ${d.name} не е гнездо`}. Гнездата ѝ са Модули ${all.map((ep) => ep.module! + 1).join(', ')}.`);
  return found;
}

/** A Уред goes only where the app offers it: a directly fed one on a Извод, one on its own контакт on a гнездо. */
function checkFits(P: Project, ep: Endpoint, tpl: ApplianceTemplate): void {
  const own = templatesOf(connectionOf(ep));
  if (!own.some((t) => t.id === tpl)) throw new ToolRefusal(`Уред „${applianceTemplate(tpl).label}“ не се свързва с ${endpointLabel(P, ep)}. Там отиват: ${own.map((t) => t.label).join(', ')}.`);
}

function connectNew(P: Project, ep: Endpoint | undefined, tpl: ApplianceTemplate): Appliance {
  if (!ep) throw new ToolRefusal('Рамката няма гнездо за Уреда.');
  checkFits(P, ep, tpl);
  return addAppliance(P, ep, tpl);
}

function setAppliance(P: Project, a: Appliance, v: ApplianceValues): void {
  if (v.power !== undefined && v.unresolved) throw new ToolRefusal('Дай или power, или unresolved.');
  changeAppliance(P, a, { name: v.name, power: v.power, unresolved: v.unresolved });
}

function checkName(P: Project, wanted: string | undefined, own?: Device): void {
  if (wanted && P.devices.some((d) => d !== own && d.name === wanted)) throw new ToolRefusal(`вече има устройство с име „${wanted}“.`);
}
function checkPlace(type: Device['type'], place: DevicePlace): void {
  const on = 'ceiling' in place ? 'ceiling' : 'wall';
  if (!canPlace(type, on)) throw new ToolRefusal(`${TYPES[type].label} не се поставя ${on === 'wall' ? 'на стена, а на тавана: { ceiling: [x, y] }' : 'на тавана, а на стена: { wall, along, room }'}.`);
}

function addStrip(P: Project, x: Extract<Add, { type: 'strip' }>): Strip {
  checkName(P, x.name);
  const s = placeStrip(P, stripLineOf(P, x.line))!;
  changeDevice(s, { name: x.name, ip: x.ip, wattsPerMetre: x.watts_per_metre, fed: x.fed, driverPlace: x.driver_place });
  return s;
}

type NichePlace = { ceiling?: string; edge?: number; from?: number; to?: number; gap?: number };
/** The part of a край of an Окачен таван a Ниша is to be along; refuses one there is not or that has no wall. `s` is the лента that moves: what is not given stays as it is. */
function nichePlace(P: Project, x: NichePlace, s?: NicheStrip) {
  const own = s && nicheCeiling(P, s);
  const c = x.ceiling === undefined && own ? own : resolve(P.ceilings, x.ceiling ?? '', { one: 'Окачен таван', hint: 'get_routing_context показва Окачените тавани.', describe: (o) => ({ 'височина, m': o.h }) });
  const edge = x.edge === undefined ? s!.edge : x.edge - 1;
  if (edge >= c.pts.length) throw new ToolRefusal(`${c.name} има ${c.pts.length} края, а edge е ${edge + 1}.`);
  if (s && x.edge === undefined && (c.id !== s.ceilingId || c.pts.length !== s.corners)) throw new ToolRefusal(`Дай и edge: кой край на ${c.name}.`);
  const L = edgeLength(c, edge), stays = s && c.id === s.ceilingId && edge === s.edge ? s : null;
  const from = x.from ?? (stays ? stays.from * L : 0), to = x.to ?? (stays ? stays.to * L : L);
  if (Math.max(from, to) > L + 0.005) throw new ToolRefusal(`Край ${edge + 1} на ${c.name} е дълъг ${metres(L)} m, а ${from > to ? 'from' : 'to'} е ${metres(Math.max(from, to))}.`);
  if (from >= to) throw new ToolRefusal('from трябва да е преди to; за захранване от другия край дай fed: end.');
  const problem = nicheProblem(P, c, edge, from, Math.min(to, L), x.gap ?? s?.gap);
  if (problem) throw new ToolRefusal(problem);
  return { c, edge, from, to: Math.min(to, L) };
}
function addNiche(P: Project, x: Extract<Add, { type: 'niche' }>): Strip {
  checkName(P, x.name);
  const { c, edge, from, to } = nichePlace(P, x), s = placeNiche(P, c, edge, from, to);
  changeDevice(s, { name: x.name, ip: x.ip, wattsPerMetre: x.watts_per_metre, fed: x.fed, driverPlace: x.driver_place, gap: x.gap });
  return s;
}

function addDevice(P: Project, x: Add): Device {
  if (x.type === 'strip') return addStrip(P, x);
  if (x.type === 'niche') return addNiche(P, x);
  checkName(P, x.name);
  checkPlace(x.type, x.place);
  const what: NewDevice = x.type === 'frame' ? { type: x.type, template: x.template } : x.type === 'outlet' ? { type: x.type, template: x.appliance?.template ?? null } : x.type === 'light' ? { type: x.type, kind: x.lamp_kind ?? 'pendant' } : { type: x.type };
  if (x.type === 'outlet' && x.appliance && applianceTemplate(x.appliance.template).connection !== 'direct') {
    throw new ToolRefusal(`Уред „${applianceTemplate(x.appliance.template).label}“ е на гнездо, а не на Извод за кабел: сложи Рамка с template ${x.appliance.template}.`);
  }
  const d = placeDevice(P, what, devicePlacement(P, x.place, defaultHeight(P, what)));
  const { type: _, place: _place, ...given } = x;
  changeDevice(d, given);
  if (x.type === 'frame' && d.type === 'frame') changeFrame(d, x);
  return d;
}

/** The fields of `change` only some kinds of device have. */
const FIELDS_OF_KIND: Partial<Record<keyof ChangeDevice, Device['type'][]>> = {
  ip: ['frame', 'light', 'outlet'], power: ['light'], lamp_kind: ['light'], line: ['light'], niche: ['light'], watts_per_metre: ['light'], fed: ['light'], driver_place: ['light'], access: ['box'],
  slots: ['frame'], orient: ['frame'], add_modules: ['frame'], set_modules: ['frame'], remove_modules: ['frame'], order_modules: ['frame'],
};

function editDevice(P: Project, d: Device, x: ChangeDevice): void {
  const { device: _, ...fields } = x, given = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k]) => k as keyof ChangeDevice);
  if (!given.length) throw new ToolRefusal('не е казано какво да се промени.');
  const wrong = given.filter((k) => FIELDS_OF_KIND[k] && !FIELDS_OF_KIND[k].includes(d.type));
  if (wrong.length) throw new ToolRefusal(`${TYPES[d.type].label} няма ${wrong.join(', ')}.${d.type === 'outlet' && x.power !== undefined ? ' Мощността е на Уреда: change_appliances.' : ''}`);
  // what only a ЛЕД лента has, and what it has not: it is a line, and its power comes from its length
  if (isStrip(d)) {
    if (x.line && isNiche(d)) throw new ToolRefusal(`${d.name} е ЛЕД лента в Ниша и няма line: за ново място дай niche. Тя не става лента в Профил: изтрий я и сложи нова, type strip.`);
    if (x.niche && !isNiche(d)) throw new ToolRefusal(`${d.name} е ЛЕД лента в Профил и няма niche: за ново място дай line. Тя не става лента в Ниша: изтрий я и сложи нова, type niche.`);
    if (x.place) throw new ToolRefusal(`${d.name} е ЛЕД лента: за ново място дай ${isNiche(d) ? 'niche' : 'line с всичките ѝ точки'}, а за другия край – fed.`);
    if (x.lamp_kind) throw new ToolRefusal(`${d.name} е ЛЕД лента и не става Пендел или Луна: изтрий я и сложи нова Лампа.`);
    if (x.power !== undefined) throw new ToolRefusal(`Мощността на ЛЕД лента ${d.name} се изчислява от дължината: дай watts_per_metre.`);
  } else {
    const own = given.filter((k) => ['line', 'niche', 'watts_per_metre', 'fed', 'driver_place'].includes(k));
    if (own.length) throw new ToolRefusal(`${d.name} не е ЛЕД лента и няма ${own.join(', ')}.`);
  }
  checkName(P, x.name, d);
  if (x.line && isStrip(d) && !isNiche(d)) d.line = tidyLine(stripLineOf(P, x.line));
  if (x.niche && isNiche(d)) {
    const { ceiling, edge, from, to, gap } = x.niche;
    if ([ceiling, edge, from, to].some((v) => v !== undefined)) { const at = nichePlace(P, x.niche, d); Object.assign(d, nicheOn(at.c, at.edge, at.from, at.to)); }
    changeDevice(d, { gap });
  }
  if (x.place && x.height !== undefined) throw new ToolRefusal('Дай или place (височината е в него), или height.');
  if (x.place) {
    checkPlace(d.type, x.place);
    // one that comes down from the ceiling has no height of its own yet
    const what: NewDevice | null = d.type === 'frame' ? null : d.type === 'outlet' ? { type: d.type, template: applianceById(P, d.appliance)?.template ?? null } : d.type === 'light' ? null : { type: d.type };
    moveDevice(P, d, devicePlacement(P, x.place, d.wallId && d.z !== null ? d.z : what ? defaultHeight(P, what) : 0));
  }
  if (x.height !== undefined) {
    if (!d.wallId) throw new ToolRefusal(`${d.name} е на тавана и няма височина: дай place на стена.`);
    if (x.height > ceilH(P) + 1e-6) throw new ToolRefusal(`Височина ${x.height} m е над тавана (${ceilH(P)} m).`);
  }
  if (x.lamp_kind && d.type === 'light' && !isStrip(d)) setLampKind(P, d, x.lamp_kind);
  changeDevice(d, { name: x.name, z: x.height, ip: x.ip, power: x.power, wattsPerMetre: x.watts_per_metre, fed: x.fed, driverPlace: x.driver_place, access: x.access, orient: x.orient });
  if (d.type === 'frame') { changeFrame(d, x); pruneGroups(P); }
}

/** The Модули by their numbers before the change: first what is set, then what goes, the order of the rest, the places, and what comes. */
function changeFrame(f: Frame, x: Pick<ChangeDevice, 'slots' | 'add_modules' | 'set_modules' | 'remove_modules' | 'order_modules'>): void {
  const at = (n: number): Module => { const m = f.modules[n - 1]; if (!m) throw new ToolRefusal(`Рамка ${f.name} няма Модул ${n}: има ${f.modules.length}.`); return m; };
  for (const s of x.set_modules ?? []) setModule(at(s.module), s, `Модул ${s.module} на Рамка ${f.name}`);
  const gone = [...new Set(x.remove_modules ?? [])].sort((a, b) => b - a);
  gone.forEach(at);
  const stay = f.modules.map((_, i) => i + 1).filter((n) => !gone.includes(n));
  if (x.order_modules && [...x.order_modules].sort((a, b) => a - b).join() !== stay.join()) throw new ToolRefusal(`В order_modules на Рамка ${f.name} трябва да е всеки оставащ Модул, по веднъж: ${stay.join(', ') || 'няма такива'}.`);
  if (x.order_modules) f.modules = x.order_modules.map(at);
  else gone.forEach((n) => removeModule(f, n - 1));
  if (x.slots !== undefined && !setSlots(f, x.slots)) throw new ToolRefusal(`Модулите на Рамка ${f.name} заемат ${usedSlots(f.modules)} места и не се побират в ${x.slots}.`);
  for (const { kind, at: place, ...values } of x.add_modules ?? []) {
    if (x.slots === undefined && freeSlots(f) < 1) setSlots(f, f.slots + 1);
    if (place !== undefined && place > f.modules.length + 1) throw new ToolRefusal(`Рамка ${f.name} не може да има Модул ${place}: Модулите ѝ са ${f.modules.length}, а новият може да е най-много ${f.modules.length + 1}.`);
    const index = place === undefined ? f.modules.length : place - 1;
    if (!addModule(f, kind, index)) throw new ToolRefusal(`Рамка ${f.name} няма свободно място за още Модул: местата ѝ са ${f.slots}, а най-много може да са ${FRAME_SLOTS_MAX}.`);
    setModule(f.modules[index]!, values, 'новият Модул');
  }
}
function setModule(m: Module, v: { socket?: z.output<typeof SocketKindSchema>; keys?: 1 | 2 }, label: string): void {
  if (v.socket) { if (m.kind !== 'socket') throw new ToolRefusal(`${label} е ${MODULE_KINDS[m.kind]}, а не гнездо.`); m.socket = v.socket; }
  if (v.keys) { if (m.kind !== 'switch') throw new ToolRefusal(`${label} е ${MODULE_KINDS[m.kind]}, а не ключ.`); setKeys(m, v.keys); }
}

/** Where the Кабели of a device end: a ЛЕД лента that changes away from its захранен край has not moved. */
const placeOf = (P: Project, d: Device): string => JSON.stringify([d.wallId, d.wallId ? [d.t, d.side ?? 1] : placeFace(P, d), d.z]);

/**
 * The Кабели of a moved device. They follow it with one point only, so the участъци on both sides of that point may
 * break the rules of edit_cables. The move is not refused, as a Кабел can be rerouted only after it.
 */
function followers(P: Project, d: Device, outline: Outline): object[] {
  return deviceCables(P, d).map((c) => {
    const problems = c.points.slice(1).flatMap((b, i) => {
      if (![c.points[i]!, b].some((p) => p.kind === 'device' && p.deviceId === d.id)) return [];
      const problem = runProblem(P, c.points, i, outline);
      return [...(problem ? [problemText(P, problem)] : []), ...cableObstacles(P, c, i).map((o) => `${throughText(P, c.points, o)}.`)];
    });
    return {
      id: c.id, Кабел: c.name, устройство: d.name,
      ...(problems.length ? { 'Трасето вече не е наред': problems, 'какво да се направи': 'Прекарай Кабела наново сега с edit_cables: change с ново via.' } : {}),
    };
  });
}

/** What went or was let go with the change besides what was asked for. */
function aftermath(before: Project, now: Project): Record<string, object> {
  const gone = <T extends { id: string }>(was: readonly T[], is: readonly T[]) => was.filter((o) => !is.some((n) => n.id === o.id));
  const devicesOf = (c: Project['cables'][number]) => c.points.flatMap((p) => (p.kind === 'device' ? [p.deviceId] : []));
  const cables = now.cables.flatMap((c) => { const was = before.cables.find((o) => o.id === c.id); return was ? [{ was, c }] : []; });
  return some({
    'изтрити Кабели': gone(before.cables, now.cables).map((c) => c.name),
    'Кабели, откачени от изтрито устройство': cables.filter(({ was, c }) => devicesOf(was).length > devicesOf(c).length).map(({ c }) => c.name),
    'Кабели, останали без Верига': cables.filter(({ was, c }) => was.circuitId !== null && c.circuitId === null).map(({ c }) => c.name),
    'изтрити Апарати': gone(before.breakers, now.breakers).map((b) => b.name),
    'изтрити Вериги': gone(before.circuits, now.circuits).map((c) => circuitName(before, c).value),
    'изтрити Осветителни групи': gone(before.groups, now.groups).map(groupLabel),
    'Уреди, останали несвързани': now.appliances.filter((a) => !applianceEndpoint(now, a.id) && applianceEndpoint(before, a.id)).map((a) => a.name),
  });
}
