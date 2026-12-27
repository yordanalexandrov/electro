// Пакет за изпълнение (spec #27, §13): the sheets of the package as HTML + SVG,
// A3 landscape for the drawings and A4 portrait for the rest, which the print
// view puts on named pages and prints with `window.print()` into one PDF. A pure
// function of the Project, its Проверки, the sections picked and where it was
// printed from; the dialog and the print are in `packageDialog.ts`.
//
// Every section of §13 т. 2: the title sheet, the general plans, the section „Табло“
// (`boardSheets.ts`), the sheets per Стая and per Верига, the Количествена сметка
// (`bomSheets.ts`) and „Отклонения, нерешени грешки и стойности за уточняване“
// (`notesSheets.ts`), with the title block on every sheet and the draft.
import { emptyProject, type Device, type Project, type Room } from '@electro/shared';
import type { VersionMeta } from './api.ts';
import { boardSheets, type NumberedMarks, type SldLayout } from './boardSheets.ts';
import type { BomBy } from '@electro/shared/bom.ts';
import { bomSheets } from './bomSheets.ts';
import { hasNotes, notesSheets, packageMarks, packageNotes, type PackageNotes } from './notesSheets.ts';
import { cableTypeLabel, WALL_T } from '@electro/shared/constants.ts';
import { breakerById, breakerLabel, circuitColour, circuitLabel, circuitPanelId, rcdLabel, rcdOf } from '@electro/shared/circuits.ts';
import { frameOf, renderElevation, uOf, type Frame } from './elevation.ts';
import { deviceLabel, symbolKey } from '@electro/shared/frames.ts';
import { cableDevices, cableLength, deviceCables, deviceRoom, devPos, devRP, inPoly, isCeil, ptRP, roomName, sideRaw, wallById, wallLen, wallN, wallOff, wallPt, withReserve } from '@electro/shared/geometry.ts';
import { fmtDate } from './origin.ts';
import { renderPlan, type PlanScene } from './planSvg.ts';
import { el, num, text } from './svg.ts';
import { PRINT_INK as INK } from './theme.ts';
import { clamp, cm, fmt } from '@electro/shared/util.ts';
import { esc, swatch } from './util.ts';
import { circuitProtection, protectionVerdict, type CheckReport, type CircuitProtection } from '@electro/shared/validate.ts';

export type SectionId = 'cover' | 'plans' | 'board' | 'rooms' | 'circuits' | 'bom' | 'notes';

export interface SectionDef {
  id: SectionId;
  title: string;
  /** what is in it, as the dialog says */
  what: string;
  /** picked unless the user says otherwise; `notes` is picked when it has something in it */
  byDefault: boolean;
  /** false while the app cannot print it yet */
  ready: boolean;
}

/** The sections of §13 т. 2, in their order. */
export const PACKAGE_SECTIONS: readonly SectionDef[] = [
  { id: 'cover', title: 'Заглавен лист', what: 'съдържание, ключов план, Проект, Версия, дата и броят на стойностите за уточняване', byDefault: true, ready: true },
  { id: 'plans', title: 'Общи планове', what: 'план с трасетата и план с размери и височини, A3, М 1:50', byDefault: true, ready: true },
  { id: 'board', title: 'Табло', what: 'еднолинейна схема, а за всяко Табло Изгледът отпред на A3 в М 1:2 и легенда на A4', byDefault: true, ready: true },
  { id: 'rooms', title: 'Листове по Стаи', what: 'план на Стаята, четирите ѝ стени разгънати и таблица с устройствата', byDefault: true, ready: true },
  { id: 'circuits', title: 'Листове по Вериги', what: 'планът само с една Верига, Апаратът и ДТЗ, I_B ≤ I_n ≤ I_Z, устройствата и Кабелите с дължини', byDefault: false, ready: true },
  { id: 'bom', title: 'Количествена сметка', what: 'по Стаи, по Вериги или обща, с „Откъде идва количеството“', byDefault: true, ready: true },
  { id: 'notes', title: 'Отклонения, нерешени грешки и стойности за уточняване', what: 'Приетите отклонения и разрешените Отвори (обект, правило, източник, причина), нерешените Грешки и Нерешените стойности; номерата Н1 и Е1 са и на чертежите. Излиза само когато има какво, а с нерешени Грешки е задължителен', byDefault: false, ready: true },
];

/**
 * The sections picked when the dialog opens: the last one only when it has something in it, an Прието
 * отклонение, a разрешен Отвор, a нерешена Грешка or a Нерешена стойност.
 */
export function defaultSections(S: Project, checks: CheckReport): Set<SectionId> {
  const out = new Set(PACKAGE_SECTIONS.filter((s) => s.byDefault).map((s) => s.id));
  if (hasNotes(packageNotes(S, checks))) out.add('notes');
  return out;
}

export interface PackageInput {
  S: Project;
  /** the Проверки of `S`; an unresolved Грешка makes the package a draft (§13 т. 5) */
  checks: CheckReport;
  sections: ReadonlySet<SectionId>;
  /** the Версия it is printed from, as the title sheet names it (`versionText`) */
  version: string;
  /** the day of the print: 01.12.2026 */
  date: string;
  /** on a Вариант: „Вариант на „X“ (Версия …)“ */
  origin?: string;
  /** how many values are left unresolved (§11) */
  unresolved: number;
  /** the подредба of the еднолинейна схема, picked at the print (§13 т. 3); E when not given */
  sld?: SldLayout;
  /** the breakdown of the Количествена сметка, picked at the print (§13 т. 2, раздел 6); по Стаи when not given */
  bom?: BomBy;
}

/**
 * A Верига as the package prints it (§6 т. 6, §13 т. 2): what its sheet says about it
 * and which Cables are in it, read once from the model.
 */
export interface PrintCircuit {
  id: string;
  /** its номер and name: „Q1 Контакти Хол“ */
  name: string;
  /** the colour of the Верига on every sheet and on the Plan (`circuitColour`, §13 т. 4) */
  colour: string;
  /** the Апарат with the current protection it hangs on: „Q1 · автомат B16“ */
  breaker: string;
  /** the ДТЗ or RCBO that protects it; null when there is none */
  rcd: string | null;
  /** I_B ≤ I_n ≤ I_Z over the possibilities of its Нерешени стойности, with the verdict of „Проверки“ (§11) */
  protection: CircuitProtection;
  /** it has no Кабели, so no I_Z */
  noCables: boolean;
  /** a Кабел is on one Верига */
  cableIds: readonly string[];
}

/** The Вериги of the Project as the package prints them, in their order. */
export function printCircuits(S: Project, checks: CheckReport): PrintCircuit[] {
  return S.circuits.map((c) => {
    const b = breakerById(S, c.breakerId), rcd = rcdOf(S, c);
    return {
      id: c.id, name: circuitLabel(S, c), colour: circuitColour(S, c),
      breaker: b ? breakerLabel(b) : '—', rcd: rcd ? rcdLabel(S, rcd, circuitPanelId(S, c)) : null,
      protection: circuitProtection(S, checks, c), noCables: !S.cables.some((x) => x.circuitId === c.id),
      cableIds: S.cables.filter((x) => x.circuitId === c.id).map((x) => x.id),
    };
  });
}

/** The marks of the Проверки on the drawings of the Пакет, with the number of each in its badge (`packageMarks`). */
type Marks = NumberedMarks;
/** The input with the Вериги of its Project, its section „Отклонения…“ and the marks on its drawings read out, as the sheets use it. */
type Prepared = PackageInput & { circuits: readonly PrintCircuit[]; notes: PackageNotes; marks: Marks };

export interface Sheet {
  title: string;
  size: 'A3' | 'A4';
  /** „1:50“; absent on a sheet without a drawing to scale */
  scale?: string;
  /** what is on the sheet, without its frame and title block */
  html: string;
}

/** How the title sheet names a Версия: by its name, or as the state at the time the system kept it. */
export function versionText(v: VersionMeta): string {
  if (v.kind === 'named' && v.label) return `Версия „${v.label}“`;
  const t = new Date(v.createdAt).toLocaleTimeString('bg-BG', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `незапазено състояние от ${fmtDate(v.createdAt)} ${t}`;
}


/** Drawing units per metre at 1:50; at other scales they change with it, so the Plan's labels are ~3 mm on paper at any scale. */
const UNITS = 75;
/** Margin around the plan's extent, m. */
const PAD = 0.5;
/** The scales a plan may take, the first one that fits. */
const SCALES = [50, 100, 200];
/** The space for a plan on an A3 sheet beside its legend and above the title block, mm. */
const A3_BOX = { w: 315, h: 230 };
/** The key plan on the title sheet, mm. */
const KEY_BOX = { w: 170, h: 110 };
/** The space for the plan of a Верига, beside its wider margin with the tables, mm. */
const CIRCUIT_BOX = { w: 270, h: 230 };

interface Extent { x0: number; y0: number; x1: number; y1: number }

/** Everything drawn on the Plan: walls, Стаи, devices and Cable points. */
function extent(S: Project): Extent {
  const xs: number[] = [], ys: number[] = [];
  const add = (x: number, y: number) => { xs.push(x); ys.push(y); };
  for (const w of S.layout.walls) { add(w.x1, w.y1); add(w.x2, w.y2); }
  for (const r of S.layout.rooms) for (const [x, y] of r.pts) add(x, y);
  for (const d of S.devices) { const p = devRP(S, d); add(p.x, p.y); }
  for (const c of S.cables) for (const pt of c.points) { const p = ptRP(S, pt); add(p.x, p.y); }
  if (!xs.length) return { x0: 0, y0: 0, x1: 4, y1: 3 };
  return { x0: Math.min(...xs) - PAD, y0: Math.min(...ys) - PAD, x1: Math.max(...xs) + PAD, y1: Math.max(...ys) + PAD };
}

/** The first standard scale at which `e` fits in `box`. */
function planScale(e: Extent, box: { w: number; h: number }): number {
  const fits = (k: number) => (e.x1 - e.x0) * 1000 / k <= box.w && (e.y1 - e.y0) * 1000 / k <= box.h;
  return SCALES.find(fits) ?? SCALES[SCALES.length - 1]!;
}

interface PlanOptions { labels: boolean; dims: boolean; marks: Marks }

/** The Plan of `e` as an SVG drawn at 1:k on paper. */
function planSvg(S: Project, e: Extent, k: number, o: PlanOptions): string {
  const s = UNITS * 50 / k, W = (e.x1 - e.x0) * s, H = (e.y1 - e.y0) * s;
  const scene: PlanScene = {
    S, view: { s, ox: -e.x0 * s, oy: -e.y0 * s }, W, H, colors: INK,
    sel: null, draft: null, snap: null, showGrid: false, showLabels: o.labels, byFinger: true, draftColor: '',
    // the unresolved Грешки and the Приети отклонения, numbered: open Предупреждения are not printed (§13 т. 5)
    marks: o.marks.marks, markLabels: o.marks.labels,
  };
  const mm = (m: number) => num(m * 1000 / k);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm(e.x1 - e.x0)}mm" height="${mm(e.y1 - e.y0)}mm" viewBox="0 0 ${num(W)} ${num(H)}">${renderPlan(scene)}${o.dims ? dimensions(S, scene.view) : ''}</svg>`;
}

/**
 * Dimension chains for the wall devices: along each wall, on the side the
 * devices are on, from the start of the wall to each device and on to its end, in m.
 */
function dimensions(S: Project, view: PlanScene['view']): string {
  const out: string[] = [];
  const at = (x: number, y: number) => ({ x: view.ox + x * view.s, y: view.oy + y * view.s });
  for (const w of S.layout.walls) {
    const L = wallLen(w); if (L < 0.05) continue;
    for (const side of [1, -1]) {
      const us = S.devices.filter((d) => d.wallId === w.id && (d.side || 1) === side && d.t !== undefined).map((d) => d.t! * L).sort((a, b) => a - b);
      if (!us.length) continue;
      const n = wallN(w), off = side * ((w.th || 0.1) / 2 + 0.4);
      const P = (u: number) => { const p = wallPt(w, u / L); return at(p.x + n.x * off, p.y + n.y * off); };
      const a = P(0), b = P(L);
      out.push(el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: INK.muted, 'stroke-width': 1 }));
      const ticks = [0, ...us, L];
      const ang = Math.atan2(b.y - a.y, b.x - a.x); let ra = ang * 180 / Math.PI; if (ra > 90 || ra < -90) ra += 180;
      const tick = 6;
      for (const u of ticks) {
        const p = P(u), dx = Math.cos(ang + Math.PI / 4) * tick, dy = Math.sin(ang + Math.PI / 4) * tick;
        out.push(el('line', { x1: p.x - dx, y1: p.y - dy, x2: p.x + dx, y2: p.y + dy, stroke: INK.fg, 'stroke-width': 1.5 }));
      }
      for (let i = 1; i < ticks.length; i++) {
        const len = ticks[i]! - ticks[i - 1]!; if (len < 0.05) continue;
        const p = P((ticks[i]! + ticks[i - 1]!) / 2);
        out.push(text(p.x, p.y - 3, fmt(len), { fill: INK.fg, size: 10, family: INK.mono, align: 'center', base: 'bottom', transform: `rotate(${num(ra)} ${num(p.x)} ${num(p.y)})` }));
      }
    }
  }
  return out.join('');
}

/** The symbol of device `d` as the Plan draws it, for the legend: on its own, at the origin. */
function symbol(d: Device): string {
  const S = emptyProject();
  S.devices.push({ ...d, id: 'd', name: '', wallId: null, t: undefined, side: undefined, x: 0, y: 0, z: null });
  const W = 60, H = 40;
  // drawn large, the symbol as the Plan draws it when zoomed in
  const plan = renderPlan({ S, view: { s: 150, ox: W / 2, oy: H / 2 }, W, H, colors: INK, sel: null, draft: null, snap: null, showGrid: false, showLabels: false, byFinger: true, draftColor: '' });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="9mm" height="6mm" viewBox="0 0 ${W} ${H}">${plan}</svg>`;
}

/** A line of the legend, as the Plan draws the run: plain on a wall, `7 5` on the ceiling, dotted `2 4` in the floor. */
function line(dash: '' | '7 5' | '2 4', colour = INK.fg): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="9mm" height="3mm" viewBox="0 0 34 12"><line x1="0" y1="6" x2="34" y2="6" stroke="${colour}" stroke-width="2.2"${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`;
}
/** Some Cable of the Project runs in the floor: only then the legend and the note speak of it. */
const inFloor = (S: Project) => S.cables.some((c) => c.points.some((p) => p.kind === 'floor'));

/**
 * The legend in the margin of a plan: the symbols, the lines and the Cables by type and colour.
 * With Вериги the colour is theirs: the Cables are by type only and the Вериги by colour.
 */
function legend(S: Project, marks: Marks, circuits: readonly PrintCircuit[]): string {
  // one row per symbol: a Рамка per the Модули it holds
  const kinds = [...new Map(S.devices.map((d) => [symbolKey(d), d])).values()];
  const byCircuit = circuits.length > 0;
  const cables = [...new Map(S.cables.map((c) => [byCircuit ? cableTypeLabel(c) : `${cableTypeLabel(c)} ${c.color}`, c])).values()];
  const row = (sym: string, label: string) => `<div class="legend-row">${sym}<span>${esc(label)}</span></div>`;
  return `<div class="legend">
    ${kinds.length ? `<div class="cap">Символи</div>${kinds.map((d) => row(symbol(d), deviceLabel(d))).join('')}` : ''}
    <div class="cap">Линии</div>${row(line(''), 'Кабел по стена')}${row(line('7 5'), 'Кабел по таван')}${inFloor(S) ? row(line('2 4'), 'Кабел в пода') : ''}
    ${cables.length ? `<div class="cap">Кабели</div>${cables.map((c) => row(line('', byCircuit ? INK.fg : c.color || INK.fg), cableTypeLabel(c))).join('')}` : ''}
    ${byCircuit ? `<div class="cap">Вериги</div>${circuits.map((v) => row(line('', v.colour), v.name)).join('')}` : ''}
    ${markLegend(marks, row)}
  </div>`;
}

/** The rows of the legend for the numbered marks: Е1 when some object has a нерешена Грешка, Н1 when one has an отклонение. */
function markLegend({ marks, labels }: Marks, row: (sym: string, label: string) => string): string {
  const nos = [...labels.values()].join(', ');
  const g = nos.includes('Е'), o = nos.includes('Н');
  if (!marks.size) return '';
  return `<div class="cap">Маркери</div>${g ? row('<span class="mark-g">Е1</span>', 'Нерешена Грешка') : ''}${o ? row('<span class="mark-o">Н1</span>', 'Прието отклонение или разрешен Отвор') : ''}`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const unresolvedText = (n: number) => plural(n, 'стойност за уточняване', 'стойности за уточняване');
export const errorsText = (n: number) => plural(n, 'нерешена грешка', 'нерешени грешки');

function plans(inp: Prepared): Sheet[] {
  const { S, marks, circuits } = inp;
  const e = extent(S), k = planScale(e, A3_BOX), scale = `1:${k}`;
  const sheet = (title: string, dims: boolean, note: string): Sheet => ({
    title, size: 'A3', scale,
    html: `<h2>${esc(title)} <span class="scale">М ${scale}</span></h2>
      <div class="plan-row"><div class="drawing">${planSvg(S, e, k, { labels: true, dims, marks })}</div>
      <div class="margin">${note ? `<p class="note">${esc(note)}</p>` : ''}${legend(S, marks, circuits)}</div></div>`,
  });
  return [
    sheet('План с трасетата', false, `Кабелите по стена са с плътна линия, а по таван с пунктир${inFloor(S) ? ', в пода с точки' : ''}. Цветът е на ${circuits.length ? 'Веригата' : 'Кабела'}.`),
    sheet('План с размери и височини', true, 'Размерите са в m по стената, от началото ѝ до оста на устройството. Височините са от готов под.'),
  ];
}

/** A wall of a Стая as its sheet unfolds it: the face that looks into the Стая and the stretch of it along the Стая, u0..u1 on that face, m. */
export interface RoomWall { f: Frame; u0: number; u1: number }

/** How far a side of a Стая may lie from the face of its wall, m: Sweet Home 3D draws a Стая on the faces, by hand it is often on the axes. */
const ROOM_WALL_TOL = 0.06;
/** The shortest stretch of a wall along a Стая that is unfolded, m. */
const ROOM_WALL_MIN = 0.1;

/**
 * The walls of Стая `r`, in the order of its sides: each wall a side of the Стая lies
 * along, on the face towards the Стая, and only the stretch of it along that side.
 */
export function roomWalls(S: Project, r: Room): RoomWall[] {
  const out: RoomWall[] = [];
  r.pts.forEach(([ax, ay], i) => {
    const [bx, by] = r.pts[(i + 1) % r.pts.length]!;
    for (const w of S.layout.walls) {
      const L = wallLen(w), near = (w.th || WALL_T) / 2 + ROOM_WALL_TOL;
      if (L < ROOM_WALL_MIN || Math.abs(sideRaw(w, ax, ay)) > near || Math.abs(sideRaw(w, bx, by)) > near) continue;
      const along = (x: number, y: number) => ((x - w.x1) * (w.x2 - w.x1) + (y - w.y1) * (w.y2 - w.y1)) / (L * L);
      const ta = along(ax, ay), tb = along(bx, by);
      const t0 = clamp(Math.min(ta, tb), 0, 1), t1 = clamp(Math.max(ta, tb), 0, 1);
      if ((t1 - t0) * L < ROOM_WALL_MIN) continue;
      const probe = wallOff(w, (t0 + t1) / 2, 1, ROOM_WALL_TOL);
      const f = frameOf(S, w.id, inPoly(r.pts, probe.x, probe.y) ? 1 : -1)!;
      const [u0, u1] = [uOf(f, t0), uOf(f, t1)].sort((a, b) => a - b) as [number, number];
      // a side split in two by a point on it is still one stretch of the wall; stretches apart (a U around a wall) stay two
      const same = out.find((o) => o.f.wall.id === w.id && o.f.side === f.side && u0 <= o.u1 + ROOM_WALL_TOL && u1 >= o.u0 - ROOM_WALL_TOL);
      if (same) { same.u0 = Math.min(same.u0, u0); same.u1 = Math.max(same.u1, u1); } else out.push({ f, u0, u1 });
    }
  });
  return out;
}

/** The room under the floor line of an unfolded wall for the names and heights of the devices by it, mm on paper. */
const ELEV_FOOT = 4;
/** The space for the unfolded walls on a sheet per Стая, clear of the title block, mm, and the gap between them and the caption over each. */
const ELEV_BOX = { w: 240, h: 215 }, ELEV_GAP = 6, ELEV_CAP = 6;
/** The space for the plan of a Стая, mm. */
const ROOM_PLAN_BOX = { w: 135, h: 110 };

/** The unfolded walls fit `ELEV_BOX` at 1:k, laid out in rows from left to right. */
function elevationsFit(walls: RoomWall[], k: number): boolean {
  let x = 0, y = 0, rowH = 0;
  for (const { f, u0, u1 } of walls) {
    const w = (u1 - u0) * 1000 / k, h = f.H * 1000 / k + ELEV_FOOT + ELEV_CAP;
    if (w > ELEV_BOX.w) return false;
    if (x && x + w > ELEV_BOX.w) { y += rowH + ELEV_GAP; x = 0; rowH = 0; }
    x += w + ELEV_GAP; rowH = Math.max(rowH, h);
  }
  return y + rowH <= ELEV_BOX.h;
}

/** The stretch u0..u1 of a face unfolded at 1:k on paper, with the belts of the Project's profile. */
function elevationSvg(S: Project, { f, u0, u1 }: RoomWall, k: number, marks: Marks): string {
  const s = UNITS * 50 / k, foot = ELEV_FOOT * k / 1000 * s;
  const W = (u1 - u0) * s, H = f.H * s + foot;
  const body = renderElevation({
    S, wallId: f.wall.id, side: f.side, view: { s, ox: -u0 * s, oy: 0 }, W, H, colors: INK,
    sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: true, draftColor: '',
    marks: marks.marks, markLabels: marks.labels, belts: true, measures: false,
  });
  const edge = el('rect', { width: W, height: f.H * s, fill: 'none', stroke: INK.wall, 'stroke-width': 2 });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${num((u1 - u0) * 1000 / k)}mm" height="${num(f.H * 1000 / k + ELEV_FOOT)}mm" viewBox="0 0 ${num(W)} ${num(H)}">${body}${edge}</svg>`;
}


/**
 * The devices of a Стая or a Верига as its sheet lists them: where each is, how high and
 * which Cables reach it; with Вериги, also the Вериги of those Cables (§6 т. 3).
 */
function devicesTable(S: Project, devices: Device[], circuits: readonly PrintCircuit[]): string {
  const rows = devices.map((d) => {
    const w = d.wallId ? wallById(S, d.wallId) : undefined;
    const z = devPos(S, d).z, cables = deviceCables(S, d);
    const names = cables.map((c) => `<span class="nobr">${swatch(c.color)}${esc(c.name)}</span>`).join(' ');
    const circuitNames = circuits.filter((v) => cables.some((c) => v.cableIds.includes(c.id))).map((v) => esc(v.name)).join(', ');
    return `<tr><td>${esc(d.name)}</td><td>${esc(deviceLabel(d))}</td><td>${w ? `стена ${esc(w.name)}` : isCeil(S, z) ? 'таван' : 'под'}</td><td>${isCeil(S, z) ? 'таван' : `${cm(z)} см`}</td><td>${names || '—'}</td>${circuits.length ? `<td>${circuitNames || '—'}</td>` : ''}</tr>`;
  }).join('');
  const cols = circuits.length ? 6 : 5;
  return `<table class="devices"><tr><th>Устройство</th><th>Вид</th><th>Място</th><th>Височина</th><th>Кабели</th>${circuits.length ? '<th>Верига</th>' : ''}</tr>${rows || `<tr><td colspan="${cols}" class="muted">Няма устройства</td></tr>`}</table>`;
}

/** One A3 sheet per Стая (§13 т. 2, раздел 4): its plan, its walls unfolded with the belts and the table of its devices. */
function roomSheets(inp: Prepared): Sheet[] {
  const { S, marks } = inp;
  return S.layout.rooms.map((r) => {
    const walls = roomWalls(S, r);
    const xs = r.pts.map((p) => p[0]), ys = r.pts.map((p) => p[1]);
    const e: Extent = xs.length ? { x0: Math.min(...xs) - PAD, y0: Math.min(...ys) - PAD, x1: Math.max(...xs) + PAD, y1: Math.max(...ys) + PAD } : extent(S);
    // the walls at 1:50 when they fit, even when a large Стая takes its plan to 1:100
    const k = SCALES.find((x) => elevationsFit(walls, x)) ?? SCALES[SCALES.length - 1]!, kPlan = planScale(e, ROOM_PLAN_BOX);
    const scale = kPlan === k ? `1:${k}` : `1:${k}, план 1:${kPlan}`;
    const title = r.name.trim() ? `Стая ${r.name.trim()}` : roomName(S, r);
    const devices = S.devices.filter((d) => deviceRoom(S, d) === r);
    const elevs = walls.map((rw) => `<div class="elev"><div class="cap"><b>${esc(rw.f.wall.name)} · ${fmt(rw.u1 - rw.u0)} м</b></div>${elevationSvg(S, rw, k, marks)}</div>`).join('');
    return {
      title, size: 'A3', scale,
      html: `<h2>${esc(title)} <span class="scale">М ${scale}</span></h2>
        <div class="room-row"><div class="room-left"><div class="room-plan">${planSvg(S, e, kPlan, { labels: true, dims: false, marks })}</div>${devicesTable(S, devices, inp.circuits)}</div>
        <div class="elevs">${elevs || '<p class="note">Стаята не лежи по стени: няма какво да се разгъне.</p>'}</div></div>`,
    };
  });
}

/**
 * One A3 sheet per Верига (§13 т. 2, раздел 5): the plan with only its Cables and their
 * devices, at the scale of the general plans; in the margin its Апарат and ДТЗ,
 * I_B ≤ I_n ≤ I_Z, its devices and its Cables with their lengths.
 */
/** I_B ≤ I_n ≤ I_Z on the sheet of a Верига: the currents and the verdict of „Проверки“, a Нерешена стойност in yellow (§11). */
function verdictHtml(p: CircuitProtection): string {
  const cls = p.verdict === 'ok' ? 'ok' : p.verdict === 'bad' || p.verdict === 'accepted' ? 'bad' : 'unresolved';
  const words = p.verdict === 'bad' ? '✗ не е изпълнено' : p.verdict === 'accepted' ? '✗ не е изпълнено, прието отклонение' : protectionVerdict(p);
  return `${esc(p.text)} <span class="${cls}">${esc(words)}</span>`;
}

function circuitSheets(inp: Prepared): Sheet[] {
  const { S, marks } = inp;
  const e = extent(S), k = planScale(e, CIRCUIT_BOX), scale = `1:${k}`;
  return inp.circuits.map((v) => {
    const cables = S.cables.filter((c) => v.cableIds.includes(c.id));
    const devices = [...new Set(cables.flatMap((c) => cableDevices(S, c)))];
    // the Project with only this Верига in it
    const circuitProject: Project = { ...S, cables, devices };
    const title = `Верига ${v.name}`;
    const cableRows = cables.map((c) => {
      const L = cableLength(S, c);
      return `<tr><td>${swatch(c.color)}${esc(c.name)}</td><td>${esc(cableTypeLabel(c))}</td><td>${fmt(L.value)} м</td><td>${fmt(withReserve(S, L).value)} м</td></tr>`;
    }).join('');
    return {
      title, size: 'A3', scale,
      html: `<h2>${swatch(v.colour)}${esc(title)} <span class="scale">М ${scale}</span></h2>
        <div class="plan-row circuit"><div class="drawing">${planSvg(circuitProject, e, k, { labels: true, dims: false, marks })}</div>
        <div class="margin">
          <dl class="prov"><dt>Апарат</dt><dd>${esc(v.breaker)}</dd><dt>ДТЗ</dt><dd>${v.rcd ? esc(v.rcd) : 'няма'}</dd>
            <dt>I_B ≤ I_n ≤ I_Z</dt><dd>${verdictHtml(v.protection)}${v.noCables ? '<br><span class="muted small">I_Z: Веригата няма Кабели</span>' : ''}</dd></dl>
          <h3>Устройства</h3>${devicesTable(circuitProject, devices, [])}
          <h3>Кабели</h3><table class="cables"><tr><th>Кабел</th><th>Тип</th><th>L</th><th>Lз</th></tr>${cableRows || '<tr><td colspan="4" class="muted">Няма Кабели</td></tr>'}</table>
          <p class="note">L е по Трасето, а Lз е със запаса за кабел и гофре.</p>
        </div></div>`,
    };
  });
}

/** The package in the colour of the Вериги: a Cable in a Верига takes its colour on every sheet (§13 т. 4). */
function inCircuitColours(inp: Prepared): Prepared {
  const colour = new Map<string, string>();
  for (const v of inp.circuits) for (const id of v.cableIds) colour.set(id, v.colour);
  if (!colour.size) return inp;
  return { ...inp, S: { ...inp.S, cables: inp.S.cables.map((c) => (colour.has(c.id) ? { ...c, color: colour.get(c.id)! } : c)) } };
}

function cover(inp: Prepared, toc: Sheet[]): Sheet {
  const { S } = inp;
  // as large as fits, not to a scale
  const e = extent(S), k = Math.max((e.x1 - e.x0) * 1000 / KEY_BOX.w, (e.y1 - e.y0) * 1000 / KEY_BOX.h);
  const key = S.layout.walls.length ? `<h3>Ключов план</h3>${planSvg(S, e, k, { labels: false, dims: false, marks: inp.marks })}` : '';
  return {
    title: 'Заглавен лист', size: 'A4',
    html: `<div class="cover">
      <div class="muted big">Пакет за изпълнение</div>
      <h1>${esc(S.name)}</h1>
      <div class="big">Част Електро · силнотокова инсталация</div>
      <dl class="prov"><dt>Проект</dt><dd>${esc(S.name)}</dd><dt>Версия</dt><dd>${esc(inp.version)}</dd>${inp.origin ? `<dt>Произход</dt><dd>${esc(inp.origin)}</dd>` : ''}<dt>Дата</dt><dd>${esc(inp.date)}</dd></dl>
      <p><span class="unresolved">${unresolvedText(inp.unresolved)}</span> <span class="muted small">Нерешените стойности са в жълто.</span></p>
      <h3>Съдържание</h3>
      <ol class="toc">${toc.map((s, i) => `<li><span>${esc(s.title)}</span><span class="muted">лист ${i + 1}</span></li>`).join('')}</ol>
      ${key}
    </div>`,
  };
}

/** The sheets of the package, in order. With unresolved Грешки they are listed even when the last section is not picked (§13 т. 5). */
export function packageSheets(given: PackageInput): Sheet[] {
  const on = (id: SectionId) => given.sections.has(id);
  const notes = packageNotes(given.S, given.checks);
  const inp = inCircuitColours({ ...given, circuits: printCircuits(given.S, given.checks), notes, marks: packageMarks(notes, on('notes')) });
  const body: Sheet[] = [];
  if (on('plans')) body.push(...plans(inp));
  if (on('board')) body.push(...boardSheets(inp.S, inp.checks, inp.sld ?? 'E', inp.marks));
  if (on('rooms')) body.push(...roomSheets(inp));
  if (on('circuits')) body.push(...circuitSheets(inp));
  if (on('bom')) body.push(...bomSheets(inp.S, inp.bom ?? 'room'));
  body.push(...notesSheets(inp.notes, on('notes')));
  if (!on('cover')) return body;
  const placeholder: Sheet = { title: 'Заглавен лист', size: 'A4', html: '' };
  return [cover(inp, [placeholder, ...body]), ...body];
}

/** The package as HTML: every sheet in its frame, with the title block and, on a draft, the watermark and the banner. */
export function renderPackage(inp: PackageInput): string {
  const sheets = packageSheets(inp), n = inp.checks.errors.length;
  const draft = n ? `<div class="draft-mark">ЧЕРНОВА</div><div class="draft-banner">ЧЕРНОВА: ${errorsText(n)}</div>` : '';
  return sheets.map((s, i) => `<section class="sheet ${s.size.toLowerCase()}"><div class="frame"></div><div class="content">${s.html}</div>${draft}
    <div class="stamp"><div class="k">Обект</div><div class="v wide">${esc(inp.S.name)}</div>
      <div class="k">Част</div><div class="v wide">Електро</div>
      <div class="k">Чертеж</div><div class="v wide b">${esc(s.title)}</div>
      <div class="k">Мащаб</div><div class="v">${s.scale ?? '—'}</div><div class="k">Лист</div><div class="v">${i + 1}/${sheets.length}</div>
      <div class="k">Версия</div><div class="v wide">${esc(inp.version)}</div>
      <div class="k">Дата</div><div class="v wide">${esc(inp.date)}</div></div></section>`).join('');
}
