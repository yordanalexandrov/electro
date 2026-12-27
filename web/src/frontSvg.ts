// Изглед отпред (spec #27, §6 т. 7) as SVG markup: the Корпуси of every Табло with their DIN редове, the
// Апарати on them in the colour of their Верига, a гребенна шина over each ДТЗ, and the rows outside the
// Корпус in a red frame. A pure function of the Project and the view; the sheet (frontSheet.ts) draws it.
import { enclosureText, type Breaker, type Project } from '@electro/shared';
import { circuitColour, circuitOfBreaker } from '@electro/shared/circuits.ts';
import { AP_H, busesOf, frontScene, placesIn, type FrontApBox, type FrontBoard } from '@electro/shared/front.ts';
import type { PlanView } from '@electro/shared/drawing.ts';
import { markColour, UNRESOLVED_YELLOW, type C } from './theme.ts';
import type { CheckMark, Selection } from '@electro/shared/validate.ts';
import { esc } from './util.ts';

export interface FrontSvgScene {
  S: Project;
  view: PlanView;
  W: number;
  H: number;
  colors: typeof C;
  sel: Selection | null;
  /** the marks of the Проверки by object id (§10 т. 6) */
  marks?: Map<string, CheckMark>;
  /** the number of a mark in the Пакет by object id („Е1“, „Н1“, §13 т. 2), written by the Апарат or the Табло */
  markLabels?: Map<string, string>;
  /** the objects with a Нерешена стойност (§11 т. 4) */
  dots?: Set<string>;
}

/** The Апарат the selection lights in the view: the Апарат itself, or the one of the selected Верига. */
export function litBreaker(S: Project, sel: Selection | null): string | null {
  if (sel?.kind === 'breaker') return sel.id;
  if (sel?.kind === 'circuit') return S.circuits.find((c) => c.id === sel.id)?.breakerId ?? null;
  return null;
}

/** What an Апарат says under its name: I_n and характеристика, I_Δn of a ДТЗ. */
function ratingLines(b: Breaker): string[] {
  if (b.kind === 'spd') return ['SPD'];
  if (b.kind === 'mcb') return [`${b.curve}${b.In}`];
  if (b.kind === 'rcbo') return [`${b.curve}${b.In}`, `${b.idn} mA`];
  if (b.kind === 'rcd') return [`${b.In} A`, `${b.idn} mA`];
  return [`${b.In} A`];
}

/** Every Табло from the front, as SVG markup in screen px of the view; a word in the middle when there is none. */
export function renderFront(sc: FrontSvgScene): string {
  const { S, view: v, colors: c } = sc;
  const boards = frontScene(S);
  if (!boards.length) return `<text x="${sc.W / 2}" y="${sc.H / 2}" text-anchor="middle" fill="${c.muted}" font-family="${esc(c.font)}" font-size="14">Няма Табло. Сложете го с инструмента „Табло“ върху стена.</text>`;
  const lit = litBreaker(S, sc.sel);
  const thin = 'vector-effect="non-scaling-stroke"';
  const parts: string[] = [];
  for (const b of boards) parts.push(boardSvg(S, b, sc, lit, thin));
  return `<g transform="translate(${v.ox} ${v.oy}) scale(${v.s})" font-family="${esc(c.font)}">${parts.join('')}</g>`;
}

/** One Табло: its name and Корпус, the Корпуси, the frame „извън Корпуса“, the DIN шини, the гребенни шини and the Апарати. */
function boardSvg(S: Project, b: FrontBoard, sc: FrontSvgScene, lit: string | null, thin: string): string {
  const c = sc.colors, L = b.layout, panelSel = sc.sel?.kind === 'device' && sc.sel.id === b.panel.id;
  const mark = sc.marks?.get(b.panel.id);
  const out: string[] = [];
  const panelNo = mark && sc.markLabels?.get(b.panel.id);
  out.push(`<text x="${b.x}" y="${b.y + 1.6}" font-size="1.2" font-weight="600" fill="${c.fg}">Табло ${esc(b.panel.name)}${panelNo ? `<tspan fill="${markColour(mark, c)}" data-mark-no=""> ${esc(panelNo)}</tspan>` : ''}</text>`);
  out.push(`<text x="${b.x}" y="${b.y + 2.6}" font-size="0.7" fill="${c.muted}">${esc(enclosureText(L.enclosure))}${L.auto ? ' (автоматично)' : ''} · ${L.used} от ${placesIn(L.enclosure)} модула${L.manual ? ' · ръчна подредба' : ''}</text>`);
  for (const e of b.enclosures) {
    const stroke = panelSel ? c.acc : mark ? markColour(mark, c) : c.wall;
    out.push(`<rect data-panel="${esc(b.panel.id)}" class="enclosure${panelSel ? ' sel' : ''}" x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="0.4" fill="${c.paper}" stroke="${stroke}" stroke-width="${panelSel || mark ? 3 : 1.5}" ${thin}/>`);
  }
  if (b.outside) {
    const o = b.outside;
    out.push(`<rect class="outside" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="none" stroke="${c.bad}" stroke-width="2" stroke-dasharray="6 4" ${thin}/>`);
    out.push(`<text x="${o.x}" y="${o.y - 0.3}" font-size="0.8" fill="${c.bad}">извън Корпуса</text>`);
  }
  for (const r of b.rows) {
    // the DIN шина behind the Апарати
    out.push(`<rect x="${r.x}" y="${r.y + 1.4 + AP_H / 2 - 0.35}" width="${r.w}" height="0.7" fill="${c.gM}"/>`);
    if (r.inside && r.layout.used < r.w) out.push(`<text x="${r.x + r.w - 0.2}" y="${r.y + 1.4 + AP_H + 0.5}" font-size="0.5" text-anchor="end" fill="${c.muted}">${r.w - r.layout.used} св.</text>`);
    for (const bus of busesOf(S, r.layout)) {
      out.push(`<rect class="bus${bus.whole ? '' : ' broken'}" x="${r.x + bus.from + 0.1}" y="${r.y + 0.4}" width="${bus.to - bus.from - 0.2}" height="0.6" fill="none" stroke="${c.fg}" stroke-width="1.5"${bus.whole ? '' : ' stroke-dasharray="4 3"'} ${thin}/>`);
    }
  }
  for (const a of b.aps) out.push(apSvg(S, a, sc, lit === a.breaker.id, thin));
  return out.join('');
}

/** One Апарат: in the colour of its Верига, with its lever, its name and what it is rated; lit when selected. */
function apSvg(S: Project, a: FrontApBox, sc: FrontSvgScene, sel: boolean, thin: string): string {
  const c = sc.colors, br = a.breaker;
  const circuit = circuitOfBreaker(S, br.id);
  const colour = circuit ? circuitColour(S, circuit) : null;
  const mark = sc.marks?.get(br.id);
  const stroke = sel ? c.acc : mark ? markColour(mark, c) : c.fg;
  const lines = [br.name || br.id, ...ratingLines(br)];
  const cx = a.x + a.w / 2, fs = a.w > 1 ? 0.55 : 0.45;
  return `<g class="ap${sel ? ' sel' : ''}" data-breaker="${esc(br.id)}">
    <rect x="${a.x + 0.05}" y="${a.y}" width="${a.w - 0.1}" height="${a.h}" rx="0.15" fill="${c.dev}" stroke="${stroke}" stroke-width="${sel || mark ? 3 : 1}" ${thin}/>
    ${colour ? `<rect x="${a.x + 0.05}" y="${a.y}" width="${a.w - 0.1}" height="${a.h}" rx="0.15" fill="${colour}" fill-opacity="0.35"/><rect x="${a.x + 0.05}" y="${a.y}" width="${a.w - 0.1}" height="0.5" fill="${colour}"/>` : ''}
    <rect x="${cx - 0.2}" y="${a.y + a.h - 1.1}" width="0.4" height="0.8" fill="${c.fg}" opacity="0.7"/>
    ${lines.map((t, i) => `<text x="${cx}" y="${a.y + 1.2 + i * 0.65}" font-size="${fs}" text-anchor="middle" fill="${c.fg}">${esc(t)}</text>`).join('')}
    ${mark && sc.markLabels?.has(br.id) ? `<text x="${cx}" y="${a.y - 0.25}" font-size="0.55" font-weight="700" text-anchor="middle" fill="${markColour(mark, c)}" data-mark-no="">${esc(sc.markLabels.get(br.id)!)}</text>` : ''}
    ${sc.dots?.has(br.id) ? `<circle cx="${a.x + a.w - 0.25}" cy="${a.y + 0.25}" r="0.22" fill="${UNRESOLVED_YELLOW}"/>` : ''}
  </g>`;
}
