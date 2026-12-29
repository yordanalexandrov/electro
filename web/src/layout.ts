// Телефонна подредба on the page (spec #27, §16 т. 8–11): the tick kept for the device, the class
// `phone` on #app that the CSS goes by, and the grip of the bottom sheet with its three heights.
import { onDrawing, phoneLayout, phoneOffered, sheetAfterGrip, sheetAfterSelect, toolOnPhone, type PhonePref, type SheetHeight } from './phone.ts';
import { app, showsViz } from './state.ts';
import { $ } from './util.ts';
import { whichItem } from './which.ts';

const LS_PHONE = 'electro.phoneLayout';
let pref: PhonePref = null;

/** The shorter side of the screen, CSS px: in DeX the screen is the monitor (§16 т. 10). */
const shortSide = (): number => Math.min(screen.width, screen.height);

function loadPhone(): PhonePref { try { const v = localStorage.getItem(LS_PHONE); return v === 'on' || v === 'off' ? v : null; } catch { return null; } }
function savePhone(): void { try { if (pref) localStorage.setItem(LS_PHONE, pref); } catch { /* ignore */ } }

/** The tick „Телефонна подредба“ is offered: the screen is small enough for it. */
export const phoneTickShown = (): boolean => phoneOffered(shortSide());

let onChange: () => void = () => {};

/** Puts the layout on the page as `app.phone` says, and the sheet at its height. */
function apply(): void {
  // on the root, so that the modals (Настройки) go by it too
  document.documentElement.classList.toggle('phone', app.phone);
  $('side').dataset.sheet = app.sheet;
  $('sheetGrip').setAttribute('aria-expanded', String(app.sheet !== 'min'));
}

/** Works out the layout again (the tick, a turn of the screen, DeX); `onChange` is told when it changed. */
function update(): void {
  const on = phoneLayout(shortSide(), pref);
  if (on === app.phone) return;
  app.phone = on;
  // nothing is drawn on a phone: a drawing tool and what it began are let go of
  if (on && !toolOnPhone(app.tool)) { app.tool = 'select'; app.draft = null; }
  // what is selected shows at once, as after a tap
  if (on && app.sel) app.sheet = sheetAfterSelect(app.sheet);
  apply(); onChange();
}

/** The tick „Телефонна подредба“: kept for the device, not in the Project. */
export function setPhoneLayout(on: boolean): void { pref = on ? 'on' : 'off'; savePhone(); update(); }

/** The sheet goes to `h`. */
export function setSheet(h: SheetHeight): void { if (app.sheet === h) return; app.sheet = h; apply(); }

let lastSel = '';
/**
 * After the panel is drawn: the name of what is selected on the folded sheet, and a new selection
 * opens the folded sheet to half (§16 т. 8).
 */
export function noteSelection(): void {
  const sel = app.sel, key = sel ? sel.kind + ':' + sel.id : '';
  // what is on the drawing is named as „Кое?“ names it; an Апарат, a Верига or a група as its properties head it
  $('sheetTitle').textContent = !sel ? app.S.name || 'Проект' : onDrawing(sel.kind) ? whichItem(app.S, sel).name : $('tab-props').querySelector('h3')?.textContent ?? '';
  if (key === lastSel) return;
  lastSel = key;
  // in „Визуализация“ the scene and the picture of the ключ are to stay in sight
  if (sel && app.phone && !showsViz()) setSheet(sheetAfterSelect(app.sheet));
}

/**
 * Reads the tick, sets the layout and binds the grip: a tap goes to the next height, a drag one up or
 * down. `changed` redraws what goes by the layout.
 */
export function initLayout(changed: () => void): void {
  pref = loadPhone();
  app.phone = phoneLayout(shortSide(), pref);
  onChange = changed;
  apply();
  window.addEventListener('resize', update);
  const grip = $('sheetGrip');
  let down: { id: number; y: number } | null = null;
  grip.addEventListener('pointerdown', (e) => { down = { id: e.pointerId, y: e.clientY }; grip.setPointerCapture(e.pointerId); });
  grip.addEventListener('pointercancel', () => { down = null; });
  grip.addEventListener('pointerup', (e) => {
    if (!down || down.id !== e.pointerId) return;
    const dy = e.clientY - down.y; down = null;
    setSheet(sheetAfterGrip(app.sheet, dy));
  });
  // with a keyboard the grip is a button: Enter and Space go to the next height
  grip.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSheet(sheetAfterGrip(app.sheet, 0)); } });
}
