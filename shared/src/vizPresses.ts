// The presses in „Визуализация“ (spec #161): what a Клавиш, a лампа or a row of the list switches, what is said of it, and
// the list itself. Pure functions of the Project and the state of the view.
import type { LightingGroup, Project } from './index.ts';
import { applianceById } from './appliances.ts';
import type { XY } from './geometry.ts';
import { controlOf, groupById, groupColour, groupKeys, groupLabel, groupMembers, keyAt } from './lighting.ts';
import { describeLight, type Lamp, type VizKey, type VizState } from './visualization.ts';

/** How many лампи shine, and how many of them only as a bulb, in words. */
export function lampsNote(lamps: readonly Lamp[]): string {
  if (!lamps.length) return 'В Проекта няма лампи';
  const lit = lamps.filter((l) => l.lit).length, light = lamps.filter((l) => l.lights).length, bulbs = lit - light;
  if (!lit) return 'Не свети нито една лампа';
  return `${lit === 1 ? 'Свети 1 лампа' : `Светят ${lit} лампи`}${bulbs ? `: ${light} ${light === 1 ? 'осветява' : 'осветяват'}, ${bulbs} ${bulbs === 1 ? 'е' : 'са'} само крушка` : ''}`;
}

/** What is pressed: a лампа or, in the list, a група by its id, or a Клавиш as it is in the scene. */
export type Press = { lamp: string } | { group: string } | { key: Pick<VizKey, 'device' | 'module' | 'key'> };
/** What a press gives: the state after it, the same one when nothing is switched, and what to tell. */
export interface Pressed { state: VizState; message: string }

/** A press of a Клавиш, a лампа or a група in the list: the whole група goes on or off, or the message says why nothing does. */
export function pressed(P: Project, state: VizState, press: Press): Pressed {
  if ('lamp' in press) {
    const d = P.devices.find((x) => x.type === 'light' && x.id === press.lamp), g = d?.type === 'light' ? groupById(P, d.group) : undefined;
    return g ? switched(P, state, g) : { state, message: `${d?.name || 'Лампата'} не е в Осветителна група, затова не светва` };
  }
  if ('group' in press) { const g = groupById(P, press.group); return g ? switched(P, state, g) : { state, message: 'Няма такава Осветителна група' }; }
  const k = keyAt(P, { frameId: press.key.device, module: press.key.module, key: press.key.key }), g = groupById(P, k?.key.group);
  return g ? switched(P, state, g) : { state, message: `${k ? `Клавиш ${k.number} на ${k.frame.name}` : 'Клавишът'} не управлява Осветителна група, затова нищо не светва` };
}
function switched(P: Project, state: VizState, g: LightingGroup): Pressed {
  const name = groupLabel(g), members = groupMembers(P, g.id), outlets = members.filter((d) => d.type === 'outlet');
  if (!groupKeys(P, g.id).length) return { state, message: `${name} няма Клавиш, затова не светва` };
  if (!members.length) return { state, message: `${name} е без лампи, затова нищо не светва` };
  const on = state.off.includes(g.id), ids = members.map((d) => d.id);
  const next: VizState = on
    ? { ...state, off: state.off.filter((id) => id !== g.id), bulbs: state.bulbs.filter((id) => !ids.includes(id)) }
    : { ...state, off: [...state.off, g.id], bulbs: describeLight(P, state).lamps.filter((l) => l.lit && !l.lights && !ids.includes(l.id)).map((l) => l.id) };
  if (outlets.length < members.length) return { state: next, message: `${name}: ${on ? 'включена' : 'изключена'}` };
  const fed = outlets.map((d) => { const a = applianceById(P, d.appliance); return d.name + (a ? ` (${a.name})` : ''); }).join(', ');
  const verb = outlets.length === 1 ? (on ? 'включен е Извод' : 'изключен е Извод') : (on ? 'включени са Изводи' : 'изключени са Изводи');
  return { state: next, message: `${name}: ${verb} ${fed}. В групата няма лампи.` };
}
/**
 * A double press on the floor: who looks stands there. Its first press may have switched a лампа nearby, and `before` is
 * the state before it, for the групи to be as they were. Null in „Нощна схема“, where nobody stands.
 */
export const standing = (state: VizState, eye: XY, before: VizState | null): VizState | null => (state.look === 'scheme' ? null : { ...state, eye, off: (before ?? state).off, bulbs: [] });
/** „Включи всички“ and „Изгаси всички“. */
export function pressedAll(P: Project, state: VizState, on: boolean): Pressed {
  if (!P.groups.some((g) => groupKeys(P, g.id).length)) return { state, message: 'Няма Осветителна група с Клавиш, затова нищо не светва' };
  return { state: { ...state, off: on ? [] : P.groups.map((g) => g.id), bulbs: [] }, message: `Всички групи са ${on ? 'включени' : 'изключени'}` };
}

/** A row of the list of „Нощна схема“: a група, or a лампа in none. */
export interface VizRow {
  /** what a click on it presses */
  press: Extract<Press, { group: string } | { lamp: string }>;
  name: string;
  /** its лампи and Вид на управлението */
  about: string;
  /** null for a лампа with no група */
  colour: string | null;
  /** `dead` is what cannot be switched on: the press says why */
  state: 'on' | 'off' | 'dead';
}
/** The групи as they are in the Project, then the лампи in none. */
export function groupRows(P: Project, on: ReadonlySet<string>): VizRow[] {
  return [
    ...P.groups.map((g): VizRow => {
      const members = groupMembers(P, g.id), lamps = members.filter((d) => d.type === 'light').length, outlets = members.length - lamps, keys = groupKeys(P, g.id).length;
      const has = [...(lamps ? [`${lamps} ${lamps === 1 ? 'лампа' : 'лампи'}`] : []), ...(outlets ? [`${outlets} ${outlets === 1 ? 'Извод' : 'Извода'}`] : [])];
      return {
        press: { group: g.id }, name: groupLabel(g), colour: groupColour(g),
        about: `${has.join(', ') || 'без лампи'}, ${keys ? controlOf(P, g).value.label : 'без Клавиш'}`,
        state: !keys || !members.length ? 'dead' : on.has(g.id) ? 'on' : 'off',
      };
    }),
    ...P.devices.flatMap((d): VizRow[] => (d.type === 'light' && !groupById(P, d.group) ? [{ press: { lamp: d.id }, name: d.name || 'Лампа', about: 'лампа без група', colour: null, state: 'dead' }] : [])),
  ];
}
