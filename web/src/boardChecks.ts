// Проверки of the Табла, the ДТЗ and the подтабла (spec #27, §6 т. 1, 2, §10): Л4, В1 for the
// захранващ кабел of a Входно Табло, В4–В8 and В10а–В10г. Pure functions of the Project; the words of each
// Проверка are in the catalog in shared/.
import {
  amps, groupingFactor, mm2, num, NFC_SOCKETS, NFC_THICK_MM2, OVERCURRENT_KINDS, RCD_KINDS, RCD_LOAD_A, RCD_PERSONAL_MA, RCD_SELECTIVE_RATIO, SUPPLY_MIN_MM2,
  type Breaker, type Circuit, type Project,
} from '@electro/shared';
import {
  breakerById, circuitDevices, circuitIB, circuitInBathroom, circuitKind, circuitLabel, circuitPanelId, consumers, feedCycle, feedOf,
  breakerRef, rcdsAbove, rcdsAboveBreaker,
} from './circuits.ts';
import { devById } from './geometry.ts';
import { isOutlet } from './placement.ts';
import { circuitIZ } from './rating.ts';
import { groupedCircuits } from './grouping.ts';
import type { Finding } from './validate.ts';

/** An Апарат as a finding names it: its name (Q1, F1), or its id while it has none. */
const nm = (b: Breaker) => b.name || b.id;

/** The гнезда 230 V on the Верига: a USB гнездо is not a контакт (В4, В8). */
export function circuitSockets(P: Project, c: Circuit): number {
  return circuitDevices(P, c).reduce((n, d) => n + (d.type === 'frame' ? d.modules.filter(isOutlet).length : 0), 0);
}

/** Whether the Апарат `b` is the one of the Верига or above it in its Табло. */
function isAbove(P: Project, b: Breaker, c: Circuit): boolean {
  for (let x = breakerById(P, c.breakerId); x; x = breakerById(P, x.parentId)) if (x === b) return true;
  return false;
}

export function boardFindings(P: Project): Finding[] {
  const out: Finding[] = [];
  for (const d of P.devices) {
    if (d.type !== 'panel') continue;
    const sel = { kind: 'device' as const, id: d.id }, name = 'Табло ' + d.name;
    const cycle = feedCycle(P, d.id);
    if (cycle) out.push({ check: 'Л4', sel, name, detail: cycle.map((id) => devById(P, id)?.name ?? id).join(' → ') });
    const feed = feedOf(P, d.id);
    if (!feed) {
      // the Входно Табло: its захранващ кабел, once its сечение is entered, and its SPD
      if (d.supplySection !== undefined && d.supplySection < SUPPLY_MIN_MM2) out.push({ check: 'В1', sel, name, detail: `${mm2(d.supplySection)} < ${mm2(SUPPLY_MIN_MM2)}` });
      if (!P.breakers.some((b) => b.panelId === d.id && b.kind === 'spd')) out.push({ check: 'В10в', sel, name, detail: 'няма SPD' });
    } else {
      // селективност: the автомат of the захранваща Верига is over every автомат in the подтабло
      const fb = breakerById(P, feed.breakerId);
      const top = P.breakers.filter((b) => b.panelId === d.id && OVERCURRENT_KINDS.includes(b.kind)).sort((a, b) => b.In - a.In)[0];
      if (fb && top && fb.In <= top.In) out.push({ check: 'В10г', sel, name, detail: `${breakerRef(P, fb, d.id)} ${amps(fb.In)} ≤ ${nm(top)} ${amps(top.In)}` });
    }
  }

  const grouped = groupedCircuits(P);
  for (const c of P.circuits) {
    const sel = { kind: 'circuit' as const, id: c.id }, name = 'Верига ' + circuitLabel(P, c);
    const sockets = circuitSockets(P, c);
    // В4 and В5: a ДТЗ of 30 mA or less above the Верига, in its Табло or above a подтабло
    const rcds = rcdsAbove(P, c);
    if (!rcds.some((b) => b.idn <= RCD_PERSONAL_MA)) {
      const why = rcds[0] ? `ДТЗ ${breakerRef(P, rcds[0], circuitPanelId(P, c))} ${num(rcds[0].idn, 0)} mA > ${RCD_PERSONAL_MA} mA` : 'няма ДТЗ';
      const floor = consumers(P, c).some((k) => k.appliances.some((a) => a.template === 'floorHeating'));
      const must = [sockets ? 'контакти' : '', floor ? 'подово отопление' : ''].filter(Boolean);
      const should = [circuitKind(P, c).value === 'lighting' ? 'осветление' : '', circuitInBathroom(P, c) ? 'баня' : ''].filter(Boolean);
      if (must.length) out.push({ check: 'В4', sel, name, detail: `${must.join(', ')}: ${why}` });
      else if (should.length) out.push({ check: 'В5', sel, name, detail: `${should.join(', ')}: ${why}` });
    }
    // В8 по NF C 15-100: by the thinnest Cable of the Верига; it is turned off as any Предупреждение
    const sections = P.cables.filter((x) => x.circuitId === c.id).map((x) => x.section);
    if (sections.length) {
      const thin = Math.min(...sections), max = thin < NFC_THICK_MM2 ? NFC_SOCKETS.thin : NFC_SOCKETS.thick;
      if (sockets > max) out.push({ check: 'В8', sel, name, detail: `${sockets} > ${max} на ${mm2(thin)}` });
    }
    // В10а, групиране: the автомат is up to k × I_Z of the Вериги side by side
    const n = grouped.get(c.id) ?? 1, iz = circuitIZ(P, c), b = breakerById(P, c.breakerId);
    if (n > 1 && iz && b) {
      const k = groupingFactor(n);
      if (b.In > k * iz.value) out.push({ check: 'В10а', sel, name, detail: `${n} Вериги в общо трасе: I_n ${amps(b.In)} > ${num(k).replace(/,?0+$/, '')} × ${amps(iz.value)} = ${amps(k * iz.value)}` });
    }
  }

  for (const b of P.breakers) {
    if (!RCD_KINDS.includes(b.kind)) continue;
    const sel = { kind: 'breaker' as const, id: b.id }, name = 'Апарат ' + nm(b);
    if (b.rcdType === 'AC') out.push({ check: 'В6', sel, name, detail: 'тип AC' });
    // В7: the I_B of the Вериги under it; a захранваща Верига carries its подтабло
    const load = P.circuits.filter((c) => circuitPanelId(P, c) === b.panelId && isAbove(P, b, c)).reduce((s, c) => s + circuitIB(P, c).value, 0);
    // only a ДТЗ for people: a coarser one (100, 300 mA) over the whole flat is there for fire, not for the leakage of В7
    if (b.idn <= RCD_PERSONAL_MA && load > RCD_LOAD_A) out.push({ check: 'В7', sel, name, detail: `${amps(load)} > ${amps(RCD_LOAD_A)}` });
    // В10б, селективност: the ДТЗ next above it is selective only with закъснение S and RCD_SELECTIVE_RATIO × its I_Δn
    const up = rcdsAboveBreaker(P, b)[0];
    if (up && !(up.rcdDelay === 'S' && up.idn >= RCD_SELECTIVE_RATIO * b.idn)) {
      const kind = up.rcdDelay === 'S' ? 'S' : 'обикновена';
      out.push({ check: 'В10б', sel, name, detail: `над нея ${breakerRef(P, up, b.panelId)} ${num(up.idn, 0)} mA, ${kind}: нужна е S с I_Δn ≥ ${num(RCD_SELECTIVE_RATIO * b.idn, 0)} mA` });
    }
  }
  return out;
}
