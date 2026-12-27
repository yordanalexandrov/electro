// What a change to the Табла did, as `edit_circuits` answers: the Апарати, Вериги and Табла that are new or not as
// they were, with I_B ≤ I_n ≤ I_Z of the affected Вериги, and what was deleted or left without a Верига.
import { enclosureText, mm2, num, type Breaker, type Circuit, type Project } from '@electro/shared';
import { breakerLabel, circuitLabel, circuitName, circuitPanelId, feedOf, rcdLabel, rcdOf } from '@electro/shared/circuits.ts';
import { circuitExplained } from '@electro/shared/explained.ts';
import { enclosureOffers, frontLayout, overflows, placesIn, type Panel } from '@electro/shared/front.ts';
import { unresolvedWordsOf } from '@electro/shared/unresolved.ts';
import { checkReport, type CheckReport } from '@electro/shared/validate.ts';
import { nameOf } from './describe.ts';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function breakerRow(P: Project, b: Breaker) {
  const unresolved = unresolvedWordsOf(P, 'breaker', b.id);
  return {
    id: b.id, Апарат: breakerLabel(b), Табло: nameOf(P.devices, b.panelId), под: nameOf(P.breakers, b.parentId) ?? 'направо в Таблото',
    полюси: b.poles, 'ширина, DIN модули': b.width, ...(unresolved ? { 'Нерешени стойности': unresolved } : {}),
  };
}

function circuitRow(P: Project, r: CheckReport, c: Circuit) {
  const b = P.breakers.find((x) => x.id === c.breakerId), rcd = rcdOf(P, c), cables = P.cables.filter((x) => x.circuitId === c.id).length;
  return {
    id: c.id, име: circuitName(P, c).value, Апарат: b ? breakerLabel(b) : null, Табло: nameOf(P.devices, b?.panelId),
    ДТЗ: rcd ? rcdLabel(P, rcd, circuitPanelId(P, c)) : 'няма', Kс: c.kc === null ? 'по Вида' : num(c.kc, 2), Кабели: cables,
    'I_B ≤ I_n ≤ I_Z': circuitExplained(P, r, c).protection.text + (cables ? '' : ' (няма Кабели, затова без I_Z)'),
  };
}

function panelRow(P: Project, d: Panel) {
  const L = frontLayout(P, d.id), feed = feedOf(P, d.id);
  return {
    id: d.id, име: d.name, Корпус: enclosureText(L.enclosure) + (L.auto ? ' (автоматично)' : ''), 'заети DIN модули': `${L.used} от ${placesIn(L.enclosure)}`,
    ...(overflows(L) ? { 'не се побират, стига': enclosureOffers(P, d.id).map(enclosureText) } : {}),
    захранване: feed ? `Верига ${circuitLabel(P, feed)} (Табло ${nameOf(P.devices, circuitPanelId(P, feed))})` : 'Входно Табло',
    ...(feed ? {} : { 'захранващ кабел': `${d.supplyLength === undefined ? 'без въведена дължина' : `${num(d.supplyLength)} m`}, ${d.supplySection === undefined ? 'без въведено сечение' : mm2(d.supplySection)}` }),
  };
}

/** The rows of `list(after)` that are not the same in `before`. */
function changed<T extends { id: string }>(before: Project, after: Project, list: (P: Project) => T[]): T[] {
  const was = new Map(list(before).map((x) => [x.id, x]));
  return list(after).filter((x) => !same(was.get(x.id), x));
}

export function boardsSummary(before: Project, after: Project): object {
  const panels = (P: Project) => P.devices.flatMap((d) => (d.type === 'panel' ? [panelRow(P, d)] : []));
  const circuits = (P: Project) => { const r = checkReport(P); return P.circuits.map((c) => circuitRow(P, r, c)); };
  const gone = <T extends { id: string }>(was: readonly T[], now: readonly T[]) => was.filter((x) => !now.some((y) => y.id === x.id));
  const deleted = [
    ...gone(before.breakers, after.breakers).map((b) => ({ id: b.id, вид: 'Апарат', име: breakerLabel(b) })),
    ...gone(before.circuits, after.circuits).map((c) => ({ id: c.id, вид: 'Верига', име: circuitLabel(before, c) })),
  ];
  const had = new Set(before.cables.filter((c) => c.circuitId !== null).map((c) => c.id));
  const loose = after.cables.filter((c) => c.circuitId === null && had.has(c.id)).map((c) => ({ id: c.id, име: c.name }));
  return {
    Апарати: changed(before, after, (P) => P.breakers).map((b) => breakerRow(after, b)),
    'засегнати Вериги': changed(before, after, circuits),
    Табла: changed(before, after, panels),
    ...(deleted.length ? { изтрити: deleted } : {}),
    ...(loose.length ? { 'останали без Верига Кабели': loose } : {}),
  };
}
