// „Визуализация“ on the page (spec #161). Its scene is a package of its own (viz/) with a newer three.js, loaded when
// the view is first opened; here it is given the description of the Project to draw.
import { describeLight, describeScene, lampLimit, opening, withLook, type LampChoice, type Look, type VizLight, type VizRoom, type VizState } from '@electro/shared/visualization.ts';
import { lampsNote, pressed, pressedAll, standing, frameFace, type Aimed, type FaceKey, type FaceModule, type FrameFace, type Pressed, type VizRow } from '@electro/shared/vizPresses.ts';
import { isEmptyProject } from '@electro/shared/geometry.ts';
import type { RenderProgress, Viz } from '@electro/viz';
import { setSheet } from './layout.ts';
import { commit, savePref } from './model.ts';
import { app, zone, pickInViz } from './state.ts';
import { hideToast, toast, updateUI } from './ui.ts';
import { $, downloadFile, esc, pictureFileName, swatch } from './util.ts';

let viz: Viz | null = null;
let loading: Promise<string | null> | null = null;
/** what is drawn now, to leave the canvas alone when a change shows nothing in it */
let drawn = '', lightDrawn = '';
let light: VizLight | null = null;
/** the Стаи to go to, and the one it is looked from */
let rooms: readonly VizRoom[] = [], room: string | null = null;
/** it is looked from inside; the place asked for may be in a Стая that is gone */
let inside = false;
/** the state and what was selected before the last press in the scene */
let beforePress: { state: VizState; sel: typeof app.sel } | null = null;
/** how far „Рендер“ is, while it is on */
let render: RenderProgress | null = null;
/** another Project came since the view opened: it is to take the flat in, and to go where its начин на показване opens */
let unfitted = true;

/** The scene, once it is loaded. */
export const vizReady = (): boolean => !!viz;

/** Loads the scene and makes its canvas; what went wrong, in words, when it cannot be shown. */
export function loadViz(): Promise<string | null> {
  return (loading ??= load().finally(() => { loading = null; }));
}
async function load(): Promise<string | null> {
  if (viz) return null;
  let createViz;
  try { ({ createViz } = await import('@electro/viz')); } catch { return '„Визуализация“ не се зареди: няма връзка със сървъра'; }
  try { viz = createViz($('stage'), $('labels'), app.phone, { tap: tapInScene, stand, look: lightNearest, zone, render: rendered }); viz.el.hidden = true; } catch { return '„Визуализация“ не е налична в този браузър'; }
  return null;
}

/** Shows or hides the canvas. */
export function showViz(on: boolean): void { if (!viz) return; if (!on) { stopRender(); faced = { id: '', key: '' }; } viz.el.hidden = !on; }
/** Draws the Project as it is now; nothing happens when it looks the same. */
export function drawViz(): void {
  if (!viz) return;
  viz.setPhone(app.phone);
  if (isEmptyProject(app.S)) stopRender();
  if (unfitted) app.viz.eye = opening(app.S, app.viz.look);
  app.viz.limit = Math.min(lampLimit(app.vizLamps, app.phone), viz.canLight);
  const { light: next, ...still } = describeScene(app.S, app.viz), key = JSON.stringify(still);
  light = next; rooms = still.rooms; room = still.eye?.room ?? null; inside = !!still.eye;
  // before the scene is drawn: the canvas is smaller beside the list
  showList(next.rows); showFrame();
  const lightKey = JSON.stringify(next);
  if (key !== drawn) viz.show({ ...still, light: next }); else if (lightKey !== lightDrawn) viz.light(next);
  drawn = key; lightDrawn = lightKey;
  showNote();
  // who was inside in the Project before looks the way they did there
  if (unfitted) { unfitted = false; viz.fit(); viz.face(); }
}
const STATES: Record<VizRow['state'], string> = { on: 'включена', off: 'изключена', dead: 'не светва' };
/** Says the state of a група: in words in `row`, and by the button that switches it, which is not one to press when nothing goes on. */
function tellState(button: HTMLElement, row: HTMLElement, state: VizRow['state']): void {
  row.querySelector('.state')!.textContent = STATES[state];
  if (state === 'dead') button.removeAttribute('aria-pressed'); else button.setAttribute('aria-pressed', String(state === 'on'));
}
/** what the list was made of: a press only turns its rows on and off, so that the one pressed keeps the focus */
let listed = '';
/** The list of „Нощна схема“ beside the scene, or under it on a phone; hidden in the other looks. */
function showList(rows: readonly VizRow[]): void {
  const el = $('vizList'), shown = app.viz.look === 'scheme' && !isEmptyProject(app.S);
  el.hidden = !shown; $('app').classList.toggle('listed', shown);
  if (!shown) return;
  const key = JSON.stringify(rows.map(({ state: _, ...r }) => r));
  if (key !== listed) {
    listed = key;
    el.innerHTML = `<div class="head"><h3>Осветителни групи</h3><button data-all="on">Включи всички</button><button data-all="off">Изгаси всички</button></div>${rows.map((r) => `<button data-row>${r.colour === null ? '<span class="swatch none"></span>' : swatch(r.colour)}<span class="who"><b>${esc(r.name)}</b><span>${esc(r.about)}</span></span><span class="state"></span></button>`).join('') || '<p class="small muted">Няма лампи и групи.</p>'}`;
  }
  el.querySelectorAll<HTMLButtonElement>('[data-all]').forEach((b) => b.onclick = () => pressAllViz(b.dataset.all === 'on'));
  el.querySelectorAll<HTMLButtonElement>('[data-row]').forEach((b, i) => {
    const r = rows[i]!;
    b.className = r.state; tellState(b, b, r.state);
    b.onclick = () => press(pressed(app.S, app.viz, r.press));
  });
}
/** the Рамка on the picture, and what the picture was made of: a press only turns its Клавиши, so that the one pressed keeps the focus */
let faced = { id: '', key: '' };
/** px for a metre of a Рамка: each Клавиш of a двуклавишен ключ is wide enough for a finger */
const FACE = 1640;
const px = (m: number): string => `${Math.round(m * FACE)}px`;
/** What is seen on a Модул that is no ключ. */
const FITTINGS: Record<FaceModule['kind'], string> = { socket: '<span class="well"><i></i><i></i></span>', lan: '<span class="port"></span>', switch: '' };
const keyHtml = (k: FaceKey, numbered: boolean): string => `<button data-key title="${esc(k.name)}" aria-label="Клавиш ${k.number}: ${esc(k.name)}"><span class="led"${k.colour === null ? '' : ` style="--led:${esc(k.colour)}"`}></span>${numbered ? `<span class="n">${k.number}</span>` : ''}</button>`;
const keyRowHtml = (k: FaceKey, numbered: boolean): string => `<li>${numbered ? `<b>${k.number}</b>` : ''}${k.colour === null ? '' : swatch(k.colour)}<span class="who">${esc(k.name)}</span><span class="state"></span></li>`;
function moduleHtml(f: FrameFace, m: FaceModule, numbered: boolean): string {
  const place = `left:${px(f.w / 2 + m.u - m.w / 2)};top:${px(f.h / 2 - m.v - m.h / 2)};width:${px(m.w)};height:${px(m.h)}`;
  return `<div class="mod ${m.kind}" style="${place}">${FITTINGS[m.kind]}${m.keys.map((k) => keyHtml(k, numbered)).join('')}</div>`;
}
/** The selected Рамка with a ключ, big, with its Клавиши to press; hidden when something else is selected or nothing. */
function showFrame(): void {
  const el = $('vizFrame'), f = app.sel?.kind === 'device' ? frameFace(app.S, app.viz, app.sel.id) : null;
  el.hidden = !f; if (!f) { faced = { id: '', key: '' }; return; }
  const keys = f.modules.flatMap((m) => m.keys), numbered = keys.length > 1, key = JSON.stringify(f, (k, v) => (k === 'state' ? undefined : v)), another = f.id !== faced.id;
  if (key !== faced.key) {
    faced = { id: f.id, key };
    el.innerHTML = `<div class="head"><h3>${esc(f.name)}</h3><button data-close title="Затвори (Esc)" aria-label="Затвори Рамката">✕</button></div>
      <div class="scroll"><div class="plate" style="width:${px(f.w)};height:${px(f.h)}">${f.modules.map((m) => moduleHtml(f, m, numbered)).join('')}</div></div>
      <ul>${keys.map((k) => keyRowHtml(k, numbered)).join('')}</ul>`;
  }
  // on a phone the panel would be over it
  if (another && app.phone) setSheet('min');
  el.querySelector<HTMLButtonElement>('[data-close]')!.onclick = closeFrame;
  const rows = el.querySelectorAll('li');
  el.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((b, i) => {
    const k = keys[i]!;
    b.className = rows[i]!.className = k.state; tellState(b, rows[i]!, k.state);
    b.onclick = () => press(pressed(app.S, app.viz, k.press));
  });
}
/** Puts the picture of the Рамка away: nothing is selected then. */
export function closeFrame(): void { if (!$('vizFrame').hidden) select(null); }
function select(sel: typeof app.sel): void { if (sel?.kind === app.sel?.kind && sel?.id === app.sel?.id) return; pickInViz(sel); commit(); }
/** How far what is looked at goes before it counts as another place, m. */
const MOVED = 0.5;
/** Another place is looked at: the лампи nearest to it light, when not all that shine can. */
function lightNearest(from: NonNullable<VizState['from']>): void {
  // called before every frame: what a press left dark waits for a real move
  const was = app.viz.from;
  if (app.viz.bulbs.length && was && Math.hypot(from.x - was.x, from.y - was.y, from.z - was.z) < MOVED) return;
  app.viz.from = from; app.viz.bulbs = [];
  if (!viz || !light?.lamps.some((l) => l.lit && !l.lights)) return;
  const next = describeLight(app.S, app.viz), key = JSON.stringify(next);
  if (key !== lightDrawn) { light = next; lightDrawn = key; viz.light(next); }
}
/** Goes on with the state after a press, and tells what it did. Nothing of it is in the Project. */
function press(p: Pressed): void { app.viz = p.state; drawViz(); toast(p.message, undefined, Math.max(1800, p.message.length * 60)); }
/** A press in the scene. One on a Рамка with a ключ selects it too, and on its Клавиш it switches the група at once. */
function tapInScene(what: Aimed): void {
  beforePress = { state: app.viz, sel: app.sel };
  if ('frame' in what) { selectInScene(what.frame); return; }
  if ('key' in what) selectInScene(what.key.device);
  press(pressed(app.S, app.viz, what));
}
/** How long the picture lets the taps through once it comes from a tap, ms: the second one of a double tap is for the scene under it. */
const THROUGH = 400;
function selectInScene(id: string): void {
  const el = $('vizFrame'), hidden = el.hidden;
  select({ kind: 'device', id });
  if (hidden) { el.classList.add('through'); setTimeout(() => el.classList.remove('through'), THROUGH); }
}
/** A double click on the floor; its first press, when it was one, is taken back with its message. False where nobody stands. */
function stand(x: number, y: number, pressedToo: boolean): boolean {
  const next = standing(app.viz, { x, y }, pressedToo ? beforePress?.state ?? null : null); if (!next) return false;
  app.viz = next; if (pressedToo) { hideToast(); if (beforePress) select(beforePress.sel); } drawViz(); updateUI(); return true;
}
export function pressAllViz(on: boolean): void { press(pressedAll(app.S, app.viz, on)); }
/** Goes in a Стая or, without one, back outside. */
function standIn(eye: { room: string } | null): void { app.viz = { ...app.viz, eye }; drawViz(); updateUI(); }
export function leaveViz(): void { standIn(null); }
export const insideViz = (): boolean => inside;
/** Goes to a Стая and looks over it, also when it is in it already and looks elsewhere. */
export function standInRoom(id: string): void { standIn({ room: id }); viz?.face(); }
/** The Стаи to go to, with the one it is looked from. */
export const vizRooms = (): (VizRoom & { here: boolean })[] => rooms.map((r) => ({ ...r, here: r.id === room }));
/** Another начин на показване; the групи and „Ден | Вечер“ stay. */
export function setVizLook(look: Look): void { app.viz = withLook(app.S, app.viz, look); savePref(); drawViz(); updateUI(); }
/** Another number of лампи to light at once; those a press left dark light too, when there is place for them. „Рендер“ lights them all anyway: it goes on, and the live view changes after it. */
export function setVizLamps(choice: LampChoice): void { app.vizLamps = choice; app.viz = { ...app.viz, bulbs: [] }; savePref(); if (!render) drawViz(); updateUI(); }
export function setVizTime(time: VizState['time']): void { app.viz = { ...app.viz, time }; drawViz(); updateUI(); }
/** What shines now, and that it is only roughly so; in „Рендер“ whatever shines lights too. */
export const vizNote = (): string => `${light ? lampsNote(render?.samples ? light.lamps.map((l) => ({ ...l, lights: l.lit })) : light.lamps) + '. ' : ''}Светлината е ориентировъчна.`;
function showNote(): void { const n = document.getElementById('vizNote'); if (n && n.textContent !== vizNote()) n.textContent = vizNote(); }
/** Another Project is shown: the view opens anew in it, now or when it is next shown. */
export function openInViz(now: boolean): void { unfitted = true; if (now) drawViz(); }
/** Takes the whole flat in, from outside. */
export function fitViz(): void { app.viz = { ...app.viz, eye: null }; drawViz(); viz?.fit(); updateUI(); }
export function orbitViz(dAz: number, dPol: number): void { viz?.orbit(dAz, dPol); }
export function zoomViz(f: number): void { viz?.zoom(f); }

/** „Рендер“ on, or off, back to the live view. */
export async function toggleRender(): Promise<void> {
  if (!viz) return;
  if (render) { stopRender(); drawViz(); return; }
  render = { samples: 0, of: 1, seconds: 0 }; showRender();
  try { await viz.render(); } catch { render = null; showRender(); toast('Рендерът не се зареди: няма връзка със сървъра'); }
}
function stopRender(): void { if (!render) return; render = null; viz?.stopRender(); showRender(); }
function rendered(progress: RenderProgress | null): void {
  // over already, when it was stopped meanwhile
  if (!render) return;
  render = progress; showRender();
  if (progress) return;
  drawViz();
  toast('Рендерът не е наличен на това устройство. Изгледът на живо остава.', undefined, 5000);
}
/** Keeps the screen on while „Рендер“ goes on, where the browser can: only over https. It is let go when the page is hidden. */
let awake: Promise<WakeLockSentinel | null> | null = null;
function stayAwake(on: boolean): void {
  if (on && !awake && !document.hidden) awake = navigator.wakeLock?.request('screen').catch(() => null) ?? null;
  else if (!on && awake) { void awake.then((lock) => lock?.release()); awake = null; }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) stayAwake(false); else if (isRendering()) stayAwake(true); });
const isRendering = (): boolean => !!render && render.samples < render.of;
/** The buttons and the progress of „Рендер“. */
export function showRender(): void {
  stayAwake(isRendering());
  const shown = app.viewMode === 'viz', done = !!render && render.samples >= render.of, start = $('btnRender'), info = $('renderInfo'), save = $<HTMLButtonElement>('btnPicture');
  start.hidden = !shown || isEmptyProject(app.S); start.textContent = !render ? 'Рендер' : done ? 'Към изгледа на живо' : 'Спри';
  start.title = render ? 'Връща изгледа на живо' : 'Изчислява погледа с raytracing: истински отражения и меки сенки';
  info.hidden = !shown || !render;
  if (render) info.textContent = !render.samples ? 'Подготвя се…' : done ? `Готово за ${Math.round(render.seconds)} s` : `${Math.floor(render.samples / render.of * 100)} % · ${Math.round(render.seconds)} s`;
  info.style.setProperty('--done', `${render ? render.samples / render.of * 100 : 0}%`);
  save.hidden = !shown || isEmptyProject(app.S); save.textContent = render ? 'Запази' : 'Запази като картинка'; save.disabled = !!render && !render.samples;
  save.title = render ? 'Сваля рендера като PNG, и преди да е готов' : 'Сваля погледа като PNG с двойна резолюция';
  showNote();
}

/** Saves what the view shows now as a PNG named after the Project; false when it cannot be made. */
export async function saveVizPicture(): Promise<boolean> {
  if (!viz) return false;
  const name = pictureFileName(app.S.name);
  try { downloadFile(await viz.picture(), name); return true; } catch { return false; }
}
