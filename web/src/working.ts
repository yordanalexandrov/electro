// Работен Вариант in the app (ADR 0005): the mark in the list of Projects and the switch in the properties of a
// Вариант. The permission is on the server, next to the Project, not in the document: it is not undone, saved or exported.
import type { Project } from '@electro/shared';
import { api, errText, type ProjectMeta } from './api.ts';
import { app } from './state.ts';
import { toast } from './ui.ts';

let savedNow: () => Promise<boolean>;

export function initWorking(hooks: { savedNow: () => Promise<boolean> }): void {
  savedNow = hooks.savedNow;
}

/** The mark of a Работен Вариант in the list. */
export const workingMark = (p: ProjectMeta) => (p.working ? '<span class="pill working" title="Claude може да пише в този Вариант">Работен Вариант</span>' : '');

const openMeta = () => app.projects?.find((p) => p.id === app.projectId);

/** The switch, for a Вариант only; off and disabled until the list of Projects says how it is. */
export function workingHtml(S: Project): string {
  if (!S.origin) return '';
  const meta = openMeta();
  return `<label for="pWorking">Claude</label><div><label class="small workingSwitch"><input type="checkbox" id="pWorking" ${meta?.working ? 'checked' : ''} ${meta ? '' : 'disabled'}> може да пише тук</label>
    <div class="small muted">${meta?.working ? 'Работен Вариант: Claude го променя, без да пита за всяка промяна.' : 'Claude само чете този Вариант.'}</div></div>`;
}

/** `render` shows the properties again, after a refusal too, so the switch stands as the server has it. */
export function bindWorking(el: HTMLElement, render: () => void): void {
  const box = el.querySelector<HTMLInputElement>('#pWorking');
  if (box) box.onchange = () => { box.disabled = true; void setWorking(app.projectId!, box.checked).finally(render); };
}

async function setWorking(id: string, working: boolean): Promise<void> {
  // the server looks for the origin in the document it has
  if (!(await savedNow())) return;
  try {
    const meta = await api.setWorking(id, working);
    app.projects = app.projects?.map((p) => (p.id === id ? meta : p)) ?? null;
    toast(working ? 'Claude може да пише в този Вариант' : 'Claude вече не може да пише в този Вариант');
  } catch (err) { toast(errText(err)); }
}
