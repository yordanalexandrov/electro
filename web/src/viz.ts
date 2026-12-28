// „Визуализация“ on the page (spec #161). Its scene is a package of its own (viz/) with a newer three.js, loaded when
// the view is first opened; here it is given the description of the Project to draw.
import { describeLight, describeScene, LAMP_LIMIT, lampsNote, pressed, pressedAll, type Pressed, type VizLight, type VizState } from '@electro/shared/visualization.ts';
import type { Viz } from '@electro/viz';
import { app, zone } from './state.ts';
import { toast, updateUI } from './ui.ts';
import { $, downloadFile, pictureFileName } from './util.ts';

let viz: Viz | null = null;
let loading: Promise<string | null> | null = null;
/** what is drawn now, to leave the canvas alone when a change shows nothing in it */
let drawn = '', lightDrawn = '';
let light: VizLight | null = null;
/** another Project came since the camera took a flat in */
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
  try { viz = createViz($('stage'), $('labels'), app.phone, { press: (what) => press(pressed(app.S, app.viz, what)), stand: (x, y) => standViz({ x, y }), look: lookFrom, zone }); viz.el.hidden = true; } catch { return '„Визуализация“ не е налична в този браузър'; }
  return null;
}

/** Shows or hides the canvas. */
export function showViz(on: boolean): void { if (viz) viz.el.hidden = !on; }
/** Draws the Project as it is now; nothing happens when it looks the same. */
export function drawViz(): void {
  if (!viz) return;
  viz.setPhone(app.phone);
  app.viz.limit = app.phone ? LAMP_LIMIT.phone : LAMP_LIMIT.computer;
  const { time, lamps, most, ...still } = describeScene(app.S, app.viz), key = JSON.stringify(still);
  light = { time, lamps, most };
  const lightKey = JSON.stringify(light);
  if (key !== drawn) viz.show({ ...still, ...light }); else if (lightKey !== lightDrawn) viz.light(light);
  drawn = key; lightDrawn = lightKey;
  showNote();
  if (unfitted) { unfitted = false; viz.fit(); }
}
/** Another place is looked at: the лампи nearest to it light, when not all that shine can. */
function lookFrom(from: NonNullable<VizState['from']>): void {
  app.viz.from = from;
  if (!viz || !light?.lamps.some((l) => l.lit && !l.lights)) return;
  const next = describeLight(app.S, app.viz), key = JSON.stringify(next);
  if (key !== lightDrawn) { light = next; lightDrawn = key; viz.light(next); }
}
/** Goes on with the state after a press, and tells what it did. Nothing of it is in the Project. */
function press(p: Pressed): void { app.viz = p.state; drawViz(); toast(p.message, undefined, Math.max(1800, p.message.length * 60)); }
export function pressAllViz(on: boolean): void { press(pressedAll(app.S, app.viz, on)); }
/** Stands at a place of the plan and looks from there; without one, goes back outside. */
export function standViz(eye: VizState['eye']): void { app.viz = { ...app.viz, eye }; drawViz(); updateUI(); }
export function setVizTime(time: VizState['time']): void { app.viz = { ...app.viz, time }; drawViz(); updateUI(); }
/** What shines now, and that it is only roughly so. */
export const vizNote = (): string => `${light ? lampsNote(light.lamps) + '. ' : ''}Светлината е ориентировъчна.`;
function showNote(): void { const n = document.getElementById('vizNote'); if (n && n.textContent !== vizNote()) n.textContent = vizNote(); }
/** Takes the whole flat in from outside: now, or when the view is next opened. */
export function fitViz(now: boolean): void { app.viz = { ...app.viz, eye: null }; unfitted = true; if (now) drawViz(); }
export function orbitViz(dAz: number, dPol: number): void { viz?.orbit(dAz, dPol); }
export function zoomViz(f: number): void { viz?.zoom(f); }

/** Saves what the view shows now as a PNG named after the Project; false when it cannot be made. */
export async function saveVizPicture(): Promise<boolean> {
  if (!viz) return false;
  const name = pictureFileName(app.S.name);
  try { downloadFile(await viz.picture(), name); return true; } catch { return false; }
}
