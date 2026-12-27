// Уреди in the side panel (spec #27, §7 т. 5): the Уред of a Извод за кабел and of each гнездо in
// their properties, with its name and power or a choice of one, and the list of every Уред in the
// overview of the Project, where an unconnected one can be deleted.
import { ApplianceTemplateSchema, num, type Appliance, type Device } from '@electro/shared';
import {
  applianceById, applianceEndpoint, applianceTemplate, connectAppliance, connectionOf, deviceEndpoints, endpointAppliance, endpointLabel, removeAppliance,
  templatesOf, unconnectedAppliances, type Endpoint,
} from '@electro/shared/appliances.ts';
import { changeAppliance } from '@electro/shared/devices.ts';
import { powerText } from '@electro/shared/circuits.ts';
import { addAppliance, commit, editable, pushHistory } from './model.ts';
import { app } from './state.ts';
import { esc, numIn } from './util.ts';
import { unresolvedControl } from './unresolvedPanel.ts';

const NEW = 'new:';
const key = (ep: Endpoint): string => (ep.module === undefined ? 'o' : String(ep.module));
const endpointOf = (d: Device, k: string): Endpoint => (k === 'o' ? { deviceId: d.id } : { deviceId: d.id, module: Number(k) });

/**
 * The Уред of every Крайна точка of `d` (§7 т. 5): a select with none, the one connected, the
 * unconnected Уреди that can go there and a new one from each template; its name and power when it has one.
 */
export function applianceRows(d: Device): string {
  const S = app.S, eps = deviceEndpoints(d);
  return eps.map((ep) => {
    const k = key(ep), a = endpointAppliance(S, ep), conn = connectionOf(ep);
    const label = ep.module === undefined ? 'Уред' : `Уред на гнездо ${ep.module + 1}`;
    const opt = (v: string, text: string, sel = false) => `<option value="${esc(v)}" ${sel ? 'selected' : ''}>${esc(text)}</option>`;
    const options = [
      opt('', 'няма', !a),
      ...(a ? [opt(a.id, a.name, true)] : []),
      ...unconnectedAppliances(S, conn).map((u) => opt(u.id, `${u.name} (несвързан)`)),
      ...templatesOf(conn).map((t) => opt(NEW + t.id, `Нов: ${t.label}`)),
    ].join('');
    const sel = `<label for="pApp-${k}">${label}</label><div class="row"><select id="pApp-${k}" data-app="${k}">${options}</select>${a ? `<button data-app-del="${k}" class="danger" title="Изтрий Уреда" aria-label="Изтрий Уреда ${esc(a.name)}">✕</button>` : ''}</div>`;
    if (!a) return sel;
    return sel + `<label for="pAppName-${k}">Име на Уреда</label><input type="text" id="pAppName-${k}" data-app-name="${k}" value="${esc(a.name)}">
      <label for="pAppPow-${k}">Мощност</label>${unresolvedControl({ owner: 'appliance', id: a.id, field: 'power' }, `<div><input type="number" id="pAppPow-${k}" data-app-pow="${k}" step="100" min="0" value="${a.power}"> W <span class="small muted">шаблон ${esc(applianceTemplate(a.template).label)}</span></div>`)}
      ${a.power === 0 && !a.unresolved?.power ? `<p class="full small warn">Мощността не е въведена${applianceTemplate(a.template).note ? ': ' + esc(applianceTemplate(a.template).note!) : ''}.</p>` : ''}`;
  }).join('');
}

export function bindApplianceRows(el: HTMLElement, d: Device): void {
  const S = app.S;
  el.querySelectorAll<HTMLSelectElement>('[data-app]').forEach((s) => s.onchange = () => {
    const ep = endpointOf(d, s.dataset.app!), v = s.value;
    // a Project only read takes no change: the select goes back to what it was
    if (!editable()) { s.value = endpointAppliance(S, ep)?.id ?? ''; return; }
    if (v.startsWith(NEW)) { addAppliance(ep, ApplianceTemplateSchema.parse(v.slice(NEW.length))); return; }
    pushHistory(); connectAppliance(S, ep, v || null); commit();
  });
  /** Binds the `attr` controls of the Уреди: `change` alters the Уред of the row with the history kept. */
  const onAppliance = <E extends HTMLElement>(attr: string, event: 'onclick' | 'onchange', change: (a: Appliance, e: E) => void) =>
    el.querySelectorAll<E>(`[${attr}]`).forEach((e) => e[event] = () => {
      const a = endpointAppliance(S, endpointOf(d, e.getAttribute(attr)!)); if (!a || !editable()) return;
      pushHistory(); change(a, e); commit();
    });
  onAppliance<HTMLButtonElement>('data-app-del', 'onclick', (a) => removeAppliance(S, a.id));
  onAppliance<HTMLInputElement>('data-app-name', 'onchange', (a, i) => changeAppliance(S, a, { name: i.value }));
  onAppliance<HTMLInputElement>('data-app-pow', 'onchange', (a, i) => changeAppliance(S, a, { power: Math.max(0, numIn(i.value) || 0) }));
}

/** Every Уред in the overview of the Project, with its power and its Крайна точка; an unconnected one is marked and can be deleted. */
export function appliancesOverview(): string {
  const S = app.S;
  if (!S.appliances.length) return '';
  const rows = S.appliances.map((a) => {
    const ep = applianceEndpoint(S, a.id);
    const at = ep ? esc(endpointLabel(S, ep)) : `<span class="pill warn">несвързан</span> <button data-app-gone="${esc(a.id)}" class="danger" aria-label="Изтрий Уреда ${esc(a.name)}">✕</button>`;
    return `<div class="modrow"><span>${esc(a.name)} · ${esc(a.unresolved?.power ? powerText(a) : `${num(a.power / 1000, 1)} kW`)}</span><span class="small">${at}</span></div>`;
  }).join('');
  return `<label>Уреди</label><div>${rows}</div>`;
}

export function bindAppliancesOverview(el: HTMLElement): void {
  el.querySelectorAll<HTMLButtonElement>('[data-app-gone]').forEach((b) => b.onclick = () => {
    if (!applianceById(app.S, b.dataset.appGone) || !editable()) return;
    pushHistory(); removeAppliance(app.S, b.dataset.appGone!); commit();
  });
}
