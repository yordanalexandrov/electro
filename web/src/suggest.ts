// Предложения от вноса (spec #27, §14 т. 16–17): a мебел with a known name suggests a Уред, a new Стая a Вид.
// Nothing is made by itself: a row of the Доклад от вноса waits for „Приеми“ or „Откажи“, and a refusal is
// remembered so the мебел is not offered again. Pure functions of the Project.
import {
  APPLIANCE_CONNECTION, type ApplianceTemplate, type Device, type Furniture, type FurnitureRef, type Project, type ReportRow, type Room, type RoomKind,
} from '@electro/shared';
import { TYPES } from '@electro/shared/constants.ts';
import { deviceRoom, projWall, sideOf, type Place } from '@electro/shared/geometry.ts';
import { makeAppliance, outletDefaults } from '@electro/shared/appliances.ts';
import { frameFromTemplate, frameTemplate } from '@electro/shared/frames.ts';
import { inPoly } from '@electro/shared/util.ts';

/** How far a мебел may be from where a Уред or a refusal remembers it, and still be the same one, m. */
export const SAME_FURNITURE = 0.05;

/**
 * The names of мебели that suggest a Уред (§14 т. 16), in Bulgarian and as the catalogue of Sweet Home 3D has
 * them in English. A хладилник has no template of §7 т. 5: it gets a гнездо without a Уред (`null`).
 */
const APPLIANCE_NAMES: readonly [ApplianceTemplate | null, readonly string[]][] = [
  ['dishwasher', ['съдомиялна', 'dishwasher']],
  ['washer', ['пералня', 'washing machine', 'washer']],
  ['oven', ['фурна', 'oven']],
  ['hob', ['котлон', 'cooktop', 'hob']],
  ['boiler', ['бойлер', 'boiler', 'water heater']],
  ['ac', ['климатик', 'air conditioner', 'air conditioning']],
  [null, ['хладилник', 'fridge', 'refrigerator']],
];
/** A микровълнова фурна is plugged in a common гнездо: not a фурна of §7 т. 5. */
const NOT_APPLIANCE = ['микровълнов', 'microwave'];

/**
 * `text` has `word`: a Bulgarian one anywhere in it („Съдомиялна машина“), an English one as a whole word,
 * so „Hobby table“ is no „hob“ and „Dishwasher“ no „washer“.
 */
function hasWord(text: string, word: string): boolean {
  const t = text.toLowerCase();
  return /^[a-z ]+$/.test(word) ? new RegExp(`\\b${word}\\b`).test(t) : t.includes(word);
}

/** The template a мебел named `name` suggests: `null` for a хладилник, `undefined` for none. */
export function applianceOf(name: string): ApplianceTemplate | null | undefined {
  if (NOT_APPLIANCE.some((w) => name.toLowerCase().includes(w))) return undefined;
  return APPLIANCE_NAMES.find(([, words]) => words.some((w) => hasWord(name, w)))?.[0];
}

/** The Вид a name of a Стая says (§7 т. 6), in Bulgarian and English. */
const ROOM_NAMES: readonly [RoomKind, readonly string[]][] = [
  ['bathroom', ['баня', 'тоалетна', 'санитар', 'wc', 'bath', 'bathroom', 'toilet', 'shower']],
  ['kitchen', ['кухня', 'kitchen']],
  ['corridor', ['коридор', 'антре', 'преддверие', 'corridor', 'hallway', 'entrance']],
  ['living', ['хол', 'дневна', 'спалня', 'детска', 'кабинет', 'трапезария', 'living', 'living room', 'bedroom', 'office', 'dining', 'dining room']],
  ['other', ['килер', 'склад', 'тераса', 'балкон', 'гардероб', 'storage', 'balcony', 'terrace', 'closet', 'pantry']],
];
/** The мебели that say the Вид of the Стая they are in (§7 т. 6): душ, вана or тоалетна a баня, котлон or мивка a кухня. */
const ROOM_FURNITURE: readonly [RoomKind, readonly string[]][] = [
  ['bathroom', ['душ', 'вана', 'тоалетна', 'shower', 'bath', 'bathtub', 'toilet']],
  ['kitchen', ['котлон', 'мивка', 'cooktop', 'hob', 'sink']],
];

/** The Вид a Стая is suggested (§7 т. 6, §14 т. 17): from its name, else from the мебели in it; null for none. */
export function roomKindOf(r: Room, furniture: readonly Furniture[]): RoomKind | null {
  const has = (text: string, words: readonly string[]) => words.some((w) => hasWord(text, w));
  const byName = ROOM_NAMES.find(([, words]) => has(r.name, words));
  if (byName) return byName[0];
  const inside = furniture.filter((f) => inPoly(r.pts, f.x, f.y));
  return ROOM_FURNITURE.find(([, words]) => inside.some((f) => has(f.name, words)))?.[0] ?? null;
}

/** A мебел as a Уред or a refusal remembers it. */
export const furnitureRef = (f: Furniture): FurnitureRef => ({ name: f.name, x: f.x, y: f.y, ...(f.sh3dId ? { sh3dId: f.sh3dId } : {}) });

/**
 * Two мебели are the same one: with the same `id`, or with the same name in the same place. A file older than
 * 6.4 gives its мебели a new id every time it is opened (research #18), so the name and place still count.
 */
const sameFurniture = (a: FurnitureRef, b: FurnitureRef) =>
  (!!a.sh3dId && a.sh3dId === b.sh3dId) || (a.name === b.name && Math.hypot(a.x - b.x, a.y - b.y) <= SAME_FURNITURE + 1e-9);
/** The мебел of the layout a Уред or a refusal remembers: by its `id` first, wherever it went, else by its name and place. */
export function findFurniture(P: Project, ref: FurnitureRef): Furniture | undefined {
  return (ref.sh3dId ? P.layout.furniture.find((f) => f.sh3dId === ref.sh3dId) : undefined) ?? P.layout.furniture.find((f) => sameFurniture(ref, furnitureRef(f)));
}

/**
 * The предложения of an import (§14 т. 16–17): a Уред for every мебел with a known name, but one already made
 * into a Уред or refused, and a Вид for every Стая of `added` (the new ones) that has none and whose name or
 * мебели say one.
 */
export function suggestions(P: Project, added: readonly Room[]): ReportRow[] {
  const rows: ReportRow[] = [];
  const known = [...(P.declined ?? []), ...P.appliances.flatMap((a) => (a.furniture ? [a.furniture] : []))];
  for (const f of P.layout.furniture) {
    const template = applianceOf(f.name);
    if (template === undefined) continue;
    const ref = furnitureRef(f);
    if (known.some((k) => sameFurniture(k, ref))) continue;
    rows.push({ kind: 'appliance', furniture: ref, template, answer: null, reviewed: false });
  }
  for (const r of added) {
    const kind = r.kind === null ? roomKindOf(r, P.layout.furniture) : null;
    if (kind) rows.push({ kind: 'roomKind', object: { kind: 'room', id: r.id }, name: r.name, suggest: kind, answer: null, reviewed: false });
  }
  return rows;
}

/**
 * Where the Крайна точка of a мебел goes (§14 т. 16): on the wall nearest the middle of its back, on the face
 * the мебел is in front of. A piece of Sweet Home 3D faces +y at angle 0, so its back is −y, turned by `a`.
 */
export function wallBehind(P: Project, f: Pick<Furniture, 'x' | 'y' | 'd' | 'a'>): Place | null {
  const a = f.a ?? 0, bx = f.x + (f.d / 2) * Math.sin(a), by = f.y - (f.d / 2) * Math.cos(a);
  let best: { wallId: string; t: number; d: number; side: 1 | -1 } | null = null;
  for (const w of P.layout.walls) {
    const p = projWall(w, bx, by);
    if (!best || p.d < best.d) best = { wallId: w.id, t: Math.round(p.t * 1e6) / 1e6, d: p.d, side: sideOf(w, f.x, f.y) };
  }
  return best && { wallId: best.wallId, t: best.t, side: best.side };
}

/** The next name of `seq`, as the tools give it: „К3“. */
function nextName(P: Project, seq: string, short: string): string {
  P.seq[seq] = (P.seq[seq] ?? 0) + 1;
  return short + P.seq[seq];
}

/**
 * „Приеми“ on a row of a предложение (§14 т. 16–17). A Вид goes on its Стая. A Уред „на собствен контакт“ gets
 * a Рамка with its гнездо, and a Уред „директно“ a Извод за кабел, on the wall behind its мебел and connected
 * with it; the Уред remembers the мебел. A хладилник gets a Рамка with a гнездо only. `uid` makes the new ids.
 * False when nothing could be made: the Стая is gone, or there is no wall.
 */
export function acceptSuggestion(P: Project, row: ReportRow, uid: (prefix: string) => string): boolean {
  if (row.kind === 'roomKind') {
    const r = P.layout.rooms.find((x) => x.id === row.object.id);
    if (!r) return false;
    r.kind = row.suggest;
  } else if (row.kind === 'appliance') {
    const f = findFurniture(P, row.furniture) ?? { ...row.furniture, d: 0 };
    const at = wallBehind(P, f);
    if (!at) return false;
    const tpl = row.template, a = tpl ? makeAppliance(tpl, uid('u')) : null;
    if (a) { a.furniture = row.furniture; P.appliances.push(a); }
    let d: Device;
    if (tpl && APPLIANCE_CONNECTION[tpl] === 'direct') {
      const { z, ip } = outletDefaults(P, at, tpl);
      d = { id: uid('d'), type: 'outlet', name: nextName(P, 'outlet', TYPES.outlet.short), ...at, z, ip, appliance: a!.id, group: null };
    } else {
      const ft = frameTemplate(tpl === 'washer' || tpl === 'dishwasher' ? tpl : 'socket1');
      const fields = frameFromTemplate(ft.id, deviceRoom(P, at)?.kind ?? null);
      const m = fields.modules[0];
      if (a && m?.kind === 'socket') m.appliance = a.id;
      d = { id: uid('d'), type: 'frame', name: nextName(P, ft.seq, ft.short), ...at, z: ft.z, ...fields };
    }
    P.devices.push(d);
    row.object = { kind: 'device', id: d.id };
  } else return false;
  row.answer = 'accepted'; row.reviewed = true;
  return true;
}

/** „Откажи“ on a row of a предложение: a refused Уред is remembered and not offered again (§14 т. 16). */
export function declineSuggestion(P: Project, row: ReportRow): void {
  if (row.kind !== 'appliance' && row.kind !== 'roomKind') return;
  row.answer = 'declined'; row.reviewed = true;
  if (row.kind === 'appliance') P.declined = [...(P.declined ?? []), row.furniture];
}
