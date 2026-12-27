// „Кое?“ (spec #27, §16 т. 3): when there are several objects under the pointer, a list of them,
// each with its icon and name, to pick the one meant. A finger opens it with a tap, a mouse and a
// pen with a long press or a right click.
import type { Project } from '@electro/shared';
import { TYPES } from '@electro/shared/constants.ts';
import { STRUCTURE_TOOLS, TOOLS, type ToolId } from './constants.ts';
import { deviceLabel } from '@electro/shared/frames.ts';
import { roomName } from '@electro/shared/geometry.ts';
import { whichShown } from './input.ts';
import type { Selection } from '@electro/shared/validate.ts';
import { $, esc } from './util.ts';

const iconOf = (tool: ToolId): string => [...TOOLS, ...STRUCTURE_TOOLS].find((t) => t.id === tool)!.icon;
const ROOM_ICON = 'M4 4h16v16H4z';

/** An object as „Кое?“ lists it: the icon of the tool that draws it, and its kind and name. */
export function whichItem(S: Project, sel: Selection): { icon: string; name: string } {
  const named = (list: { id: string; name: string }[]) => list.find((o) => o.id === sel.id)?.name ?? '';
  switch (sel.kind) {
    case 'device': { const d = S.devices.find((o) => o.id === sel.id); return { icon: iconOf(d?.type ?? 'box'), name: d ? `${deviceLabel(d)} ${d.name}` : TYPES.box.label }; }
    case 'cable': return { icon: iconOf('cable'), name: 'Кабел ' + named(S.cables) };
    case 'wall': return { icon: iconOf('wall'), name: 'Стена ' + named(S.layout.walls) };
    case 'room': { const r = S.layout.rooms.find((o) => o.id === sel.id); return { icon: ROOM_ICON, name: r ? roomName(S, r) : 'Стая' }; }
    case 'beam': return { icon: iconOf('beam'), name: 'Греда ' + named(S.beams) };
    case 'column': return { icon: iconOf('column'), name: 'Колона ' + named(S.columns) };
    case 'hole': return { icon: iconOf('hole'), name: 'Отвор ' + named(S.holes) };
    case 'ceiling': return { icon: iconOf('ceiling'), name: 'Окачен таван ' + named(S.ceilings) };
    case 'lining': return { icon: iconOf('lining'), name: 'Обшивка ' + named(S.linings) };
    case 'zone': return { icon: iconOf('zone'), name: 'Забранена зона ' + named(S.zones) };
    default: return { icon: ROOM_ICON, name: sel.id };
  }
}

/**
 * Opens „Кое?“ at (x, y) in the page for `list`, with `current` marked; a row picked is handed to
 * `pick`. It closes with a pick, Esc, a press elsewhere, or `closeWhich`.
 */
export function openWhich(S: Project, list: Selection[], current: number, x: number, y: number, pick: (s: Selection) => void): void {
  const box = $('which');
  box.innerHTML = `<div class="cap" id="whichCap">Кое?</div>` + list.map((s, i) => {
    const it = whichItem(S, s);
    return `<button role="menuitem" data-i="${i}" class="${i === current ? 'on' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${it.icon}"/></svg>${esc(it.name)}</button>`;
  }).join('');
  box.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.onclick = () => { closeWhich(); pick(list[Number(b.dataset.i)]!); });
  box.hidden = false;
  // beside the pointer, inside the window
  const r = box.getBoundingClientRect();
  box.style.left = Math.max(8, Math.min(x + 12, window.innerWidth - r.width - 8)) + 'px';
  box.style.top = Math.max(8, Math.min(y + 12, window.innerHeight - r.height - 8)) + 'px';
}
/**
 * Opens „Кое?“ for `list` when there are several objects in it, not counting the `background`; else
 * closes it. Nothing is selected until a row is picked. True when it opened.
 */
export function offerWhich(S: Project, list: Selection[], background: (s: Selection) => boolean, current: number, x: number, y: number, pick: (s: Selection) => void): boolean {
  if (!whichShown(list, background)) { closeWhich(); return false; }
  openWhich(S, list, current, x, y, pick); return true;
}
/** Closes „Кое?“; with no page (in the tests) there is nothing to close. */
export function closeWhich(): void { const box = globalThis.document?.getElementById('which'); if (box) box.hidden = true; }
export const whichOpen = (): boolean => !$('which').hidden;

/** „Кое?“ closes with a press outside it and with Esc. */
export function initWhich(): void {
  window.addEventListener('pointerdown', (e) => { if (whichOpen() && !$('which').contains(e.target as Node)) closeWhich(); }, { capture: true });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && whichOpen()) { e.stopImmediatePropagation(); closeWhich(); } }, { capture: true });
}
