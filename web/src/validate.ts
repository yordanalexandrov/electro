// Проверки: the POC's logical checks on the installation. Pure function of the Project.
import type { Project } from '@electro/shared';
import { TYPES } from './constants.ts';
import { devById, deviceCables } from './geometry.ts';

export type SelKind = 'wall' | 'device' | 'cable';
export interface Selection { kind: SelKind; id: string }
export interface Finding { msg: string; sel: Selection | null }

export function validate(P: Project): Finding[] {
  const out: Finding[] = [];
  if (!P.devices.some((d) => d.type === 'panel')) out.push({ msg: 'Няма електрическо табло.', sel: null });
  for (const c of P.cables) {
    const a = c.points[0]!, b = c.points[c.points.length - 1]!;
    if (a.kind !== 'device' || b.kind !== 'device') out.push({ msg: `${c.name}: има отворен край, не стига до елемент.`, sel: { kind: 'cable', id: c.id } });
    else {
      const da = devById(P, a.deviceId), db = devById(P, b.deviceId);
      if (da && db && !['panel', 'box'].includes(da.type) && !['panel', 'box'].includes(db.type)) out.push({ msg: `${c.name}: нито единият край не е табло или кутия.`, sel: { kind: 'cable', id: c.id } });
    }
  }
  for (const d of P.devices) {
    const n = deviceCables(P, d).length;
    if (n === 0 && d.type !== 'panel') out.push({ msg: `${TYPES[d.type].label} ${d.name} не е свързан с кабел.`, sel: { kind: 'device', id: d.id } });
    if (d.type === 'box' && n === 1) out.push({ msg: `Кутия ${d.name} има само един кабел.`, sel: { kind: 'device', id: d.id } });
    if (d.type === 'panel' && n === 0 && P.cables.length) out.push({ msg: `Табло ${d.name} няма изходящи кабели.`, sel: { kind: 'device', id: d.id } });
  }
  return out;
}
