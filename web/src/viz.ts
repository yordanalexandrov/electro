// „Визуализация“ on the page (spec #161). Its scene is a package of its own (viz/) with a newer three.js, loaded when
// the view is first opened; here it is given the description of the Project to draw.
import { describeScene } from '@electro/shared/visualization.ts';
import type { Viz } from '@electro/viz';
import { app } from './state.ts';
import { $, downloadFile, pictureFileName } from './util.ts';

let viz: Viz | null = null;
let loading: Promise<string | null> | null = null;
/** what is drawn now, to leave the canvas alone when a change shows nothing in it */
let drawn = '';
/** another Project came since the camera took a flat in */
let unfitted = true;

/** The scene, once it is loaded. */
export const vizReady = (): boolean => !!viz;

/**
 * Loads the scene and makes its canvas; what went wrong, in words, when it cannot be shown. `stand` is called with the
 * place in the plan of a double click or a double tap on the floor.
 */
export function loadViz(stand: (x: number, y: number) => void): Promise<string | null> {
  return (loading ??= load(stand).finally(() => { loading = null; }));
}
async function load(stand: (x: number, y: number) => void): Promise<string | null> {
  if (viz) return null;
  let createViz;
  try { ({ createViz } = await import('@electro/viz')); } catch { return '„Визуализация“ не се зареди: няма връзка със сървъра'; }
  try { viz = createViz($('stage'), $('labels'), app.phone, stand); viz.el.hidden = true; } catch { return '„Визуализация“ не е налична в този браузър'; }
  return null;
}

/** Shows or hides the canvas. */
export function showViz(on: boolean): void { if (viz) viz.el.hidden = !on; }
/** Draws the Project as it is now; nothing happens when it looks the same. */
export function drawViz(): void {
  if (!viz) return;
  viz.setPhone(app.phone);
  const scene = describeScene(app.S, app.viz), key = JSON.stringify(scene);
  if (key !== drawn) { drawn = key; viz.show(scene); }
  if (unfitted) { unfitted = false; viz.fit(); }
}
/** Takes the whole flat in from outside: now, or when the view is next opened. */
export function fitViz(now: boolean): void { app.viz.eye = null; unfitted = true; if (now) drawViz(); }
export function orbitViz(dAz: number, dPol: number): void { viz?.orbit(dAz, dPol); }
export function zoomViz(f: number): void { viz?.zoom(f); }

/** Saves what the view shows now as a PNG named after the Project; false when it cannot be made. */
export async function saveVizPicture(): Promise<boolean> {
  if (!viz) return false;
  const name = pictureFileName(app.S.name);
  try { downloadFile(await viz.picture(), name); return true; } catch { return false; }
}
