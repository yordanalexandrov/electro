// Избор при препятствие (spec #27, §9 т. 4): a card by the place where a участък crosses a Греда, a
// Колона, a стоманобетонна стена or a Забранена зона, with the ways it may go there under the digits
// 1, 2, 3…, each with „+ метраж · общо за Кабела“. Pointing at one draws its path on the drawing; a
// Пробив and „направо през зоната“ are red with the code of their Проверка. Esc gives up the участък.
// When there is only one way, it is taken at once, with „Отмени“ in the message; of two or more, a
// Пробив among them, the user always chooses.
import { num } from '@electro/shared';
import { applyVariant, crossingTitle, walkCrossings, type Crossing, type Route, type Variant } from '@electro/shared/obstacles.ts';
import { app } from './state.ts';
import { toast } from './ui.ts';
import { esc } from './util.ts';
import { planScreen } from './view2d.ts';
import { screen3 } from './view3d.ts';

/** How the choice is made: what is drawn while a way is pointed at, and what „Отмени“ does after a way taken at once. */
export interface ChoiceHost {
  /** draws the Трасе as it would go, or as it is with null */
  preview: (r: Route | null) => void;
  /** takes back what was done: the участък, or the change */
  undo: () => void;
  /** only the crossings that break a Проверка („Поправи“, §9 т. 5); else every one */
  problemsOnly?: boolean;
}

let current: { done: (v: Variant | null) => void } | null = null;
/** A card is open: the drawing waits for it. */
export const choiceOpen = (): boolean => !!current;

/**
 * Goes along the участъци of `r` from `from` on and asks at every crossing how the участък goes there,
 * one crossing after another, the new участъци of a way taken too. The Трасе as chosen, or null when the
 * user gave up with Esc.
 */
export function chooseCrossings(r: Route, from: number, host: ChoiceHost): Promise<Route | null> {
  return walkCrossings(app.S, r, from, {
    problemsOnly: !!host.problemsOnly,
    auto: (c, v) => toast(`${crossingTitle(app.S, c)}: ${v.label} · + ${metres(v.extra)} · общо ${metres(v.total)}`, host.undo),
    ask: (at, i, c, ways) => ask(at, i, c, ways, host),
  });
}

const metres = (v: number): string => num(v) + ' м';

/** The card for one crossing; the way picked, or null on Esc. */
function ask(r: Route, i: number, c: Crossing, ways: Variant[], host: ChoiceHost): Promise<Variant | null> {
  return new Promise((resolve) => {
    const box = card();
    box.innerHTML = `<h4 id="choiceCap">${esc(crossingTitle(app.S, c))}</h4>` + ways.map((v, k) =>
      `<button type="button" class="opt${v.check ? ' bad' : ''}" data-i="${k}"><kbd>${k + 1}</kbd><span>${esc(v.label)}${v.check ? ` (${v.check})` : ''}</span><span class="m">+ ${metres(v.extra)} · ${metres(v.total)}</span></button>`).join('')
      + '<div class="small muted">Метражът е за целия Кабел. <kbd>Esc</kbd> отказва участъка.</div>';
    box.hidden = false;
    place(box, c);
    let closed = false;
    const show = (k: number | null) => {
      if (closed) return;
      box.querySelectorAll('.opt').forEach((b, n) => b.classList.toggle('on', n === k));
      host.preview(k === null ? null : applyVariant(r, i, c.id, ways[k]!));
    };
    const done = (v: Variant | null) => {
      // closed first: hiding the card blurs its button, which must not draw a way again
      if (closed) return;
      closed = true; current = null; window.removeEventListener('keydown', key, true);
      box.hidden = true; host.preview(null); resolve(v);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(null); return; }
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= ways.length) { e.preventDefault(); e.stopImmediatePropagation(); done(ways[n - 1]!); return; }
      // the drawing waits for the card: no other key goes on to it
      if (!(e.target as HTMLElement | null)?.closest?.('.choice')) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    box.querySelectorAll<HTMLButtonElement>('.opt').forEach((b) => {
      const k = Number(b.dataset.i);
      b.onclick = () => done(ways[k]!);
      b.onpointerenter = b.onfocus = () => show(k);
      b.onpointerleave = b.onblur = () => show(null);
    });
    window.addEventListener('keydown', key, true);
    current = { done };
    show(0);
    box.querySelector<HTMLButtonElement>('.opt')?.focus({ preventScroll: true });
  });
}
/** Closes the card as Esc would: the view or the Project changed under it. */
export function cancelChoice(): void { current?.done(null); }

function card(): HTMLElement {
  let box = document.getElementById('choice');
  if (!box) {
    box = document.createElement('div'); box.id = 'choice'; box.className = 'choice';
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', 'choiceCap'); box.hidden = true;
    document.body.append(box);
  }
  return box;
}
/** By the place of the crossing in the Plan or in 3D, inside the window; at the top when it is not on the screen. */
function place(box: HTMLElement, c: Crossing): void {
  const at = app.viewMode === '2d' ? planScreen(c.at.x, c.at.y) : app.viewMode === '3d' ? screen3(c.at.x, c.at.y, c.at.z) : null;
  const r = box.getBoundingClientRect(), W = window.innerWidth, H = window.innerHeight;
  const fits = at && at.x >= 0 && at.x <= W && at.y >= 0 && at.y <= H;
  const x = fits ? Math.min(at!.x + 16, W - r.width - 8) : (W - r.width) / 2;
  const y = fits ? Math.min(at!.y + 16, H - r.height - 8) : 64;
  box.style.left = Math.max(8, x) + 'px'; box.style.top = Math.max(8, y) + 'px';
}
