// Пакет за изпълнение (spec #27, §13): the sheets of the package as HTML + SVG,
// A3 landscape for the drawings and A4 portrait for the rest, which the print
// view puts on named pages and prints with `window.print()` into one PDF. A pure
// function of the Project, its Проверки, the sections picked and where it was
// printed from; the dialog and the print are in `packageDialog.ts`.
//
// This is the base (#59): the title sheet, the general plans and the title block
// on every sheet, and the draft with its section „Нерешени грешки“. The other
// sections of §13 т. 2 are listed so the dialog can show them, but print nothing yet.
import { emptyProject, type Device, type Project } from '@electro/shared';
import type { VersionMeta } from './api.ts';
import { CABLE_TYPES } from './constants.ts';
import { deviceLabel, symbolKey } from './frames.ts';
import { devRP, ptRP, wallLen, wallN, wallPt } from './geometry.ts';
import { sourceText } from './guide/build.ts';
import { fmtDate } from './origin.ts';
import { renderPlan, type PlanScene } from './planSvg.ts';
import { el, num, text } from './svg.ts';
import type { C } from './theme.ts';
import { esc, fmt } from './util.ts';
import { checkMarks, type CheckReport } from './validate.ts';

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
  { id: 'board', title: 'Табло', what: 'еднолинейна схема и Изглед отпред на всяко Табло', byDefault: true, ready: false },
  { id: 'rooms', title: 'Листове по Стаи', what: 'план на Стаята, четирите ѝ стени разгънати и таблица с устройствата', byDefault: true, ready: false },
  { id: 'circuits', title: 'Листове по Вериги', what: 'планът само с една Верига, Апаратът, устройствата и Кабелите с дължини', byDefault: false, ready: false },
  { id: 'bom', title: 'Количествена сметка', what: 'по Стаи, по Вериги или обща, с „Откъде идва количеството“', byDefault: true, ready: false },
  { id: 'notes', title: 'Отклонения, нерешени грешки и стойности за уточняване', what: 'нерешените Грешки; с тях Пакетът е чернова и разделът е задължителен', byDefault: false, ready: true },
];

/**
 * The sections picked when the dialog opens: the last one only when it has
 * something in it. Today that is the unresolved Грешки and values; the Приети
 * отклонения join them with the rest of the section (#62).
 */
export function defaultSections(checks: CheckReport, unresolved = 0): Set<SectionId> {
  const out = new Set(PACKAGE_SECTIONS.filter((s) => s.byDefault).map((s) => s.id));
  if (checks.errors.length || unresolved) out.add('notes');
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
}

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

/** The colours of the print: black on white, the Cables in their own colour. */
const INK: typeof C = {
  paper: '#ffffff', gm: 'none', gM: 'none', fg: '#111111', muted: '#666666', wall: '#222222', wall3: '#dddddd',
  acc: '#111111', dev: '#ffffff', floor: '#f2f2f2', bad: '#c62828', warn: '#c9741c',
  font: '"Noto Sans",sans-serif', mono: '"Noto Sans",sans-serif',
};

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

interface PlanOptions { labels: boolean; dims: boolean; checks: CheckReport }

/** The Plan of `e` as an SVG drawn at 1:k on paper. */
function planSvg(S: Project, e: Extent, k: number, o: PlanOptions): string {
  const s = UNITS * 50 / k, W = (e.x1 - e.x0) * s, H = (e.y1 - e.y0) * s;
  const scene: PlanScene = {
    S, view: { s, ox: -e.x0 * s, oy: -e.y0 * s }, W, H, colors: INK,
    sel: null, draft: null, snap: null, showGrid: false, showLabels: o.labels, isTouchOnly: true, draftColor: '',
    // only the unresolved Грешки: open Предупреждения are not printed (§13 т. 5)
    marks: checkMarks(o.checks, null, false),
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
  const plan = renderPlan({ S, view: { s: 150, ox: W / 2, oy: H / 2 }, W, H, colors: INK, sel: null, draft: null, snap: null, showGrid: false, showLabels: false, isTouchOnly: true, draftColor: '' });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="9mm" height="6mm" viewBox="0 0 ${W} ${H}">${plan}</svg>`;
}

/** A line of the legend, as the Plan draws the run: plain on a wall, `7 5` on the ceiling, dotted `2 4` in the floor. */
function line(dash: '' | '7 5' | '2 4', colour = INK.fg): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="9mm" height="3mm" viewBox="0 0 34 12"><line x1="0" y1="6" x2="34" y2="6" stroke="${colour}" stroke-width="2.2"${dash ? ` stroke-dasharray="${dash}"` : ''}/></svg>`;
}
/** Some Cable of the Project runs in the floor: only then the legend and the note speak of it. */
const inFloor = (S: Project) => S.cables.some((c) => c.points.some((p) => p.kind === 'floor'));

/** The legend in the margin of a plan: the symbols, the lines and the Cables by type and colour. */
function legend(S: Project, checks: CheckReport): string {
  // one row per symbol: a Рамка per the Модули it holds
  const kinds = [...new Map(S.devices.map((d) => [symbolKey(d), d])).values()];
  const cables = [...new Map(S.cables.map((c) => [`${c.type} ${c.color}`, c])).values()];
  const typeLabel = (id: string) => CABLE_TYPES.find((t) => t.id === id)?.label ?? id;
  const row = (sym: string, label: string) => `<div class="legend-row">${sym}<span>${esc(label)}</span></div>`;
  return `<div class="legend">
    ${kinds.length ? `<div class="cap">Символи</div>${kinds.map((d) => row(symbol(d), deviceLabel(d))).join('')}` : ''}
    <div class="cap">Линии</div>${row(line(''), 'Кабел по стена')}${row(line('7 5'), 'Кабел по таван')}${inFloor(S) ? row(line('2 4'), 'Кабел в пода') : ''}
    ${cables.length ? `<div class="cap">Кабели</div>${cables.map((c) => row(line('', c.color || INK.fg), typeLabel(c.type))).join('')}` : ''}
    ${checks.errors.length ? `<div class="cap">Маркери</div>${row('<span class="mark-g">!</span>', 'Нерешена Грешка')}` : ''}
  </div>`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const unresolvedText = (n: number) => plural(n, 'стойност за уточняване', 'стойности за уточняване');
export const errorsText = (n: number) => plural(n, 'нерешена грешка', 'нерешени грешки');

function plans(inp: PackageInput): Sheet[] {
  const { S, checks } = inp;
  const e = extent(S), k = planScale(e, A3_BOX), scale = `1:${k}`;
  const sheet = (title: string, dims: boolean, note: string): Sheet => ({
    title, size: 'A3', scale,
    html: `<h2>${esc(title)} <span class="scale">М ${scale}</span></h2>
      <div class="plan-row"><div class="drawing">${planSvg(S, e, k, { labels: true, dims, checks })}</div>
      <div class="margin">${note ? `<p class="note">${esc(note)}</p>` : ''}${legend(S, checks)}</div></div>`,
  });
  return [
    sheet('План с трасетата', false, `Кабелите по стена са с плътна линия, а по таван с пунктир${inFloor(S) ? ', в пода с точки' : ''}. Цветът е на Кабела.`),
    sheet('План с размери и височини', true, 'Размерите са в m по стената, от началото ѝ до оста на устройството. Височините са от готов под.'),
  ];
}

function errorsSheet(inp: PackageInput): Sheet {
  const rows = inp.checks.errors.map((r, i) => `<tr><td><span class="mark-g">Г${i + 1}</span></td><td>${esc(r.name)}</td><td>${esc(r.check.id)} · ${esc(r.check.title)}</td><td>${esc(sourceText(r.check.source))}</td></tr>`).join('');
  return {
    title: 'Нерешени грешки', size: 'A4',
    html: `<h2>Нерешени грешки</h2>
      <p class="note">Докато ги има, Пакетът е чернова. Отворените Предупреждения не се печатат.</p>
      <table><tr><th>№</th><th>Обект</th><th>Проверка</th><th>Източник</th></tr>${rows}</table>`,
  };
}

function cover(inp: PackageInput, toc: Sheet[]): Sheet {
  const { S } = inp;
  // as large as fits, not to a scale
  const e = extent(S), k = Math.max((e.x1 - e.x0) * 1000 / KEY_BOX.w, (e.y1 - e.y0) * 1000 / KEY_BOX.h);
  const key = S.layout.walls.length ? `<h3>Ключов план</h3>${planSvg(S, e, k, { labels: false, dims: false, checks: inp.checks })}` : '';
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

/** The sheets of the package, in order. With unresolved Грешки „Нерешени грешки“ is always there (§13 т. 5). */
export function packageSheets(inp: PackageInput): Sheet[] {
  const on = (id: SectionId) => inp.sections.has(id);
  const body: Sheet[] = [];
  if (on('plans')) body.push(...plans(inp));
  if (inp.checks.errors.length) body.push(errorsSheet(inp));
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
