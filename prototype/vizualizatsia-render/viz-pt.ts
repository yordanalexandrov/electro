// @ts-nocheck
// PROTOTYPE for #161, throwaway: three looks of „Визуализация“ on /prototype-viz.html, switchable via ?variant=A|B|C.
// The flat is the furnished one of server/trial/flats.ts, with invented lamps, Рамки and групи. Nothing is stored.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/examples/jsm/postprocessing/SSAOPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { WebGLPathTracer, GradientEquirectTexture, DenoiseMaterial } from 'three-gpu-pathtracer';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

THREE.ColorManagement.enabled = false;
const NAMES = { A: 'Бял макет', B: 'Отвътре, с материали', C: 'Нощна схема' }, KEYS = Object.keys(NAMES);
const q = new URLSearchParams(location.search), V = NAMES[q.get('variant')] ? q.get('variant') : 'A';
const $ = (id) => document.getElementById(id), stage = $('stage'), ui = $('ui');

// ---- the flat (plan metres: x right, y down; z up)
const H = 2.6;
const walls = [[0,0,9,0,.25],[9,0,9,7,.25],[9,7,0,7,.25],[0,7,0,0,.25],[5,0,5,7,.12],[0,3.8,5,3.8,.12],[5,2.6,9,2.6,.12],[5,5,9,5,.12],[7.4,5,7.4,7,.12]];
const doors = [[1,3.8/7,.9,2.05],[4,3.2/7,.8,2.05],[4,4.4/7,.8,2.05],[6,.2,.8,2.05],[7,.3,.7,2.05],[7,.8,.7,2.05],[0,2.5/9,1.8,1.4,.9],[0,7/9,1.2,1.2,1.1],[3,1.6/7,1.6,1.4,.9]];
const rooms = [['Хол','wood',0,0,5,3.8],['Спалня','wood',0,3.8,5,7],['Кухня','tile',5,0,9,2.6],['Коридор','tile',5,2.6,9,5],['Баня','dark',5,5,7.4,7],['Дрешник','wood',7.4,5,9,7]];
const furniture = [['Диван',1.2,3.25,2.2,.9,.8],['ТВ шкаф',2.5,.35,1.8,.4,.5],['Маса',3.6,1.9,1.2,.8,.75],['Легло',2.5,5.85,1.6,2,.5],['Гардероб',4.6,6.05,.6,1.6,2.2],['Мивка',7,.45,.8,.6,.9],['Котлон',8.5,1.3,.6,.6,.9],['Хладилник',5.45,.45,.6,.6,1.8],['Вана',5.45,6.05,.7,1.6,.55],['Мивка баня',7.05,5.9,.45,.55,.85],['Пералня',7,6.5,.6,.6,.85]];
const groups = [['Диван','#ffb02e'],['Маса','#ff6b57'],['Кухня','#3fc97c'],['Спалня','#4aa8ff'],['Коридор','#c77dff'],['Баня','#2fd6d0'],['Дрешник','#f2e14c']].map(([name, color]) => ({ name: 'Група ' + name, color, on: true }));
// [x, y, W, група, height of the ceiling there]
const lamps = [[1.3,2.3,15,0],[3.6,1.9,15,1],[6.2,1.35,12,2],[7.9,1.35,12,2],[2.5,5.4,18,3],[6.1,3.8,10,4],[8.1,3.8,10,4],[6.2,6,12,5,2.35],[8.2,6,8,6],[.7,.8,15,null]].map(([x, y, w, g, h = H], i) => ({ x, y, w, g, h, name: 'Л' + (i + 1) }));
// [x, y, facing x, facing y, the група of every Клавиш]
const frames = [[4.94,2.6,-1,0,[0,1]],[4.94,4.95,-1,0,[3]],[8.875,4.45,-1,0,[4]],[5.06,3.8,1,0,[4]],[6.35,2.54,0,-1,[2]],[6.75,4.94,0,-1,[5]],[7.68,4.94,0,-1,[6]]];
const sockets = [[1.35,.125,0,1,.3],[3.7,.125,0,1,.3],[6.3,.125,0,1,1.1],[1.4,6.875,0,-1,.6],[3.6,6.875,0,-1,.6],[5.06,4.75,1,0,.3]];

// ---- renderer: beauty + SSAO, then tone mapping (ACES) and sRGB in one last pass
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
stage.insertBefore(renderer.domElement, ui); const el = renderer.domElement;
const small = Math.min(innerWidth, innerHeight) < 600, MAX = Math.min(small ? 3 : 8, renderer.capabilities.maxTextures - 4);
renderer.setPixelRatio(small ? 1.5 : Math.max(1.5, Math.min(2, devicePixelRatio)));
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, .1, 60);
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RGBAFormat }));
let ssao = null;
if (V !== 'C' && !small) {
  ssao = new SSAOPass(scene, camera, 4, 4); ssao.kernelRadius = .35; ssao.minDistance = .0009; ssao.maxDistance = .006; ssao.normalRenderTarget.texture.type = THREE.HalfFloatType;
  composer.addPass(new RenderPass(scene, camera)); ssao.normalRenderTarget.depthTexture.type = THREE.UnsignedIntType; composer.addPass(ssao);
} else composer.addPass(new RenderPass(scene, camera));
const out = new ShaderPass({ uniforms: { tDiffuse: { value: null }, exposure: { value: 1 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D tDiffuse;uniform float exposure;varying vec2 v;
  vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
  void main(){vec3 c=aces(texture2D(tDiffuse,v).rgb*exposure);c=mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));
  c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;gl_FragColor=vec4(c,1.);}` });
composer.addPass(out);

// ---- materials
const lin = (c) => new THREE.Color(c).convertSRGBToLinear();
const std = (c, roughness = .85, extra = {}) => new THREE.MeshStandardMaterial({ color: lin(c), roughness, metalness: 0, ...extra });
function tex(draw, metres) { const c = document.createElement('canvas'); c.width = c.height = 1024; draw(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / metres, 1 / metres); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const wood = () => tex((g) => { for (let r = 0; r < 8; r++) { const off = rnd() * 1024; for (let k = -1; k < 2; k++) { const x = off + k * 1024 - 512 * (r % 2), l = 27 + rnd() * 0; const s = 50 + (r * 37 % 11); g.fillStyle = `hsl(${29 + r % 3},${34 + r % 5}%,${s}%)`; g.fillRect(x, r * 128, 1024, 128); g.fillStyle = '#4a321d'; g.fillRect(x, r * 128, 3, 128); } for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(70,40,15,${rnd() * .1})`; g.fillRect(rnd() * 1024, r * 128 + rnd() * 126, 100 + rnd() * 500, 1 + rnd() * 2); } g.fillStyle = '#4a321d99'; g.fillRect(0, r * 128, 1024, 2); } }, 1.4);
const tiles = (a, b) => tex((g) => { g.fillStyle = b; g.fillRect(0, 0, 1024, 1024); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = a; g.fillRect(i * 512 + 3, j * 512 + 3, 506, 506); for (let n = 0; n < 500; n++) { g.fillStyle = `rgba(255,255,255,${rnd() * .06})`; g.fillRect(i * 512 + 3 + rnd() * 460, j * 512 + 3 + rnd() * 460, 40 * rnd(), 40 * rnd()); } } }, 1.2);
const white = std(V === 'C' ? '#59606e' : '#efece5'), box = std(V === 'C' ? '#6b7382' : '#dcd8cf'), plate = std('#ffffff', .4), dark = std('#2c3036', .5), metal = std('#a9adb2', .35, { metalness: .6 });
const floors = V === 'B' ? { wood: std('#ffffff', .55, { map: wood() }), tile: std('#ffffff', .4, { map: tiles('#c9c4ba', '#918b80') }), dark: std('#ffffff', .35, { map: tiles('#6f7b80', '#434c50') }) }
  : (() => { const m = std(V === 'C' ? '#3d434f' : '#cdb595', .75); return { wood: m, tile: m, dark: m }; })();

// ---- geometry
const G = { box: new THREE.BoxGeometry(1, 1, 1), sph: new THREE.SphereGeometry(1, 24, 16), cyl: new THREE.CylinderGeometry(1, 1, 1, 24) };
const picks = [], hits = [], casters = [];
function add(geo, mat, x, y, z, sx, sy, sz, o = {}) { const m = new THREE.Mesh(geo, mat); m.position.set(x, z, y); m.scale.set(sx, sz, sy); m.castShadow = o.cast ?? true; m.receiveShadow = true; if (o.ud) m.userData = o.ud; if (o.rot) m.rotation.y = o.rot; if (o.hit) { m.layers.set(1); m.castShadow = false; hits.push(m); } (o.to || scene).add(m); if (!o.nopick) picks.push(m); return m; }
const B3 = (mat, x, y, z0, w, d, h, o) => add(G.box, mat, x, y, z0 + h / 2, w, d, h, o);
const CUT = V === 'C' ? 1.15 : H;
const casterMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
walls.forEach(([x1, y1, x2, y2, th], i) => {
  const L = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / L, uy = (y2 - y1) / L, rot = -Math.atan2(uy, ux);
  const ops = doors.filter((o) => o[0] === i).map(([, t, w, h, z = 0]) => ({ a: t * L - w / 2, b: t * L + w / 2, z, top: z + h, w, h })).sort((p, r) => p.a - r.a);
  const ps = []; let cur = -th / 2 + .001 * i;
  for (const o of ops) { ps.push([cur, o.a, 0, H]); ps.push([o.a, o.b, o.top, H]); if (o.z) ps.push([o.a, o.b, 0, o.z]); cur = o.b; }
  ps.push([cur, L + th / 2 - .001 * i, 0, H]);
  const at = (u) => [x1 + ux * u, y1 + uy * u];
  for (const [a, b, z0, z1] of ps) {
    const [x, y] = at((a + b) / 2), top = Math.min(z1, CUT);
    if (top > z0) B3(white, x, y, z0, b - a, th - .0006 * i, top - z0 - (V === 'C' ? 0 : .001 * i), { rot, cast: V !== 'C' });
    if (V === 'C') casters.push(B3(casterMat, x, y, z0, b - a, th, z1 - z0, { rot, nopick: true }));
  }
  if (V !== 'C') for (const o of ops) if (o.z) {
    const [x, y] = at((o.a + o.b) / 2), fr = plate, f = .05;
    const part = (u, z0, w, h, d = .07) => { const [px, py] = at(u); B3(fr, px, py, z0, w, d, h, { rot }); };
    part((o.a + o.b) / 2, o.z, o.w, f); part((o.a + o.b) / 2, o.top - f, o.w, f); part(o.a + f / 2, o.z, f, o.h); part(o.b - f / 2, o.z, f, o.h); part((o.a + o.b) / 2, o.z, f, o.h);
    B3(new THREE.MeshStandardMaterial({ color: lin('#a9cbe0'), transparent: true, opacity: .16, roughness: .05, depthWrite: false }), x, y, o.z, o.w, .01, o.h, { rot, cast: false, nopick: true });
  }
});
const plane = (x0, y0, x1, y1, z, mat, down) => { const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, x0 + uv.getX(i) * (x1 - x0), y0 + uv.getY(i) * (y1 - y0)); const m = new THREE.Mesh(geo, mat); m.rotation.x = down ? Math.PI / 2 : -Math.PI / 2; m.position.set((x0 + x1) / 2, z, (y0 + y1) / 2); m.receiveShadow = true; scene.add(m); return m; };
B3(white, 4.5, 3.5, -.2, 9.25, 7.25, .195, { nopick: true });
const ceilings = [];
for (const [name, f, x0, y0, x1, y1] of rooms) { const m = plane(x0, y0, x1, y1, .002, floors[f]); m.userData = { floor: true, room: name }; picks.push(m); if (V !== 'C') { const c = plane(x0, y0, x1, y1, name === 'Баня' ? 2.35 : H - .002, white, true); ceilings.push(c); picks.push(c); } }

const fab = std('#8d9a93', .95), cush = std('#c98f5e', .95), oak = std('#b98d5f', .6), linen = std('#eeeae0', .95), blanket = std('#6f8496', .95);
for (const [n, x, y, w, d, h] of furniture) {
  const b = (m, dx, dy, z, ww, dd, hh) => B3(m, x + dx, y + dy, z, ww, dd, hh);
  if (V !== 'B') b(box, 0, 0, .004, w, d, h);
  else if (n === 'Диван') { b(fab, 0, 0, .1, w, d, .3); b(fab, 0, d / 2 - .11, .4, w, .22, h - .4); for (const s of [-1, 1]) { b(fab, s * (w / 2 - .1), 0, .4, .2, d, .2); b(std('#9aa79f', .95), s * .45, -.1, .4, .88, .66, .13); b(cush, s * .62, .2, .53, .42, .14, .34); } }
  else if (n === 'Легло') { b(oak, 0, 0, .08, w, d, .2); b(oak, 0, d / 2 - .03, .1, w + .1, .06, .95); b(linen, 0, -.03, .28, w - .06, d - .1, .22); b(blanket, 0, -.32, .5, w - .02, 1.32, .035); for (const s of [-1, 1]) b(plate, s * .38, .68, .5, .62, .4, .12); }
  else if (n === 'Маса') { b(oak, 0, 0, h - .04, w, d, .04); for (const s of [-1, 1]) for (const t of [-1, 1]) { b(oak, s * (w / 2 - .06), t * (d / 2 - .06), 0, .05, .05, h - .04); const cy = t * .56, cx = s * .3; b(dark, cx, cy, .43, .4, .4, .04); b(dark, cx, cy + t * .18, .47, .4, .03, .4); for (const p of [-1, 1]) for (const r of [-1, 1]) b(dark, cx + p * .17, cy + r * .17, 0, .03, .03, .43); } }
  else if (n === 'Вана') { b(plate, 0, 0, 0, w, d, .12); for (const s of [-1, 1]) { b(plate, s * (w / 2 - .04), 0, .1, .08, d, h - .1); b(plate, 0, s * (d / 2 - .04), .1, w, .08, h - .1); } }
  else if (n === 'Гардероб') { b(linen, 0, 0, 0, w, d, h); for (const s of [-1, 1]) { b(oak, -w / 2 - .008, s * d / 4, .06, .016, d / 2 - .02, h - .1); b(dark, -w / 2 - .025, s * .06, 1, .02, .015, .25); } }
  else if (n === 'Котлон') { b(linen, 0, 0, 0, w, d, h - .03); b(dark, 0, 0, h - .03, w, d, .035); b(dark, -w / 2 - .005, 0, .25, .02, .5, .45); }
  else if (n.startsWith('Мивка')) { b(n === 'Мивка' ? linen : oak, 0, 0, .06, w, d, h - .1); b(plate, 0, 0, h - .04, w + .02, d + .02, .04); b(metal, 0, 0, h - .001, w * .6, d * .6, .006); b(metal, n === 'Мивка' ? 0 : .18, n === 'Мивка' ? -.24 : 0, h, .03, .03, .25); }
  else if (n === 'Хладилник') { b(metal, 0, 0, 0, w, d, h); b(dark, 0, d / 2, 1.15, w, .006, .012); b(dark, -.22, d / 2 + .02, .75, .02, .02, .3); }
  else if (n === 'Пералня') { b(plate, 0, 0, 0, w, d, h); const m = add(G.cyl, dark, x - w / 2 - .01, y, .42, .19, .19, .03); m.rotation.z = Math.PI / 2; m.scale.set(.19, .03, .19); }
  else { b(oak, 0, 0, .1, w, d, h - .1); b(dark, 0, -.1, h + .25, 1.25, .04, .7); }
}

// ---- lamps, Рамки, the Табло
const hit = new THREE.MeshBasicMaterial();
for (const l of lamps) {
  l.z = l.h - (V === 'C' ? .45 : .38); const c = V === 'C' && l.g != null ? groups[l.g].color : '#ffd9a0';
  l.mat = new THREE.MeshStandardMaterial({ color: lin(V === 'C' ? '#555b66' : '#e9e4da'), emissive: lin(c), emissiveIntensity: 0, roughness: .6 });
  if (V !== 'C') { add(G.cyl, dark, l.x, l.y, (l.z + l.h) / 2, .006, .006, l.h - l.z, { cast: false }); add(G.cyl, dark, l.x, l.y, l.h - .012, .05, .05, .024, { cast: false }); }
  add(G.sph, l.mat, l.x, l.y, l.z, .095, .095, .095, { cast: false, ud: { lamp: l } }); add(G.sph, hit, l.x, l.y, l.z, .2, .2, .2, { hit: true, ud: { lamp: l } });
}
const keyMats = [];
for (const [x, y, nx, ny, gs] of frames) {
  const rot = Math.atan2(nx, ny), big = V === 'C' ? 2 : 1, z = 1.05 - .043 * big, at = (o, k) => [x + nx * o + ny * k, y + ny * o - nx * k];
  { const [px, py] = at(.005, 0); B3(plate, px, py, z, .086 * big, .012, .086 * big, { rot, cast: false }); }
  gs.forEach((g, i) => { const w = .066 * big / gs.length, k = (i - (gs.length - 1) / 2) * w, m = std('#ffffff', .4, { emissive: lin(V === 'C' ? groups[g].color : '#ffa34a') }); keyMats.push([m, g]);
    const [px, py] = at(.015, k); B3(plate, px, py, z + .01 * big, w - .003, .012, .066 * big, { rot, cast: false, ud: { key: g } });
    const [dx, dy] = at(.022, k); B3(m, dx, dy, z + .016 * big, V === 'C' ? w - .01 : .008, .003, V === 'C' ? .05 * big : .004, { rot, cast: false, ud: { key: g } });
    const [hx, hy] = at(.05, k * 1.7); B3(hit, hx, hy, z - .06, .16 / gs.length * big, .1, .2 * big, { rot, hit: true, ud: { key: g } }); });
}
if (V !== 'C') for (const [x, y, nx, ny, z] of sockets) { const rot = Math.atan2(nx, ny); B3(plate, x + nx * .005, y + ny * .005, z, .082, .012, .082, { rot, cast: false }); const m = add(G.cyl, box, x + nx * .013, y + ny * .013, z + .041, .026, .026, .006, { cast: false }); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(nx, 0, ny)); m.scale.set(.026, .006, .026); }
B3(plate, 8.4, 2.68, 1.4, .36, .05, .5);
// C: an arc from every Клавиш to its lamps
const arcs = [];
if (V === 'C') for (const [x, y, nx, ny, gs] of frames) gs.forEach((g) => lamps.filter((l) => l.g === g).forEach((l) => {
  const a = new THREE.Vector3(x + nx * .04, 1.1, y + ny * .04), b = new THREE.Vector3(l.x, l.z, l.y), mid = a.clone().lerp(b, .5); mid.y = 2.75;
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(a, mid, b), 40, .012, 8), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: lin(groups[g].color), transparent: true })); scene.add(m); arcs.push([m, g]);
}));

// ---- light: the sun, the sky, and a fixed pool of shadow-casting lamps
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); scene.add(hemi);
const sun = new THREE.DirectionalLight(lin('#fff0d8'), 0); sun.position.set(-1.5, 9, -7); sun.target.position.set(4.5, 0, 3.5); scene.add(sun, sun.target);
sun.castShadow = V !== 'C'; Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 25 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 3; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02;
const pool = Array.from({ length: MAX }, () => { const p = new THREE.PointLight(0xffffff, 0, 0, 2); p.castShadow = true; p.shadow.mapSize.set(small ? 256 : 512, small ? 256 : 512); p.shadow.camera.near = .1; p.shadow.camera.far = 12; p.shadow.radius = 3; p.shadow.bias = -.004; p.shadow.normalBias = .03; scene.add(p); return p; });
let evening = true, inside = false, dirty = true;
const ref = () => (inside ? camera.position : controls.target);
function light() {
  const lit = lamps.filter((l) => l.g != null && groups[l.g].on), r = ref();
  const near = lit.slice().sort((a, b) => Math.hypot(a.x - r.x, a.y - r.z) - Math.hypot(b.x - r.x, b.y - r.z)).slice(0, MAX);
  pool.forEach((p, i) => { const l = near[i]; p.intensity = l ? l.w * (V === 'C' ? 2.6 : 1.5) * (evening ? 1 : .15) : 0; if (l) { p.position.set(l.x, l.z, l.y); p.color.copy(lin(V === 'C' ? groups[l.g].color : '#ffdcb4')); } });
  for (const l of lamps) l.mat.emissiveIntensity = l.g != null && groups[l.g].on ? (V === 'C' ? 4 : 7) : 0;
  for (const [m, g] of keyMats) m.emissiveIntensity = V === 'C' ? (groups[g].on ? 2 : .12) : groups[g].on ? 1.5 : 0;
  for (const [m, g] of arcs) m.material.opacity = groups[g].on ? .9 : .13;
  const fill = near.length / Math.max(1, MAX);
  if (V === 'C') { hemi.color = lin('#8796c4'); hemi.groundColor = lin('#30374a'); hemi.intensity = 3; sun.intensity = 0; scene.background = lin('#262c3a'); }
  else if (evening) { hemi.color = lin('#cdbfae'); hemi.groundColor = lin('#a78e72'); hemi.intensity = .15 + .8 * fill; sun.intensity = 0; scene.background = lin(inside ? '#2b3a5c' : '#3a4256'); }
  else { hemi.color = lin('#eef4ff'); hemi.groundColor = lin('#d8cbb8'); hemi.intensity = inside ? 2.3 : 2.6; sun.intensity = inside ? 9 : 3.6; scene.background = lin(inside ? '#e4f1fb' : '#eef0f3').multiplyScalar(inside ? 2.6 : 1.9); }
  for (const c of ceilings) c.castShadow = inside;
  out.uniforms.exposure.value = V === 'C' ? .8 : evening ? .5 : .55;
  renderer.shadowMap.needsUpdate = true; dirty = true;
  $('stat').textContent = lit.length ? `Светят ${lit.length} лампи: ${near.length} осветяват` + (lit.length > near.length ? `, ${lit.length - near.length} само като крушка` : '') : 'Няма светнали лампи';
  document.querySelectorAll('[data-g]').forEach((b) => { const on = groups[b.dataset.g].on; b.setAttribute('aria-pressed', on); b.lastElementChild.textContent = on ? 'свети' : 'изкл.'; b.style.opacity = on ? 1 : .6; });
  document.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', (b.dataset.t === 'eve') === evening));
}
let timer; function say(t) { const m = $('msg'); m.textContent = t; m.style.opacity = 1; clearTimeout(timer); timer = setTimeout(() => m.style.opacity = 0, 2200); }
function flip(g) { if (g == null) return say('Лампата не е в Осветителна група, затова не светва'); groups[g].on = !groups[g].on; say(`${groups[g].name}: ${groups[g].on ? 'включена' : 'изключена'}`); light(); }
const all = (on) => { groups.forEach((g) => g.on = on); light(); };

// ---- camera: orbit from outside, or standing at 1.60 m
const controls = new OrbitControls(camera, el); controls.enableDamping = true; controls.maxPolarAngle = 1.45; controls.minDistance = 2; controls.maxDistance = 28; controls.addEventListener('change', () => { dirty = true; });
let yaw = 0, pitch = 0;
const aim = () => { camera.rotation.set(pitch, yaw, 0, 'YXZ'); dirty = true; };
function outsideView() { inside = false; controls.enabled = true; camera.fov = 42; const k = Math.max(1, 1.25 / camera.aspect); controls.target.set(4.5, .3, 3.6); camera.position.set(4.5 + (V === 'C' ? 1.5 : .6) * k, (V === 'C' ? 9.5 : 11) * k, 3.6 + (V === 'C' ? 8.8 : 7.2) * k); camera.updateProjectionMatrix(); controls.update(); sync(); light(); }
function stand(x, y, tx, ty) { inside = true; controls.enabled = false; camera.fov = camera.aspect < 1 ? 80 : 66; camera.updateProjectionMatrix(); camera.position.set(x, 1.6, y); if (tx != null) { yaw = Math.atan2(x - tx, y - ty); pitch = -.1; } aim(); sync(); light(); }
const spots = { 'Хол': [.55, .5, 4.4, 3.4], 'Спалня': [.5, 4.2, 4, 6.6], 'Кухня': [5.4, 2.2, 8.6, .4], 'Коридор': [8.4, 4.6, 5.2, 3.3], 'Баня': [7, 5.35, 5.4, 6.7] };
const ray = new THREE.Raycaster(); ray.layers.enableAll();
let press = null, last = { t: 0, x: 0, y: 0 };
el.addEventListener('pointerdown', (e) => { press = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, moved: false }; if (inside) el.setPointerCapture(e.pointerId); });
el.addEventListener('pointermove', (e) => { if (!press) return; if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) press.moved = true; if (inside && press.moved) { yaw += (e.clientX - press.px) * .0035; pitch = Math.max(-1.2, Math.min(1.2, pitch + (e.clientY - press.py) * .0035)); aim(); } press.px = e.clientX; press.py = e.clientY; });
el.addEventListener('pointercancel', () => { press = null; });
el.addEventListener('pointerup', (e) => {
  const p = press; press = null; if (!p || p.moved || e.button) return;
  const r = el.getBoundingClientRect(); ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: 1 - (e.clientY - r.top) / r.height * 2 }, camera);
  const h = ray.intersectObjects(picks, false)[0], u = h?.object.userData ?? {}, now = performance.now();
  if (u.lamp) return flip(u.lamp.g); if (u.key != null) return flip(u.key);
  const dbl = now - last.t < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 25; last = { t: now, x: e.clientX, y: e.clientY };
  if (dbl && u.floor && V !== 'C') { last.t = 0; inside ? stand(h.point.x, h.point.z) : stand(h.point.x, h.point.z, 4.5 + (h.point.x > 4.5 ? 4 : -4), h.point.z + .8); }
});

// ---- the three layouts
const btn = (label, fn, attrs = '') => { const b = document.createElement('button'); b.innerHTML = label; for (const a of attrs.split(' ').filter(Boolean)) { const [k, v] = a.split('='); b.setAttribute(k, v); } b.onclick = fn; return b; };
const row = (id, ...bs) => { const d = document.createElement('div'); d.id = id; d.className = 'row'; d.append(...bs); ui.append(d); return d; };
const setEve = (v) => { evening = v; light(); };
const dayEve = () => [btn('Ден', () => setEve(false), 'data-t=day'), btn('Вечер', () => setEve(true), 'data-t=eve')];
function picture() { const pr = renderer.getPixelRatio(); size(pr * 2); composer.render(); el.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Визуализация.png'; a.click(); size(pr); }); }
let top;
if (V === 'A') row('barA', ...dayEve(), btn('Включи всички', () => all(true)), btn('Изгаси всички', () => all(false)), top = btn('Отгоре', outsideView), btn('Запази като картинка', picture));
if (V === 'B') { row('topB', ...dayEve(), btn('Изгаси всички', () => all(false)), btn('Включи всички', () => all(true))); row('roomsB', ...Object.entries(spots).map(([n, s]) => btn(n, () => { stand(...s); mark(n); })), btn('Отгоре', () => { outsideView(); mark('Отгоре'); })); }
if (V === 'C') { const p = document.createElement('aside'); p.id = 'panelC'; p.innerHTML = '<h2>Осветителни групи</h2>'; groups.forEach((g, i) => { const n = frames.filter((f) => f[4].includes(i)).length, k = lamps.filter((l) => l.g === i).length; p.append(btn(`<i style="background:${g.color}"></i><span>${g.name}<small>${k} ${k === 1 ? 'лампа' : 'лампи'}, ${n === 1 ? 'обикновено управление' : 'девиаторно, 2 места'}</small></span><b></b>`, () => flip(i), 'data-g=' + i)); }); p.append(btn('<i></i><span>Включи всички</span><span></span>', () => all(true)), btn('<i></i><span>Изгаси всички</span><span></span>', () => all(false))); $('body').append(p); }
function mark(n) { document.querySelectorAll('#roomsB button').forEach((b) => b.classList.toggle('on', b.textContent === n)); }
function sync() { if (top) top.hidden = !inside; }
$('vname').textContent = `${V}: ${NAMES[V]}`;
const go = (d) => { const u = new URL(location.href); u.search = '?variant=' + KEYS[(KEYS.indexOf(V) + d + 3) % 3]; location.replace(u); };
$('prev').onclick = () => go(-1); $('next').onclick = () => go(1);
addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1); });

function size(pr = renderer.getPixelRatio()) { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setPixelRatio(pr); renderer.setSize(w, h, false); composer.setPixelRatio(pr); composer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); dirty = true; }
size(); if (V === 'B') { stand(...spots['Хол']); mark('Хол'); } else outsideView();
new ResizeObserver(() => size()).observe(stage);
// for screenshots: ?day, ?room=Хол
if (q.has('day')) setEve(false); if (spots[q.get('room')]) { stand(...spots[q.get('room')]); mark(q.get('room')); }
// ---- „Рендер“: the same scene, path traced. Every pass adds one sample a pixel; a change shows the live view and starts over.
const DONE = +(q.get('samples') || 100), quad = new FullScreenQuad(out.material);
let pt = null, tracing = false, stale = 0, sceneFor = null, t0 = 0, spent = 0;
const lampLights = lamps.map(() => new THREE.PointLight(0xffffff, 0, 0, 2)), ptSun = new THREE.DirectionalLight(sun.color, 0);
const sky = new GradientEquirectTexture(64); sky.exponent = 1;
const active = () => [...lampLights, ptSun].filter((l) => l.intensity > 0);
function withPt(fn) { // the scene as the path tracer needs it: real lamps, no helpers
  const off = [...hits, ...casters, ...pool, hemi, sun, ...(inside ? [] : ceilings)]; off.forEach((o) => o.visible = false); const on = active(); scene.add(...on);
  try { return fn(); } finally { off.forEach((o) => o.visible = true); scene.remove(...on); }
}
function start() {
  if (!pt) { pt = new WebGLPathTracer(renderer); pt.renderToCanvas = false; pt.rasterizeScene = false; pt.renderDelay = 0; pt.minSamples = 1; pt.bounces = 6; pt.filterGlossyFactor = .5; pt.tiles.set(2, 2); }
  pt.renderScale = 1 / renderer.getPixelRatio() * (small ? .75 : 1);
  for (const l of lamps) { l.mat.castShadow = false; }
  for (const c of ceilings) { if (c.material === white) c.material = white.clone(); c.material.side = inside ? THREE.DoubleSide : THREE.FrontSide; }
  lamps.forEach((l, i) => { const p = lampLights[i], on = l.g != null && groups[l.g].on; p.intensity = on ? l.w * (V === 'C' ? 1.6 : 1.5) * (evening ? 1 : .15) : 0; p.color.copy(lin(V === 'C' && l.g != null ? groups[l.g].color : '#ffdcb4')); });
  const day = V !== 'C' && !evening; ptSun.intensity = day ? (inside ? 14 : 5) : 0; ptSun.target.position.copy(sun.target.position);
  sky.topColor.set(...(day ? [.75, .95, 1.25] : V === 'C' ? [.05, .06, .1] : [.03, .04, .07])); sky.bottomColor.set(...(day ? [.8, .78, .74] : [.02, .022, .03])); sky.update();
  const k = day ? (inside ? 4 : 1.6) : inside ? 0 : 1; scene.environment = k ? sky : null; scene.environmentIntensity = k; jitter();
  const bg = scene.background; 
  withPt(() => { pt.setScene(scene, camera); }); pt._previousEnvironment = null; withPt(() => pt.updateEnvironment());
  scene.environment = null; scene.background = bg; t0 = performance.now(); spent = 0;
}
// a lamp is a globe of 9 cm and the sun half a degree or so: moved a little for every sample, their shadows come out soft
function jitter() {
  const rv = () => new THREE.Vector3().randomDirection();
  lamps.forEach((l, i) => { const d = rv().multiplyScalar(.09); lampLights[i].position.set(l.x + d.x, (V === 'C' ? 1.02 : l.z) + d.y, l.y + d.z); lampLights[i].updateMatrixWorld(); });
  ptSun.position.copy(sun.position).addScaledVector(rv(), .12); ptSun.updateMatrixWorld(); ptSun.target.updateMatrixWorld();
}
function trace() {
  const n = Math.floor(pt.samples);
  if (n >= DONE) { info(n); return; }
  const before = pt.samples; pt.renderSample();
  if (Math.floor(pt.samples) !== Math.floor(before)) { jitter(); pt._pathTracer.material.lights.updateFrom(active()); }
  if (pt.samples >= 1) show(); spent = performance.now() - t0; info(Math.floor(pt.samples));
}
// tone mapped first, then smoothed: strongly at the start, hardly at the end
const ldr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), smooth = new FullScreenQuad(new DenoiseMaterial());
const PT_EXPOSURE = { C: [.8, .8], day: [.55, .42], eve: [.27, .3] };
function show() {
  const u = out.material.uniforms, live = u.exposure.value, src = pt.target, f = Math.min(1, pt.samples / 400);
  u.exposure.value = PT_EXPOSURE[V === 'C' ? 'C' : evening ? 'eve' : 'day'][inside ? 0 : 1]; u.tDiffuse.value = src.texture;
  ldr.setSize(src.width, src.height); renderer.setRenderTarget(ldr); quad.render(renderer); u.exposure.value = live;
  Object.assign(smooth.material, { map: ldr.texture, sigma: 4 - 2 * f, kSigma: 1.5, threshold: .22 - .14 * f, transparent: false, blending: THREE.NoBlending });
  renderer.setRenderTarget(null); smooth.render(renderer);
}
function info(n) { window.__samples = n; window.__spent = spent; $('ptinfo').textContent = n >= DONE ? `Готово за ${Math.round(spent / 1000)} s` : n < 1 ? 'Подготвя се…' : `${Math.round(n / DONE * 100)} % · ${Math.round(spent / 1000)} s`; }
$('ptgo').onclick = () => { tracing = !tracing; $('ptgo').textContent = tracing ? 'Спри рендера' : 'Рендер'; $('ptinfo').hidden = $('ptsave').hidden = !tracing; dirty = true; };
$('ptsave').onclick = () => { show(); el.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'Визуализация.png'; a.click(); }); };
(function loop() {
  requestAnimationFrame(loop); if (!inside) controls.update();
  if (dirty) { dirty = false; composer.render(); stale = performance.now(); if (tracing) info(0); }
  else if (tracing) { if (stale) { if (performance.now() - stale > 250) { stale = 0; start(); } } else trace(); }
})();
if (q.has('render')) $('ptgo').click();
window.__viz = { composer, renderer, camera, picks, inside: () => inside };
