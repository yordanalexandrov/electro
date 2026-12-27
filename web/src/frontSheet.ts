// The Изглед отпред as a sheet on the stage (spec #27, §6 т. 7): every Табло from the front, world point in
// DIN модули. A tap selects an Апарат or the Табло; with „Избор“ an Апарат is dragged to another place,
// which it keeps when the tree changes.
import { frontDrop, frontHit, frontScene, HEAD, moveInFront } from '@electro/shared/front.ts';
import { renderFront } from './frontSvg.ts';
import type { PlanView } from '@electro/shared/drawing.ts';
import type { Sheet } from './sheet.ts';
import { app } from './state.ts';
import { unresolvedDots } from '@electro/shared/unresolved.ts';
import { checkMarks, type Selection } from '@electro/shared/validate.ts';

/** px per DIN модул and offsets of the Изглед отпред */
const view: PlanView = { s: 30, ox: 40, oy: 40 };

/** What a press in the Изглед отпред drags: an Апарат of a Табло. */
export interface FrontDrag { panelId: string; breakerId: string }

export const frontSheet: Sheet<FrontDrag> = {
  view,
  fit(W, H) {
    const boards = frontScene(app.S);
    if (!boards.length) return null;
    const last = boards[boards.length - 1]!, bw = last.x + last.w, bh = Math.max(...boards.map((b) => b.h)), m = 32;
    const s = Math.max(8, Math.min((W - 2 * m) / bw, (H - 2 * m) / bh, 60));
    return { s, ox: (W - bw * s) / 2, oy: m };
  },
  coords(w) {
    for (const b of frontScene(app.S)) {
      const r = b.rows.find((x) => w.y >= x.y && w.y < x.y + x.h && w.x >= x.x && w.x < x.x + x.w);
      if (r) return `Табло ${b.panel.name} · ред ${r.row + 1}${r.inside ? '' : ' (извън Корпуса)'} · модул ${Math.floor(w.x - r.x) + 1}`;
    }
    return '';
  },
  snap: () => null,
  tap(w) {
    if (app.tool === 'pan') return null;
    if (app.tool !== 'select') return { kind: 'say', text: 'В Изгледа отпред Апаратите се избират и влачат с „Избор“' };
    return { kind: 'select', sel: frontHit(frontScene(app.S), w) };
  },
  pickAll(w) {
    const hit = frontHit(frontScene(app.S), w);
    if (!hit) return [];
    if (hit.kind === 'device') return [hit];
    const panelId = app.S.breakers.find((b) => b.id === hit.id)?.panelId;
    return panelId ? [hit, { kind: 'device', id: panelId }] : [hit];
  },
  choose: (sel: Selection | null) => ({ kind: 'select', sel }),
  // the Табло is under its Апарати
  background: (s) => s.kind === 'device',
  pickDrag(w) {
    const hit = frontHit(frontScene(app.S), w);
    if (hit?.kind !== 'breaker') return null;
    const b = app.S.breakers.find((x) => x.id === hit.id);
    return b ? { panelId: b.panelId, breakerId: b.id } : null;
  },
  drag(d, w) {
    // the name and its line over the Корпус do not take a drop
    const to = w.y > HEAD ? frontDrop(frontScene(app.S), d.panelId, w) : null;
    if (to) moveInFront(app.S, d.panelId, d.breakerId, to);
    app.sel = { kind: 'breaker', id: d.breakerId };
  },
  render: (sc) => renderFront({ S: app.S, view, W: sc.W, H: sc.H, colors: sc.colors, sel: sc.sel, marks: checkMarks(app.checks, app.sel, app.showAllWarnings), dots: unresolvedDots(app.S) }),
};
