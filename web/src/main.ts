import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
// the Пакет за изпълнение is printed in Noto Sans, embedded in the PDF (spec #27, §13 т. 1)
import '@fontsource/noto-sans/400.css';
import '@fontsource/noto-sans/700.css';
import './style.css';
import './package.css';
import { initChecks } from './checksPanel.ts';
import { loadPref } from './model.ts';
import { initGuide, openGuide } from './guide/view.ts';
import { currentTab, initPanel, renderSide } from './panel.ts';
import { initProjects } from './projects.ts';
import { app } from './state.ts';
import { readColors } from './theme.ts';
import { buildRail, fitAll, initUI, rebuild, setView, toast, updateUI } from './ui.ts';
import { initPointer } from './pointer.ts';
import { initLayout } from './layout.ts';
import { initSideWidth } from './sideWidth.ts';
import { initWhich } from './which.ts';
import { $ } from './util.ts';
import { draw2D, init2D, planEl } from './view2d.ts';
import { applyTheme3, init3D, resize3D, T3 } from './view3d.ts';

// the zones, the handles and the Лента с команди go by the last pointer (§16 т. 1)
initPointer(() => { rebuild(); updateUI(); }, () => toast('Режим писалка: чертае само писалката, а пръстите местят. Изключва се от бутона „Писалка“.'));
initWhich();
// Телефонна подредба (§16 т. 8–10): before the rail is built, since on a phone it has no drawing tools
initLayout(() => { buildRail(); renderSide(); setView(app.viewMode); requestAnimationFrame(() => { resize3D(); draw2D(); }); });
initSideWidth(() => renderSide());
init2D();
initPanel();
initGuide();
initChecks();
$('btnFirstSteps').onclick = () => openGuide('parvi-stapki', currentTab());
initUI();
loadPref();
// on a phone the Plan opens by default (§16 т. 8)
if (app.phone) app.viewMode = '2d';
const has3D = init3D();
if (!has3D) { app.viewMode = '2d'; app.split = false; }
new ResizeObserver(() => draw2D()).observe(planEl);
const onTheme = () => { readColors(); if (T3.ok) applyTheme3(); draw2D(); renderSide(); };
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', onTheme);
new MutationObserver(onTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
setView(app.viewMode);
requestAnimationFrame(() => { resize3D(); draw2D(); fitAll(); renderSide(); updateUI(); initProjects(); });
