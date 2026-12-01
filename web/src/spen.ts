// The S Pen test page (issue #66), served as /s-pen.html next to the app. It records
// pointer, key and page events on a 2D canvas and in a three.js scene, shows what
// spenReport.ts observes for each of the ten points, and copies or downloads the
// report as JSON for the issue.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  BROWSERS, browserOf, buildReport, createObserver, DEVICES, POINTS, reportFileName, RESULTS,
  type Answer, type Browser, type Env, type RecordedEvent, type Report, type Result, type Surface, type TestDevice, type Viewport,
} from './spenReport.ts';
import { $, downloadFile, esc } from './util.ts';

/** the tail of the log that goes into the report; the observer keeps the counts for the whole session */
const LOG_SIZE = 300;
const POINTER_EVENTS = [
  'pointerover', 'pointerenter', 'pointerdown', 'pointermove', 'pointerrawupdate',
  'pointerup', 'pointercancel', 'pointerout', 'pointerleave',
] as const;
const MEDIA = [
  '(hover: hover)', '(hover: none)', '(any-hover: hover)', '(any-hover: none)',
  '(pointer: fine)', '(pointer: coarse)', '(pointer: none)', '(any-pointer: fine)', '(any-pointer: coarse)',
];
const COLORS: Record<string, string> = { pen: '#2563eb', touch: '#c23b3b', mouse: '#2e8b57' };

const t0 = performance.now();
let observer = createObserver();
/** the last events except `pointerrawupdate`, which would drown them */
const log: RecordedEvent[] = [];
let eventCount = 0;
const viewports: Viewport[] = [];
const active = new Map<number, string>();
/** the log on the page is redrawn only when something other than a move came */
let logDirty = true;

const storage = {
  get(key: string): string | null { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string): void { try { localStorage.setItem(key, value); } catch { /* private mode: answers live only in the page */ } },
};

const deviceSel = $<HTMLSelectElement>('device');
const browserSel = $<HTMLSelectElement>('browser');
deviceSel.innerHTML = Object.entries(DEVICES).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
browserSel.innerHTML = Object.entries(BROWSERS).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
deviceSel.value = storage.get('electro.sPenTest.device') ?? (/Mobile/.test(navigator.userAgent) ? 's24' : 'tab');
// each browser has its own storage, so a corrected choice (e.g. a desktop user agent in DeX) can be kept
browserSel.value = storage.get('electro.sPenTest.browser') ?? browserOf(navigator.userAgent);

const answersKey = () => `electro.sPenTest.answers.${deviceSel.value}.${browserSel.value}`;
let answers: Partial<Record<number, Answer>> = {};
function loadAnswers(): void {
  try { answers = JSON.parse(storage.get(answersKey()) ?? '{}') as typeof answers; } catch { answers = {}; }
  renderPoints();
}
const saveAnswers = () => storage.set(answersKey(), JSON.stringify(answers));
deviceSel.addEventListener('change', () => { storage.set('electro.sPenTest.device', deviceSel.value); loadAnswers(); });
browserSel.addEventListener('change', () => { storage.set('electro.sPenTest.browser', browserSel.value); loadAnswers(); });

function record(e: RecordedEvent): void {
  observer.add(e);
  eventCount++;
  if (e.type === 'pointerrawupdate') return;
  log.push(e);
  if (log.length > LOG_SIZE) log.shift();
  logDirty = true;
}
const now = () => Math.round(performance.now() - t0);
const round3 = (v: number | undefined) => (v === undefined ? v : Math.round(v * 1000) / 1000);

// ---- pointers on the 2D canvas and in the 3D scene ----

const hoverBox = $('hoverBox');
function listen(surface: HTMLElement, name: Surface, onPointer?: (e: PointerEvent) => void): void {
  for (const type of POINTER_EVENTS) {
    surface.addEventListener(type, (ev) => {
      const e = ev as PointerEvent;
      // enter/leave do not bubble, but a capturing listener also sees the ones sent to the children
      if ((type === 'pointerenter' || type === 'pointerleave') && e.target !== surface) return;
      // and over/out come also when the pen moves between the children; keep only crossing the surface's border
      if ((type === 'pointerover' || type === 'pointerout') && e.relatedTarget instanceof Node && surface.contains(e.relatedTarget)) return;
      if (type === 'pointerdown') active.set(e.pointerId, e.pointerType);
      if (type === 'pointerup' || type === 'pointercancel') active.delete(e.pointerId);
      record({
        t: now(), type, surface: name,
        pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary,
        button: e.button, buttons: e.buttons, pressure: round3(e.pressure),
        tiltX: e.tiltX, tiltY: e.tiltY, altitudeAngle: round3((e as PointerEvent & { altitudeAngle?: number }).altitudeAngle),
        x: Math.round(e.clientX), y: Math.round(e.clientY), view: { width: window.innerWidth, height: window.innerHeight },
        coalesced: type === 'pointermove' && e.getCoalescedEvents ? e.getCoalescedEvents().length : undefined,
        hoverCss: name === '2d' && type === 'pointermove' ? hoverBox.matches(':hover') : undefined,
      });
      onPointer?.(e);
    }, { capture: true }); // before OrbitControls in 3D
  }
  surface.addEventListener('contextmenu', (ev) => {
    const e = ev as MouseEvent & { pointerType?: string };
    ev.preventDefault();
    record({ t: now(), type: 'contextmenu', surface: name, pointerType: e.pointerType, button: e.button, x: Math.round(e.clientX), y: Math.round(e.clientY) });
  }, { capture: true });
}

const surface2d = $('surface2d');
const cv = $<HTMLCanvasElement>('cv');
const ctx = cv.getContext('2d')!;
const last = new Map<number, { x: number; y: number }>();
function resize2d(): void {
  const r = cv.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
listen(surface2d, '2d', (e) => {
  if (e.type !== 'pointerdown' && e.type !== 'pointermove') { last.delete(e.pointerId); return; }
  const r = cv.getBoundingClientRect();
  const p = { x: e.clientX - r.left, y: e.clientY - r.top };
  const color = COLORS[e.pointerType] ?? '#888';
  if (e.buttons === 0) { // hover: a dot
    ctx.fillStyle = color; ctx.globalAlpha = 0.25;
    ctx.fillRect(p.x - 1, p.y - 1, 2, 2); ctx.globalAlpha = 1;
    return;
  }
  const from = last.get(e.pointerId) ?? p;
  ctx.strokeStyle = color; ctx.lineCap = 'round';
  ctx.lineWidth = 1 + 6 * (e.pressure || 0.5);
  ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(p.x, p.y); ctx.stroke();
  last.set(e.pointerId, p);
});
new ResizeObserver(resize2d).observe(cv);

const surface3d = $('surface3d');
let render3d: (() => void) | null = null;
function init3d(): void {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { surface3d.textContent = 'Няма WebGL.'; return; }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  surface3d.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xeef0f3);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(4, 3, 5);
  listen(surface3d, '3d');
  const controls = new OrbitControls(camera, renderer.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 1));
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xf08a24 })));
  scene.add(new THREE.GridHelper(10, 10));
  const resize = () => {
    const r = surface3d.getBoundingClientRect();
    if (!r.width || !r.height) return;
    renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(surface3d);
  render3d = () => { controls.update(); renderer.render(scene, camera); };
  (function loop() { requestAnimationFrame(loop); if (!surface3d.hidden) render3d?.(); })();
}

function show(which: Exclude<Surface, 'page'>): void {
  surface2d.hidden = which !== '2d';
  surface3d.hidden = which !== '3d';
  $('show2d').classList.toggle('on', which === '2d');
  $('show3d').classList.toggle('on', which === '3d');
  if (which === '3d' && !render3d) init3d();
}
$('show2d').addEventListener('click', () => show('2d'));
$('show3d').addEventListener('click', () => show('3d'));

// ---- keys and the page (DeX: Esc as Back, right button minimising, window size) ----

window.addEventListener('keydown', (e) => {
  record({ t: now(), type: 'keydown', surface: 'page', key: e.key, shiftKey: e.shiftKey });
  const inField = e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  // on purpose: Tab must not move the focus and Esc must not leave fullscreen, so we see whether they arrive (point 10)
  if (!inField && (e.key === 'Tab' || e.key === 'Escape')) e.preventDefault();
});
// one history entry to step back into, so a Back from Esc or a system action shows as popstate instead of leaving
history.pushState({ sPenTest: true }, '');
window.addEventListener('popstate', () => {
  record({ t: now(), type: 'popstate', surface: 'page' });
  history.pushState({ sPenTest: true }, '');
  toast('Дойде „назад“ (popstate)');
});
document.addEventListener('visibilitychange', () => record({ t: now(), type: `visibilitychange:${document.visibilityState}`, surface: 'page' }));

function noteViewport(): void {
  const v = { width: window.innerWidth, height: window.innerHeight, fullscreen: !!document.fullscreenElement };
  if (!viewports.some((w) => w.width === v.width && w.height === v.height && w.fullscreen === v.fullscreen)) viewports.push(v);
}
window.addEventListener('resize', noteViewport);
document.addEventListener('fullscreenchange', noteViewport);
noteViewport();
// the visible canvas goes fullscreen, so a stroke can start at every edge of the screen (point 8)
$('fullscreen').addEventListener('click', () => {
  const surface = surface2d.hidden ? surface3d : surface2d;
  void surface.requestFullscreen?.().catch(() => toast('Браузърът не позволи цял екран'));
});
document.querySelectorAll('.fsExit').forEach((b) => b.addEventListener('click', () => void document.exitFullscreen()));

// ---- environment and media ----

function env(): Env {
  const nav = navigator as Navigator & { userAgentData?: { brands: unknown; mobile: boolean; platform: string } };
  return {
    userAgent: navigator.userAgent,
    userAgentData: nav.userAgentData ? { brands: nav.userAgentData.brands, mobile: nav.userAgentData.mobile, platform: nav.userAgentData.platform } : null,
    secureContext: window.isSecureContext,
    pointerrawupdate: 'onpointerrawupdate' in window,
    devicePixelRatio: window.devicePixelRatio,
    maxTouchPoints: navigator.maxTouchPoints,
    screen: { width: screen.width, height: screen.height },
    orientation: screen.orientation?.type,
  };
}
const media = () => Object.fromEntries(MEDIA.map((q) => [q, matchMedia(q).matches]));
function renderMedia(): void {
  $('media').innerHTML = Object.entries(media())
    .map(([q, m]) => `<tr><td>${esc(q)}</td><td class="${m ? 'yes' : ''}">${m ? 'да' : 'не'}</td></tr>`).join('');
}
for (const q of MEDIA) matchMedia(q).addEventListener('change', renderMedia);
renderMedia();

// ---- the ten points ----

function renderPoints(): void {
  $('points').innerHTML = POINTS.map((p) => {
    const a = answers[p.n];
    const options = Object.entries(RESULTS)
      .map(([v, l]) => `<option value="${v}"${(a?.result ?? 'untested') === v ? ' selected' : ''}>${esc(l)}</option>`).join('');
    return `<div class="point" data-n="${p.n}">
      <h3>${p.n}. ${esc(p.title)}</h3>
      <p>${esc(p.how)}</p>
      <p class="exp">Очаквано: ${esc(p.expected)}</p>
      <select aria-label="Резултат за точка ${p.n}">${options}</select>
      <textarea aria-label="Бележки за точка ${p.n}" placeholder="Какво се вижда (разстояние, настройки, браузър)">${esc(a?.notes ?? '')}</textarea>
      <pre class="obs"></pre>
    </div>`;
  }).join('');
}
$('points').addEventListener('input', (ev) => {
  const card = (ev.target as HTMLElement).closest<HTMLElement>('.point');
  if (!card) return;
  const n = Number(card.dataset.n);
  answers[n] = {
    result: card.querySelector('select')!.value as Result,
    notes: card.querySelector('textarea')!.value,
  };
  saveAnswers();
});

function report(): Report {
  return buildReport({
    device: deviceSel.value as TestDevice,
    browser: browserSel.value as Browser,
    createdAt: new Date().toISOString(),
    env: env(),
    media: media(),
    viewports,
    answers,
    observed: observer.result(),
    log,
  });
}

function renderLive(): void {
  const r = report();
  document.querySelectorAll<HTMLElement>('.point').forEach((card) => {
    const p = r.points.find((q) => q.n === Number(card.dataset.n));
    card.querySelector('.obs')!.textContent = JSON.stringify(p?.observed);
  });
  const types = [...active.values()].reduce<Record<string, number>>((m, t) => ({ ...m, [t]: (m[t] ?? 0) + 1 }), {});
  $('status').textContent = [
    `HTTPS (secure context): ${window.isSecureContext ? 'да' : 'НЕ, pointerrawupdate няма да дойде'}`,
    `прозорец: ${window.innerWidth}×${window.innerHeight} CSS px, DPR ${window.devicePixelRatio}`,
    `натиснати: ${Object.entries(types).map(([t, c]) => `${t} ${c}`).join(', ') || 'няма'}`,
    `събития: ${eventCount}`,
  ].join(' · ');
  if (logDirty) {
    logDirty = false;
    $('log').textContent = log.slice(-60).reverse().map(line).join('\n');
  }
}
function line(e: RecordedEvent): string {
  const parts = [`${e.t}ms`, e.surface, e.type];
  if (e.pointerType !== undefined) parts.push(`${e.pointerType}#${e.pointerId ?? ''} ${e.isPrimary ? 'primary' : ''}`);
  if (e.button !== undefined) parts.push(`button ${e.button}/${e.buttons ?? ''}`);
  if (e.pressure !== undefined) parts.push(`p ${e.pressure.toFixed(2)} tilt ${e.tiltX ?? ''}/${e.tiltY ?? ''}`);
  if (e.key !== undefined) parts.push(`key ${e.key}`);
  if (e.x !== undefined) parts.push(`@${e.x},${e.y}`);
  return parts.join(' ');
}
setInterval(renderLive, 500);

// ---- copy, download, clear ----

let toastTimer = 0;
function toast(text: string): void {
  const el = $('toast');
  el.textContent = text; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2500);
}
$('copy').addEventListener('click', async () => {
  const text = JSON.stringify(report(), null, 2);
  try {
    await navigator.clipboard.writeText(text);
    toast('JSON е копиран');
  } catch {
    toast('Копирането не стана; ползвайте „Свали JSON“');
  }
});
$('download').addEventListener('click', () => {
  const r = report();
  downloadFile(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }), reportFileName(r));
});
$('clear').addEventListener('click', () => {
  observer = createObserver();
  log.length = 0; eventCount = 0; logDirty = true;
  viewports.length = 0; noteViewport();
  ctx.clearRect(0, 0, cv.width, cv.height);
  toast('Записът е изчистен; отговорите остават');
});

loadAnswers();
renderLive();
