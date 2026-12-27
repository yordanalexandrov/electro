// Пакет за изпълнение, раздел „Табло“ (spec #27, §13 т. 2–3): for every Табло its еднолинейна схема, in the
// подредба picked at the print, its Изглед отпред on A3 at М 1:2 and a legend on A4. A pure function of the
// Project and its Проверки; `package.ts` puts the sheets in the package.
//
// The еднолинейна схема comes in two подредби (§13 т. 3):
// - E · Колони: a column per Верига with only short values under it, the names in a table of their own;
// - D · Обзор + дърво: a sheet with a box per ДТЗ, then a tree with a row per Верига and all its values.
// When it does not fit, it goes on to the next sheet, and the group of a ДТЗ is not split between sheets.
import { BREAKER_KINDS_BG, breakerUnresolved as unresolvedOf, enclosureText, mm2, num, OVERCURRENT_KINDS, unresolvedOr, type Breaker, type Cable, type Circuit, type Project } from '@electro/shared';
import { boardTree } from '@electro/shared/boards.ts';
import { breakerLabel, circuitColour, circuitIB, circuitLabel, circuitName, circuitOfBreaker, consumers, CIRCUIT_KINDS, circuitKind, fedPanels, feedOf, panelIB, rcdInPanel } from '@electro/shared/circuits.ts';
import { frontLayout, frontScene, placesIn, type Panel } from '@electro/shared/front.ts';
import { renderFront } from './frontSvg.ts';
import type { Sheet } from './package.ts';
import { circuitIZ } from '@electro/shared/rating.ts';
import { PRINT_INK, PRINT_OK, UNRESOLVED_YELLOW } from './theme.ts';
import { derivedOver, unresolvedReach, unresolvedValues, type UnresolvedField } from '@electro/shared/unresolved.ts';
import { num as attr } from '@electro/shared/svg.ts';
import { esc, swatch } from './util.ts';
import { checkMarks, circuitProtection, type CheckMark, type CheckReport } from '@electro/shared/validate.ts';

/** The подредба of the еднолинейна схема (§13 т. 3), picked at the print. */
export type SldLayout = 'E' | 'D';
export const SLD_LAYOUTS: readonly { id: SldLayout; title: string; what: string }[] = [
  { id: 'E', title: 'E · Колони', what: 'колона за всяка Верига с кратки стойности, имената в отделна таблица' },
  { id: 'D', title: 'D · Обзор + дърво', what: 'обзор с кутия за всяка ДТЗ, после дърво с ред за всяка Верига' },
];

/** A value of the схема, and how it is marked: a Нерешена стойност in yellow (§11), the verdict of I_B ≤ I_n ≤ I_Z in green or red. */
interface Cell { text: string; tone?: 'ok' | 'bad' | 'unresolved' }

/** A Верига on the схема: an автомат or RCBO and the Верига on it; „резерва“ for an автомат without one. */
interface SldColumn {
  /** the номер of the Верига, the name of its Апарат: Q1 */
  number: string;
  name: string;
  /** its Вид, or what else the names table says of it */
  note: string;
  /** null for a резерва */
  colour: string | null;
  /** an RCBO, drawn with its ДТЗ part */
  rcbo: boolean;
  /** the ДТЗ above it, by name: F1; „—“ for none */
  rcd: string;
  ap: Cell; cable: Cell; P: Cell; IB: Cell; IZ: Cell; check: Cell;
}

/** A group of the схема: a ДТЗ with the Вериги under it, or one автомат or RCBO straight on the главен прекъсвач. */
interface SldBlock {
  rcd: Breaker | null;
  /** the ДТЗ as the схема names it: „F1 · ДТЗ 40 A / 30 mA A“ */
  title: Cell;
  cols: SldColumn[];
  /** the rest of a group too large for one sheet, the only case a group is split */
  cont?: boolean;
}

/** What is above the groups: the захранване, the главен прекъсвач and the SPD. */
interface SldHead { supply: string; main: Cell | null; spd: string | null }

/** The ink of a value by its tone: a Проверка in green or red; a Нерешена стойност stays black, on its yellow (see `cellTxt`). */
const TONE: Record<NonNullable<Cell['tone']>, string> = { ok: PRINT_OK, bad: PRINT_INK.bad, unresolved: PRINT_INK.fg };
/** The lines and the text of the схема. */
const INK = PRINT_INK.fg, GREY = PRINT_INK.muted;

/** The rating of an Апарат without its name and kind: „B16“, „B10 | B16“, „40 A / 30 mA A“. */
const rating = (b: Breaker): string => breakerLabel({ ...b, name: '' }).slice(BREAKER_KINDS_BG[b.kind].length).trim();
/** A Кабел in a column: „СВТ 3×2,5“, a Нерешена стойност as its possibilities. */
const cableShort = (c: Cable): string => {
  const sq = (v: number) => mm2(v).replace(' mm²', '');
  return `${c.kind} ${unresolvedOr(c.unresolved?.cores, c.cores, String)}×${unresolvedOr(c.unresolved?.section, c.section, sq)}`;
};
const breakerUnresolved = (b: Breaker) => !!unresolvedOf(b.kind, b.unresolved);

/** The fields of the Нерешени стойности that reach the Верига `c`. */
function unresolvedFields(S: Project, c: Circuit): Set<UnresolvedField> {
  return new Set(unresolvedValues(S).filter((v) => unresolvedReach(S, v).has(c.id)).map((v) => v.field));
}

const CHECK: Record<ReturnType<typeof circuitProtection>['verdict'], Cell> = {
  ok: { text: '✓', tone: 'ok' }, bad: { text: '✗', tone: 'bad' }, accepted: { text: '✗ прието', tone: 'bad' },
  partial: { text: '⚠', tone: 'unresolved' }, unchecked: { text: '?', tone: 'unresolved' },
};

function column(S: Project, checks: CheckReport, b: Breaker, rcd: Breaker | null): SldColumn {
  const c = circuitOfBreaker(S, b.id);
  const ap: Cell = { text: rating(b), tone: b.unresolved?.In || b.unresolved?.curve ? 'unresolved' : undefined };
  const base = { number: b.name || b.id, rcbo: b.kind === 'rcbo', rcd: rcd ? rcd.name || rcd.id : '—', ap };
  if (!c) {
    const none: Cell = { text: '—' };
    return { ...base, name: 'резерва', note: '', colour: null, cable: none, P: none, IB: none, IZ: none, check: none };
  }
  const fields = unresolvedFields(S, c), tone = (...f: UnresolvedField[]) => (f.some((x) => fields.has(x)) ? 'unresolved' as const : undefined);
  const cables = S.cables.filter((x) => x.circuitId === c.id);
  const power = () => ({ value: consumers(S, c).reduce((s, k) => s + k.power, 0), derivation: circuitIB(S, c).derivation });
  const kind = circuitKind(S, c).value, subs = fedPanels(S, c).map((d) => 'Табло ' + d.name);
  return {
    ...base, name: circuitName(S, c).value, colour: circuitColour(S, c),
    note: [kind ? CIRCUIT_KINDS[kind] : '', subs.length ? `захранва ${subs.join(', ')}` : ''].filter(Boolean).join('; '),
    cable: { text: [...new Set(cables.map(cableShort))].join(', ') || '—', tone: tone('section', 'cores') },
    P: { text: derivedOver(S, c.id, ['power'], power, (v) => num(v, 0)).text, tone: tone('power') },
    IB: { text: derivedOver(S, c.id, ['power'], () => circuitIB(S, c), (v) => num(v)).text, tone: tone('power') },
    IZ: cables.length ? { text: derivedOver(S, c.id, ['section'], () => circuitIZ(S, c)!, (v) => num(v, 1)).text, tone: tone('section', 'cores') } : { text: '—' },
    check: CHECK[circuitProtection(S, checks, c).verdict],
  };
}

/** The groups of the Табло in the order of its tree: each ДТЗ with the автомати and RCBO under it, then those on their own. */
function sldBlocks(S: Project, checks: CheckReport, panelId: string): SldBlock[] {
  const blocks = new Map<string, SldBlock>();
  for (const row of boardTree(S, panelId)) {
    if (row.kind !== 'breaker' || !OVERCURRENT_KINDS.includes(row.breaker.kind)) continue;
    const b = row.breaker, rcd = rcdInPanel(S, b) ?? null, key = rcd?.id ?? b.id;
    if (!blocks.has(key)) {
      const title: Cell = rcd ? { text: breakerLabel(rcd), tone: breakerUnresolved(rcd) ? 'unresolved' : undefined } : { text: breakerLabel(b), tone: breakerUnresolved(b) ? 'unresolved' : undefined };
      blocks.set(key, { rcd, title, cols: [] });
    }
    blocks.get(key)!.cols.push(column(S, checks, b, rcd));
  }
  return [...blocks.values()];
}

function sldHead(S: Project, panel: Panel): SldHead {
  const own = boardTree(S, panel.id).flatMap((r) => (r.kind === 'breaker' ? [r.breaker] : []));
  const mains = own.filter((b) => b.kind === 'main'), spds = own.filter((b) => b.kind === 'spd');
  const feed = feedOf(S, panel.id);
  return {
    supply: feed ? `от Верига ${circuitLabel(S, feed)}` : 'Захранване 230 V',
    main: mains.length ? { text: mains.map(breakerLabel).join(', '), tone: mains.some(breakerUnresolved) ? 'unresolved' : undefined } : null,
    spd: spds.length ? spds.map(breakerLabel).join(', ') : null,
  };
}

/**
 * The groups on sheets: as many whole groups on a sheet as `fits` it. A group is split only when it alone
 * does not fit on a sheet; its rest goes on the next one, marked `cont`.
 */
function pageBlocks(blocks: SldBlock[], fits: (page: SldBlock[]) => boolean): SldBlock[][] {
  const pages: SldBlock[][] = [];
  let page: SldBlock[] = [];
  const close = () => { if (page.length) pages.push(page); page = []; };
  for (const b of blocks) {
    if (fits([...page, b])) { page.push(b); continue; }
    close();
    if (fits([b])) { page.push(b); continue; }
    // too large for a sheet of its own: as many Вериги as fit on each
    let part: SldBlock = { ...b, cols: [] };
    for (const col of b.cols) {
      const more = { ...part, cols: [...part.cols, col] };
      if (part.cols.length && !fits([more])) { pages.push([part]); part = { ...b, cols: [col], cont: true }; } else part = more;
    }
    page = [part];
  }
  close();
  return pages;
}

// ---- drawing, in mm on paper ----

/** An SVG text in mm; squeezed into `max` mm when it would be wider. */
function txt(x: number, y: number, s: string, o: { size?: number; anchor?: 'start' | 'middle' | 'end'; bold?: boolean; fill?: string; max?: number; rotate?: boolean } = {}): string {
  const size = o.size ?? 2.5, wide = o.max !== undefined && s.length * size * 0.56 > o.max;
  const fit = wide ? ` textLength="${attr(o.max!)}" lengthAdjust="spacingAndGlyphs"` : '';
  const rot = o.rotate ? ` transform="rotate(-90 ${attr(x)} ${attr(y)})"` : '';
  return `<text x="${attr(x)}" y="${attr(y)}" font-size="${size}"${o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''}${o.bold ? ' font-weight="700"' : ''} fill="${o.fill ?? INK}"${fit}${rot}>${esc(s)}</text>`;
}
/** A cell: its text in its tone, on yellow when it is a Нерешена стойност. */
function cellTxt(x: number, y: number, c: Cell, w: number, o: { anchor?: 'start' | 'middle'; bold?: boolean } = {}): string {
  const left = o.anchor === 'middle' ? x - w / 2 : x - 0.5;
  const bg = c.tone === 'unresolved' ? `<rect x="${attr(left)}" y="${attr(y - 3)}" width="${attr(w)}" height="4" fill="${UNRESOLVED_YELLOW}"/>` : '';
  return bg + txt(x, y, c.text, { anchor: o.anchor, bold: o.bold, fill: c.tone ? TONE[c.tone] : INK, max: w - 1 });
}
const ln = (x1: number, y1: number, x2: number, y2: number, w = 0.5, colour = INK) => `<line x1="${attr(x1)}" y1="${attr(y1)}" x2="${attr(x2)}" y2="${attr(y2)}" stroke="${colour}" stroke-width="${w}"/>`;

/** A breaker drawn top down from (x, y), 16 mm long; with `rcd` the ДТЗ part as an ellipse over the contact. */
function brkV(x: number, y: number, rcd: boolean): string {
  return ln(x, y, x, y + 4) + ln(x, y + 4, x + 4, y + 11) + ln(x, y + 12, x, y + 16)
    + (rcd ? `<ellipse cx="${x}" cy="${y + 8}" rx="4" ry="2" fill="none" stroke="${INK}" stroke-width=".35"/>` : `<path d="M${x - 1.2} ${y + 2.8}l2.4 2.4m0 -2.4l-2.4 2.4" stroke="${INK}" stroke-width=".4" fill="none"/>`);
}
/** A breaker drawn left to right from (x, y), 13 mm long. */
function brkH(x: number, y: number, rcd: boolean): string {
  return ln(x, y, x + 3, y) + ln(x + 3, y, x + 9, y - 3.5) + ln(x + 10, y, x + 13, y)
    + (rcd ? `<ellipse cx="${x + 6.5}" cy="${y - 1}" rx="3.2" ry="1.7" fill="none" stroke="${INK}" stroke-width=".35"/>` : `<path d="M${x + 1.5} ${y - 1}l2 2m0 -2l-2 2" stroke="${INK}" stroke-width=".4" fill="none"/>`);
}
/** The SPD on a branch to the right of (x, y). */
const spd = (x: number, y: number, label: string) => ln(x, y, x + 8, y) + `<rect x="${x + 8}" y="${y - 3}" width="6" height="6" fill="${PRINT_INK.paper}" stroke="${INK}" stroke-width=".4"/><path d="M${x + 11} ${y - 2.4}v2.4l-1.5 1h3l-1.5 1v.4" stroke="${INK}" stroke-width=".3" fill="none"/>` + txt(x + 16, y + 1, label, { size: 2.6 });

/** The head over the bus at `bx`: the захранване, the главен прекъсвач and the SPD; on a sheet that goes on, only that it does. Ends at y = 34. */
function headSvg(h: SldHead, bx: number, first: boolean): string {
  if (!first) return txt(bx + 3, 5, 'продължение от предходния лист', { size: 2.6, fill: GREY }) + ln(bx, 2, bx, 34);
  return txt(bx + 3, 5, h.supply, { size: 2.8, bold: true })
    + (h.main ? ln(bx, 2, bx, 10) + brkV(bx, 10, false) + cellTxt(bx + 5, 18, h.main, 90, { bold: true }) : ln(bx, 2, bx, 26))
    + ln(bx, 26, bx, 34) + (h.spd ? spd(bx, 30, h.spd) : '');
}

/** E: the short values under each column. */
const E_ROWS: [string, (c: SldColumn) => Cell][] = [
  ['ДТЗ', (c) => ({ text: c.rcd })], ['Апарат', (c) => c.ap], ['Кабел', (c) => c.cable], ['P, W', (c) => c.P],
  ['I_B, A', (c) => c.IB], ['I_Z, A', (c) => c.IZ], ['Проверка', (c) => c.check],
];
/** E: the width of a column and of the captions left of them, mm; a sheet takes as many columns as fit beside the title block. */
const E_COL = 16, E_X0 = 30, E_WIDTH = 386;
const eFits = (page: SldBlock[]) => E_X0 + E_COL * page.reduce((s, b) => s + b.cols.length, 0) + 4 <= E_WIDTH;

/** E · Колони: the groups side by side under the bus, a column per Верига and the short values under it. */
function eSvg(h: SldHead, blocks: SldBlock[], first: boolean): string {
  const cols = blocks.flatMap((b) => b.cols), n = cols.length, W = E_X0 + E_COL * n + 4;
  const cx = (i: number) => E_X0 + E_COL * i + E_COL / 2, mid = (cx(0) + cx(n - 1)) / 2;
  let s = headSvg(h, mid, first) + ln(cx(0) - 2, 34, cx(n - 1) + 2, 34, 1);
  let i = 0;
  for (const b of blocks) {
    const a = i, z = i + b.cols.length - 1, gx = (cx(a) + cx(z)) / 2;
    if (b.rcd) {
      s += ln(gx, 34, gx, 40) + brkV(gx, 40, true) + ln(gx, 56, gx, 60) + ln(cx(a) - 2, 60, cx(z) + 2, 60, 0.7)
        + cellTxt(gx + 5, 47, { ...b.title, text: (b.rcd.name || b.rcd.id) + (b.cont ? ' (продълж.)' : '') }, 20, { bold: true })
        + cellTxt(gx + 5, 51, { ...b.title, text: rating(b.rcd) }, Math.max(20, E_COL * (z - a + 1) / 2));
    }
    for (const c of b.cols) {
      const x = cx(i), colour = c.colour ?? GREY;
      s += ln(x, b.rcd ? 60 : 34, x, 66) + brkV(x, 66, c.rcbo) + ln(x, 82, x, 92, 0.8, colour) + `<path d="M${x - 1.6} 91h3.2l-1.6 2.6z" fill="${colour}"/>`;
      i++;
    }
  }
  let y = 96;
  const row = (label: string, cell: (c: SldColumn) => Cell, bold = false) => {
    s += `<rect x="2" y="${y}" width="${W - 4}" height="6.5" fill="none" stroke="${GREY}" stroke-width=".2"/>` + txt(3.5, y + 4.4, label, { size: 2.6, fill: GREY });
    cols.forEach((c, k) => { s += cellTxt(cx(k), y + 4.4, cell(c), E_COL, { anchor: 'middle', bold }); });
    y += 6.5;
  };
  row('Верига', (c) => ({ text: c.number }), true);
  for (const [label, cell] of E_ROWS) row(label, cell);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${y + 2}mm" viewBox="0 0 ${W} ${y + 2}" font-family="inherit">${s}</svg>`;
}

/** E: the names of the Вериги, in two columns by their номер. */
function namesTable(cols: SldColumn[]): string {
  const half = Math.ceil(cols.length / 2);
  const part = (cs: SldColumn[]) => `<table class="sld-names">${cs.map((c) => `<tr><td class="nobr">${c.colour ? swatch(c.colour) : ''}<b>${esc(c.number)}</b></td><td>${esc(c.name)}</td><td class="muted">${esc(c.note)}</td></tr>`).join('')}</table>`;
  return `<div class="sld-names-grid">${part(cols.slice(0, half))}${cols.length > half ? part(cols.slice(half)) : '<div></div>'}</div>`;
}

/** D: the columns of the tree, title and width, mm; the last one takes what is left. */
const D_COLS: [string, number, (c: SldColumn) => Cell][] = [
  ['Верига', 14, (c) => ({ text: c.number })], ['Наименование', 70, (c) => ({ text: c.name })], ['ДТЗ', 14, (c) => ({ text: c.rcd })],
  ['Апарат', 24, (c) => c.ap], ['Кабел', 26, (c) => c.cable], ['P, W', 16, (c) => c.P], ['I_B, A', 18, (c) => c.IB],
  ['I_Z, A', 16, (c) => c.IZ], ['Проверка', 18, (c) => c.check], ['Пояснение', 75, (c) => ({ text: c.note })],
];
/** D: the height of a row and the gap between groups, mm, and the height a sheet of the tree may take beside the title block. */
const D_ROW = 7.2, D_GAP = 2.5, D_TOP = 38, D_HEIGHT = 240, D_XT = 70;
const dFits = (page: SldBlock[]) => D_TOP + 1.5 + page.reduce((s, b) => s + b.cols.length * D_ROW + D_GAP, 0) + 2 <= D_HEIGHT;

/** D: the tree from the bus on the left, a row per Верига with all its values. */
function dTreeSvg(h: SldHead, blocks: SldBlock[], first: boolean): string {
  const xBus = 14, xRcd = 20, xSub = 44, xBrk = 50, right = D_XT + D_COLS.reduce((s, c) => s + c[1], 0);
  let s = headSvg(h, xBus, first);
  let x = D_XT;
  for (const [label, w] of D_COLS) { s += txt(x + 1, D_TOP - 1.5, label, { size: 2.6, bold: true }); x += w; }
  s += ln(D_XT, D_TOP, right, D_TOP, 0.3, GREY);
  let y = D_TOP + 1.5;
  for (const b of blocks) {
    const y0 = y, mid = y0 + D_ROW * b.cols.length / 2;
    if (b.rcd) {
      s += ln(xBus, mid, xRcd, mid) + brkH(xRcd, mid, true) + ln(xRcd + 13, mid, xSub, mid)
        + cellTxt(xRcd, mid - 5, { ...b.title, text: (b.rcd.name || b.rcd.id) + (b.cont ? ' (продълж.)' : '') }, 24, { bold: true })
        + cellTxt(xRcd, mid + 4.2, { ...b.title, text: rating(b.rcd) }, 24)
        + ln(xSub, y0 + D_ROW / 2, xSub, y0 + D_ROW * (b.cols.length - 0.5), 0.7);
    }
    b.cols.forEach((c, i) => {
      const yy = y0 + D_ROW * i + D_ROW / 2;
      if (i % 2 === 0) s += `<rect x="${D_XT}" y="${attr(yy - D_ROW / 2)}" width="${right - D_XT}" height="${D_ROW}" fill="${PRINT_INK.floor}"/>`;
      s += ln(b.rcd ? xSub : xBus, yy, xBrk, yy) + brkH(xBrk, yy, c.rcbo) + ln(xBrk + 13, yy, D_XT, yy, 0.8, c.colour ?? GREY);
      let cx = D_XT;
      for (const [label, w, cell] of D_COLS) { s += cellTxt(cx + 1, yy + 1, cell(c), w - 1, { bold: label === 'Верига' }); cx += w; }
    });
    y += D_ROW * b.cols.length + D_GAP;
    s += ln(D_XT, y - D_GAP / 2, right, y - D_GAP / 2, 0.2, PRINT_INK.wall3);
  }
  s += ln(xBus, 34, xBus, y - D_GAP - D_ROW / 2, 1);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${right + 2}mm" height="${attr(y + 2)}mm" viewBox="0 0 ${right + 2} ${attr(y + 2)}" font-family="inherit">${s}</svg>`;
}

/** D: the overview, a box per group in rows of six under the bus; the rows on as many sheets as they need. */
const OV_W = 57, OV_GAP = 5, OV_PER_ROW = 6, OV_X0 = 16;
function overviewSvgs(h: SldHead, blocks: SldBlock[]): string[] {
  const rows: SldBlock[][] = [];
  for (let i = 0; i < blocks.length; i += OV_PER_ROW) rows.push(blocks.slice(i, i + OV_PER_ROW));
  const rowH = (r: SldBlock[]) => 8 + Math.max(...r.map((b) => 8 + b.cols.length * 6)) + 10;
  const pages: SldBlock[][][] = [];
  let page: SldBlock[][] = [], used = 36;
  for (const r of rows) {
    if (page.length && used + rowH(r) > D_HEIGHT) { pages.push(page); page = []; used = 36; }
    page.push(r); used += rowH(r);
  }
  if (page.length || !pages.length) pages.push(page);
  const xBus = OV_X0 - 7;
  return pages.map((rs, p) => {
    let s = headSvg(h, xBus, p === 0), y = 36;
    for (const row of rs) {
      const last = OV_X0 + (row.length - 1) * (OV_W + OV_GAP) + OV_W / 2;
      s += ln(xBus, 34, xBus, y, 1) + ln(xBus, y, last, y, 1);
      row.forEach((b, i) => {
        const x = OV_X0 + i * (OV_W + OV_GAP), cx = x + OV_W / 2;
        s += ln(cx, y, cx, y + 6) + `<rect x="${x}" y="${y + 6}" width="${OV_W}" height="${8 + b.cols.length * 6}" fill="${PRINT_INK.paper}" stroke="${INK}" stroke-width=".4"/>`
          + cellTxt(x + 2, y + 11.5, b.title, OV_W - 3, { bold: true });
        b.cols.forEach((c, k) => {
          s += `<rect x="${x + 2}" y="${y + 14 + k * 6}" width="1.6" height="4" fill="${c.colour ?? GREY}"/>`
            + txt(x + 5, y + 17.2 + k * 6, `${c.number} ${c.ap.text} · ${c.name}`, { size: 2.5, max: OV_W - 6 });
        });
      });
      y += rowH(row);
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="390mm" height="${y}mm" viewBox="0 0 390 ${y}" font-family="inherit">${s}</svg>`;
  });
}

const LEGEND = '<p class="note">В жълто са стойностите за уточняване. Цветът на Веригата е същият като на плановете.</p>';

/** „Еднолинейна схема Т1“, with „(1/2)“ when it goes on over sheets. */
const numbered = (title: string, i: number, n: number) => (n > 1 ? `${title} (${i + 1}/${n})` : title);

function sldSheets(S: Project, checks: CheckReport, panel: Panel, layout: SldLayout): Sheet[] {
  const head = sldHead(S, panel), blocks = sldBlocks(S, checks, panel.id), title = `Еднолинейна схема ${panel.name}`;
  if (!blocks.length) return [{ title, size: 'A3', html: `<h2>${esc(title)}</h2><p class="note">Таблото няма автомати и RCBO.</p>` }];
  if (layout === 'E') {
    const pages = pageBlocks(blocks, eFits);
    return pages.map((pg, i) => {
      const t = numbered(title, i, pages.length);
      return { title: t, size: 'A3', html: `<h2>${esc(t)}</h2>${eSvg(head, pg, i === 0)}${namesTable(pg.flatMap((b) => b.cols))}${LEGEND}` };
    });
  }
  const overviews = overviewSvgs(head, blocks), pages = pageBlocks(blocks, dFits), ovTitle = `Обзор на Табло ${panel.name}`;
  return [
    ...overviews.map((svg, i): Sheet => { const t = numbered(ovTitle, i, overviews.length); return { title: t, size: 'A3', html: `<h2>${esc(t)}</h2>${svg}${LEGEND}` }; }),
    ...pages.map((pg, i): Sheet => { const t = numbered(title, i, pages.length); return { title: t, size: 'A3', html: `<h2>${esc(t)}</h2>${dTreeSvg(head, pg, i === 0)}${LEGEND}` }; }),
  ];
}

/** A DIN модул, mm (§6 т. 7): the unit the Изглед отпред is drawn in. */
const DIN_MM = 18;
/** The scales the Изглед отпред may take, the first one that fits: М 1:2 by §13 т. 2; 1:10 so that even a very large Табло is not cut off. */
const FRONT_SCALES = [2, 3, 4, 5, 10];
/** The space for the Изглед отпред on an A3 sheet, clear of the title block, mm. */
const FRONT_BOX = { w: 385, h: 225 };

/** The Изглед отпред of the Табло on A3, at М 1:2 when it fits: the drawing of the view, in print colours. */
function frontSheet(S: Project, checks: CheckReport, panel: Panel, numbered?: NumberedMarks): Sheet {
  // the Project with only this Табло, so the view draws it alone
  const one: Project = { ...S, devices: S.devices.filter((d) => d.type !== 'panel' || d.id === panel.id) };
  const b = frontScene(one)[0]!;
  const k = FRONT_SCALES.find((x) => b.w * DIN_MM / x <= FRONT_BOX.w && b.h * DIN_MM / x <= FRONT_BOX.h) ?? FRONT_SCALES[FRONT_SCALES.length - 1]!;
  const s = 10, W = b.w * s, H = b.h * s, title = `Изглед отпред ${panel.name}`;
  // the DIN шина in light grey: the print colours have no grid
  const body = renderFront({
    S: one, view: { s, ox: 0, oy: 0 }, W, H, colors: { ...PRINT_INK, gM: PRINT_INK.wall3 }, sel: null,
    // the yellow dot on each Апарат with a Нерешена стойност
    marks: numbered?.marks ?? checkMarks(checks, null, false), markLabels: numbered?.labels, dots: new Set(S.breakers.filter(breakerUnresolved).map((x) => x.id)),
  });
  return {
    title, size: 'A3', scale: `1:${k}`,
    html: `<h2>${esc(title)} <span class="scale">М 1:${k}</span></h2>
      <svg xmlns="http://www.w3.org/2000/svg" width="${attr(b.w * DIN_MM / k)}mm" height="${attr(b.h * DIN_MM / k)}mm" viewBox="0 0 ${W} ${H}">${body}</svg>`,
  };
}

/** The rows of the legend on its first A4 sheet, under the Корпус and the signs, and on each sheet after it, clear of the title block. */
const LEGEND_FIRST = 32, LEGEND_NEXT = 45;

/**
 * The legend of the Табло on A4: its Корпус and захранване, the signs of the Изглед отпред and every Апарат where it
 * is in the view; a long list goes on to the next sheet.
 */
function legendSheets(S: Project, panel: Panel): Sheet[] {
  const L = frontLayout(S, panel.id), feed = feedOf(S, panel.id), title = `Легенда ${panel.name}`;
  const rows = L.rows.flatMap((r, i) => r.items.map(({ breaker: b, col }) => {
    const c = circuitOfBreaker(S, b.id), rcd = rcdInPanel(S, b);
    const label = breakerUnresolved(b) ? `<span class="unresolved">${esc(breakerLabel(b))}</span>` : esc(breakerLabel(b));
    const circuit = c ? `${swatch(circuitColour(S, c))}${esc(circuitLabel(S, c))}` : OVERCURRENT_KINDS.includes(b.kind) ? 'резерва' : '—';
    const places = b.width > 1 ? `${col + 1}–${col + b.width}` : `${col + 1}`;
    return `<tr><td>${r.inside ? i + 1 : `${i + 1}, извън Корпуса`}</td><td>${places}</td><td>${label}</td><td>${circuit}</td><td>${rcd ? esc(rcd.name || rcd.id) : '—'}</td></tr>`;
  }));
  const parts = [rows.slice(0, LEGEND_FIRST)];
  for (let i = LEGEND_FIRST; i < rows.length; i += LEGEND_NEXT) parts.push(rows.slice(i, i + LEGEND_NEXT));
  const table = (rs: string[]) => `<table class="board-legend"><tr><th>Ред</th><th>DIN модул</th><th>Апарат</th><th>Верига</th><th>ДТЗ</th></tr>${rs.join('') || '<tr><td colspan="5" class="muted">Таблото няма Апарати</td></tr>'}</table>`;
  return parts.map((rs, i) => {
    const t = numbered(title, i, parts.length);
    const head = i ? '' : `<dl class="prov board-prov"><dt>Табло</dt><dd>${esc(panel.name)}</dd>
        <dt>Корпус</dt><dd>${esc(enclosureText(L.enclosure))}${L.auto ? ' (най-малкият, който стига)' : ''} · заети ${L.used} от ${placesIn(L.enclosure)} DIN модула</dd>
        <dt>Захранване</dt><dd>${feed ? `от Верига ${esc(circuitLabel(S, feed))}` : 'Входно Табло'}</dd>
        <dt>I_B</dt><dd>${num(panelIB(S, panel.id).value)} A</dd></dl>
      <ul class="signs">
        <li>Апаратът е в цвета на Веригата си, както на плановете.</li>
        <li>Линията над ДТЗ е гребенната шина към Апаратите под нея. С пунктир е, когато някой от тях не е до нея (Л10).</li>
        <li>Редовете в червена пунктирна рамка са извън Корпуса (Л8).</li>
        <li>Жълтата точка е на Апарат със стойност за уточняване.</li>
        <li>Ширините са в мащаб, височините са условни.</li>
      </ul>`;
    return { title: t, size: 'A4', html: `<h2>${esc(t)}</h2>${head}${table(rs)}` };
  });
}

/** The marks of the Пакет with their numbers by object id („Е1“, „Н1“), as `packageMarks` gives them. */
export interface NumberedMarks { marks: Map<string, CheckMark>; labels: Map<string, string> }

/**
 * The sheets of the section „Табло“: for every Табло its схема in the подредба `layout`, its Изглед отпред and its
 * legend. With `numbered`, the Изглед отпред has the marks of the Пакет and their numbers; without, the нерешени Грешки.
 */
export function boardSheets(S: Project, checks: CheckReport, layout: SldLayout, numbered?: NumberedMarks): Sheet[] {
  return S.devices.filter((d): d is Panel => d.type === 'panel')
    .flatMap((panel) => [...sldSheets(S, checks, panel, layout), frontSheet(S, checks, panel, numbered), ...legendSheets(S, panel)]);
}
