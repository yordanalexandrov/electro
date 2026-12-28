// The scene of „Визуализация“ (spec #161): its own canvas and a newer three.js than the working 3D (web/src/view3d.ts),
// loaded when the view is first opened. It draws the description of `describeScene` and knows nothing of the Project.
// It draws only when something changed: a new description, a turn of the camera, another size.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { Arc, Block, Eye, Finish, Floor, Lamp, Press, VizCeiling, VizLight, VizScene, VizState } from '@electro/shared/visualization.ts';
import { onDoubleTap } from './doubleTap.ts';
import { lookInside } from './inside.ts';
import type { Render, RenderProgress, Subject } from './render.ts';
import { parquet, tiles } from './textures.ts';

export type { RenderProgress };

export interface Viz {
  /** its canvas, for the page to show and hide */
  readonly el: HTMLCanvasElement;
  /**
   * Draws `scene` in place of the one before. The camera stays, unless the place it is looked from is another: it goes
   * there, looking the same way when it was inside, and back outside it is as it was left.
   */
  show(scene: VizScene): void;
  /** Draws only its light anew: the лампи, the day or the evening. */
  light(light: VizLight): void;
  /** Takes the whole flat in, from outside; inside, for when it is gone out of. */
  fit(): void;
  /** Inside, turns the head to where the place it is looked from faces. */
  face(): void;
  /** Turns the camera around the middle of the view, by radians; inside, the head to the same side. */
  orbit(dAz: number, dPol: number): void;
  /** Comes `f` times nearer. */
  zoom(f: number): void;
  /** On a phone the corners are not darkened: it is too much for it. */
  setPhone(on: boolean): void;
  /** The view as it is now, as a PNG of twice the pixels of the screen each way, or „Рендер“ as far as it is; rejects when it cannot be made. */
  picture(): Promise<Blob>;
  /** „Рендер“: computes the view with raytracing in place of the live one, again from the start whenever it changes. Rejects when it is not loaded. */
  render(): Promise<void>;
  /** Back to the live view. */
  stopRender(): void;
}
/** What the scene tells the page. */
export interface VizEvents {
  /** A Клавиш or a лампа was pressed: a click or a tap with no drag, on it or by it. */
  press(what: Press): void;
  /** A double click or a double tap on the floor, at this place in the plan. */
  stand(x: number, y: number): void;
  /** What is looked at, before every frame: the eye inside the flat, else the middle of the view. In the plan, z up. */
  look(from: NonNullable<VizState['from']>): void;
  /** How near a press has to be, and how far it goes before it is a drag, px: by the mouse, the pen or the finger. */
  zone(): { grab: number; move: number };
  /** How far „Рендер“ is; null when it is over because the device cannot do it, and the live view is back. */
  render(progress: RenderProgress | null): void;
}

/** The colours of what the лампи light most, as it is made; in „Нощна схема“ they are greys, for the light to keep the colour of its група. */
const OWN = { white: '#f6f4f0', furniture: '#d6d0c6', floor: '#cdae86' }, GREYS: typeof OWN = { white: '#b9bcc4', furniture: '#aeb1b9', floor: '#9a9da5' };
const MATERIALS: Record<Finish, () => THREE.MeshStandardMaterial> = {
  white: () => new THREE.MeshStandardMaterial({ color: OWN.white, roughness: 0.9 }),
  frame: () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }),
  furniture: () => new THREE.MeshStandardMaterial({ color: OWN.furniture, roughness: 0.85 }),
  floor: () => new THREE.MeshStandardMaterial({ color: OWN.floor, roughness: 0.8 }),
  parquet: () => new THREE.MeshStandardMaterial({ roughness: 0.6 }),
  tiles: () => new THREE.MeshStandardMaterial({ roughness: 0.35 }),
  wood: () => new THREE.MeshStandardMaterial({ color: '#c09a70', roughness: 0.65 }),
  fabric: () => new THREE.MeshStandardMaterial({ color: '#93a09a', roughness: 0.95 }),
  cushion: () => new THREE.MeshStandardMaterial({ color: '#cc9768', roughness: 0.95 }),
  linen: () => new THREE.MeshStandardMaterial({ color: '#f0ece3', roughness: 0.9 }),
  blanket: () => new THREE.MeshStandardMaterial({ color: '#788da0', roughness: 0.95 }),
  metal: () => new THREE.MeshStandardMaterial({ color: '#b4b9be', roughness: 0.35, metalness: 0.25 }),
  plate: () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }),
  recess: () => new THREE.MeshStandardMaterial({ color: '#b4b8be', roughness: 0.6 }),
  dark: () => new THREE.MeshStandardMaterial({ color: '#3a3e45', roughness: 0.6 }),
  glass: () => new THREE.MeshStandardMaterial({ color: '#a9cbe0', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
};
/** The pictures of the floors, made when one is first shown. */
const PICTURES: Partial<Record<Finish, () => THREE.Texture>> = { parquet, tiles };
/** The glass, and what is too small for the shadow map: around its shadow there would be a ring of light. */
const NO_SHADOW: ReadonlySet<Block['of']> = new Set(['glass', 'lamp', 'device', 'key']);
/**
 * The light of the day, of the evening and of „Нощна схема“, which is only from outside: what is around the flat, the sky over and under it, the sun,
 * the лампи, the glass, and the colours of what they light. Inside,
 * where the ceilings stop the sun, the sky and the sun are stronger by day: the eye gets used to less light.
 */
const TIMES: Record<VizLight['time'], { background: string; sky: string; under: string; skyPower: number; skyInside: number; side: number; sun: number; sunInside: number; lamps: number; glass: string; glassOpacity: number; colours: typeof OWN }> = {
  day: { background: '#eef0f3', sky: '#f5f8ff', under: '#e9e3da', skyPower: 2.3, skyInside: 3.1, side: 0.55, sun: 2.3, sunInside: 5, lamps: 0.15, glass: '#a9cbe0', glassOpacity: 0.22, colours: OWN },
  evening: { background: '#3b3f49', sky: '#ccd2e2', under: '#b8aa9c', skyPower: 0.62, skyInside: 0.62, side: 0.12, sun: 0, sunInside: 0, lamps: 1, glass: '#5b7391', glassOpacity: 0.3, colours: OWN },
  night: { background: '#2a2f3c', sky: '#8796c4', under: '#30374a', skyPower: 0.9, skyInside: 0.9, side: 0.18, sun: 0, sunInside: 0, lamps: 1.7, glass: '#5b7391', glassOpacity: 0.3, colours: GREYS },
};
/** A лампа: its colour, how strong its light is for 1 W, and how far it goes, m. */
const LAMP = { color: '#ffe0bd', power: 0.75, reach: 14 };
/** A дъга: how thick it is, how far over its higher end it goes, m, and how much of one that is off is seen. */
const ARC = { r: 0.013, rise: 0.35, faded: 0.16 };
/** The ground around the flat is this much under its floors, m, so that they do not flicker into each other. */
const GROUND = 0.01;
/** How much is seen up and down from outside, degrees. */
const FOV = 36;
/** The part of the picture „Побери“ fills. */
const FIT = 0.86;
/** The picture to save has this many pixels for one of the screen, each way. */
const PICTURE = 2;
/**
 * Inside, the ceilings and the walls go on this much over the flat, m, where it is not seen. The shadow of what is only a
 * few centimetres away lets light through, and there would be a line of sun along the top of the walls.
 */
const ROOF = 0.3;
/** Where the sun comes from: an ordinary direction, not that of the flat. */
const SUN = new THREE.Vector3(-0.75, 1.25, 0.5).normalize();

/** The colour that `NeutralToneMapping` turns into `c`: without it the colours of the групи come out darker and stronger than in „Осветление“. */
function untoned(c: THREE.Color): THREE.Color {
  const p = Math.min(0.96, Math.max(c.r, c.g, c.b)), out = c.clone().multiplyScalar((p < 0.76 ? p : 0.24 ** 2 / (1 - p) + 0.52) / Math.max(c.r, c.g, c.b, 1e-6));
  const low = Math.min(out.r, out.g, out.b), add = low < 0.04 ? Math.sqrt(low / 6.25) - low : 0.04;
  return out.set(out.r + add, out.g + add, out.b + add);
}
/**
 * The materials of the colour of a група. One darker than the night around it is made lighter, or its bulb and its дъги
 * would not be seen; its light is stronger too, for a dark colour to light a room.
 */
function makeColour(css: string) {
  const c = new THREE.Color(css), white = new THREE.Color('#ffffff'), light = c.clone().multiplyScalar(1 / Math.sqrt(Math.max(c.r, c.g, c.b, 0.05)));
  while (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.1) { if (Math.max(c.r, c.g, c.b) < 0.9) c.multiplyScalar(1.1).addScalar(1e-3); else c.lerp(white, 0.02); }
  const seen = untoned(c);
  const arc = (opacity: number) => new THREE.MeshBasicMaterial({ color: seen, transparent: opacity < 1, opacity, depthWrite: opacity === 1 });
  return { lit: new THREE.MeshBasicMaterial({ color: seen }), off: new THREE.MeshBasicMaterial({ color: untoned(c.clone().lerp(new THREE.Color(TIMES.night.background), 0.7)) }), arc: arc(1), arcOff: arc(ARC.faded), light };
}

/** Makes the scene in `stage`, before `before`; throws when the browser has no WebGL 2. */
export function createViz(stage: HTMLElement, before: Element | null, phone: boolean, on: VizEvents): Viz {
  const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
  // on an ordinary screen a little more than its pixels, for even edges
  renderer.setPixelRatio(Math.max(1.5, Math.min(2, window.devicePixelRatio || 1)));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.VSMShadowMap;
  // the shadows change with the scene, not with the camera
  renderer.shadowMap.autoUpdate = false;
  const el = renderer.domElement; el.id = 'cvViz';
  stage.insertBefore(el, before);
  el.addEventListener('contextmenu', (e) => e.preventDefault());

  const scene = new THREE.Scene(), background = new THREE.Color(); scene.background = background;
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 300);
  const materials = Object.fromEntries(Object.entries(MATERIALS).map(([k, make]) => [k, make()])) as Record<Finish, THREE.MeshStandardMaterial>;
  const bulb = { off: new THREE.MeshStandardMaterial({ color: '#fdf6e8', roughness: 0.4 }), lit: new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0d6').multiplyScalar(6) }) };
  const box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(1, 32, 20);
  /** cylinders that fill the unit box, with the axis up and across it */
  const round = { z: new THREE.CylinderGeometry(0.5, 0.5, 1, 32), d: new THREE.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2) };
  /**
   * In the shadow map of what throws no shadow: with VSM whatever takes shadows is drawn there, `castShadow` or not. It is put
   * out of the picture and not kept from writing: three.js clears the map of the next лампа with what the last material may
   * write, so the shadows of what is no longer there would stay in it.
   */
  const noShadow = new THREE.ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }', fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }' });
  /** of what is not seen but stops the light of the лампи */
  const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  /** what is drawn of the description: apart is what does not darken what is behind it, the glass and the thin cords */
  const solids = new THREE.Group(), bulbs = new THREE.Group(), apart = new THREE.Group(), arcs = new THREE.Group(), floors = new THREE.Group(), ceilings = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -GROUND; ground.receiveShadow = true;
  // the ground is darker only in the shadow of the sun: where a лампа does not reach it would be too
  ground.material.onBeforeCompile = (shader) => { shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmask_pars_fragment>', THREE.ShaderChunk.shadowmask_pars_fragment.replaceAll('NUM_POINT_LIGHT_SHADOWS', '0')); };
  // the sky, stronger from one side, so that two walls in the shade are told apart
  const sky = new THREE.HemisphereLight(), side = new THREE.DirectionalLight('#eaf1ff'); side.position.set(0.9, 0.5, 0.35);
  const sun = new THREE.DirectionalLight('#fff4e6'); sun.castShadow = true; sun.shadow.blurSamples = 25; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0004;
  scene.add(solids, bulbs, apart, arcs, floors, ceilings, ground, sky, side, sun, sun.target);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  const ao = new GTAOPass(scene, camera, 4, 4);
  ao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1, thickness: 0.6, scale: 1.1, samples: 24 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 12, rings: 3, samples: 24 });
  const renderAo = ao.render.bind(ao);
  ao.render = (...args) => { apart.visible = arcs.visible = false; renderAo(...args); apart.visible = arcs.visible = true; };
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(ao); composer.addPass(new OutputPass());

  const controls = new OrbitControls(camera, el);
  controls.enableDamping = true; controls.dampingFactor = 0.14; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 1; controls.maxDistance = 80;
  controls.addEventListener('change', () => invalidate());

  /** the colours of the групи, each made once: of a bulb that shines and of one that does not, of a дъга on and off, and of the light */
  const colours = new Map<string, ReturnType<typeof makeColour>>();
  const ofColour = (c: string) => { let m = colours.get(c); if (!m) colours.set(c, m = makeColour(c)); return m; };

  const inside = lookInside(camera, el, () => invalidate());
  /** where it is looked from, inside, and the camera outside to go back to */
  let eye: Eye | null = null;
  const outside = { position: new THREE.Vector3(), target: new THREE.Vector3() };

  /** the lights of the лампи: as many as can be on at once, on or not, as another number of them compiles every material anew */
  let pool: THREE.PointLight[] = [];
  let onPhone: boolean | null = null;
  let arcsDrawn = '';
  /** where the camera was put to take the whole flat in; while it is still there, it does so again for a canvas of another size */
  let fittedAt: THREE.Vector3 | null = null;
  const fitted = (): boolean => !!fittedAt && camera.position.distanceTo(fittedAt) < 1e-3;
  /** „Рендер“ once it was asked for, and whether it is on */
  let render: Render | null = null, rendering = false;
  let shown: VizScene | null = null;
  let frame = 0, width = 0, height = 0, size: VizScene['size'] = { minx: 0, miny: 0, maxx: 6, maxy: 4, H: 2.6 };
  /** Draws in the next frame, once for whatever changed until then. */
  function invalidate(): void { if (!frame) frame = requestAnimationFrame(draw); }
  function draw(): void {
    cancelAnimationFrame(frame); frame = 0;
    if (!el.clientWidth || !el.clientHeight) return;
    // while the camera glides to a stop it asks for the next frame itself
    if (!eye) controls.update();
    on.look(lookedAt());
    // a ceiling is seen only from under it
    for (const m of ceilings.children) m.visible = camera.position.y < m.userData.z;
    composer.render();
    if (rendering) render?.changed();
  }
  /** Goes by the size of the canvas now; false while it is hidden. */
  function measure(): boolean {
    const W = el.clientWidth, H = el.clientHeight; if (!W || !H) return false;
    if (W === width && H === height) return true;
    width = W; height = H;
    renderer.setSize(W, H, false); composer.setSize(W, H);
    camera.aspect = W / H; if (eye) camera.fov = inside.fov(camera.aspect); camera.updateProjectionMatrix();
    return true;
  }
  // at once: a canvas of a new size is blank
  new ResizeObserver(() => { if (measure()) { if (fitted()) fit(); draw(); } }).observe(el);
  // what the render kept in the video card is gone with it
  el.addEventListener('webglcontextlost', () => { if (rendering) noRender(); render = null; });
  el.addEventListener('webglcontextrestored', () => { for (const p of pool) p.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = true; invalidate(); });

  function blockMesh(b: Block): THREE.Mesh {
    const m = new THREE.Mesh(b.round ? round[b.round] : box, materials[b.finish]);
    const top = b.z1 + (eye && b.of === 'wall' && b.z1 > size.H - 0.01 ? ROOF : 0);
    m.scale.set(b.w, top - b.z0, b.d); m.position.set(b.x, (b.z0 + top) / 2, b.y); m.rotation.y = -b.a;
    m.receiveShadow = true;
    if (NO_SHADOW.has(b.of)) m.customDepthMaterial = m.customDistanceMaterial = noShadow; else m.castShadow = true;
    return m;
  }
  function floorMesh(f: Floor): THREE.Mesh {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(f.pts.map(([x, y]) => new THREE.Vector2(x, -y)))).rotateX(-Math.PI / 2);
    const material = materials[f.finish], picture = PICTURES[f.finish];
    // the geometry is in metres, and so is its picture
    if (picture && !material.map) { material.map = picture(); material.needsUpdate = true; }
    const m = new THREE.Mesh(geo, material); m.position.y = f.z; m.receiveShadow = true;
    return m;
  }
  function lampMesh(l: Lamp): THREE.Mesh {
    const m = new THREE.Mesh(ball, (l.colour === null ? bulb : ofColour(l.colour))[l.lit ? 'lit' : 'off']); m.scale.setScalar(l.r); m.position.set(l.x, l.z, l.y);
    m.receiveShadow = true; m.customDepthMaterial = m.customDistanceMaterial = noShadow; m.userData.press = { lamp: l.id } satisfies Press;
    return m;
  }
  /** A дъга over what is between its ends, with a dot on the Клавиш it comes from. */
  function arcMeshes(a: Arc): THREE.Mesh[] {
    const from = new THREE.Vector3(a.from.x, a.from.z, a.from.y), to = new THREE.Vector3(a.to.x, a.to.z, a.to.y), m = ofColour(a.colour)[a.on ? 'arc' : 'arcOff'];
    // the curve goes half as high as its middle point
    const mid = from.clone().lerp(to, 0.5).setY(2 * (Math.max(from.y, to.y) + ARC.rise) - (from.y + to.y) / 2);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 40, ARC.r, 8), m), dot = new THREE.Mesh(ball, m);
    dot.position.copy(from); dot.scale.setScalar(3 * ARC.r);
    return [tube, dot];
  }
  function drawArcs(next: readonly Arc[]): void {
    const key = JSON.stringify(next); if (key === arcsDrawn) return;
    arcsDrawn = key;
    for (const m of arcs.children as THREE.Mesh[]) if (m.geometry !== ball) m.geometry.dispose();
    arcs.clear(); for (const a of next) arcs.add(...arcMeshes(a));
  }
  function ceilingMesh(c: VizCeiling): THREE.Mesh {
    const top = c.top + (c.stopsSun ? ROOF : 0);
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(c.pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: top - c.z, bevelEnabled: false }).rotateX(Math.PI / 2);
    const m = new THREE.Mesh(geo, materials[c.finish]); m.position.y = top; m.userData.z = c.z; m.receiveShadow = true; m.customDistanceMaterial = noShadow;
    if (c.stopsSun) m.castShadow = true; else m.customDepthMaterial = noShadow;
    return m;
  }
  /** An Окачен таван stops the light of the лампи beside it from above too, where it is not seen; it takes the geometry of its ceiling. */
  function ceilingBlocker(of: THREE.Mesh): THREE.Mesh {
    const m = new THREE.Mesh(of.geometry, unseen); m.position.copy(of.position); m.castShadow = true; m.customDepthMaterial = noShadow;
    return m;
  }
  /** What of the walls is not seen, but stops the light of the лампи. */
  function shadeMesh(b: Block): THREE.Mesh {
    const m = blockMesh(b); m.material = unseen; m.receiveShadow = false; m.customDepthMaterial = noShadow;
    return m;
  }
  /** Gives the лампи that light a light each; one that had it keeps it, with its shadows. */
  function lightLamps({ time, lamps, most }: VizLight): void {
    if (pool.length !== most) {
      for (const p of pool) { scene.remove(p); p.dispose(); }
      pool = Array.from({ length: most }, () => {
        const p = new THREE.PointLight(LAMP.color, 0, LAMP.reach), s = p.shadow, n = onPhone ? 256 : 512;
        p.castShadow = true; s.autoUpdate = false; s.mapSize.set(n, n); s.camera.near = 0.05; s.camera.far = LAMP.reach; s.radius = 2.5; s.bias = -0.0015; s.normalBias = 0.02;
        scene.add(p); return p;
      });
    }
    const lights = lamps.filter((l) => l.lights), at = (l: Lamp) => `${l.id} ${l.x} ${l.y} ${l.z}`, kept = new Set(lights.map(at));
    const free = pool.filter((p) => !kept.has(p.name)), has = new Map(pool.map((p) => [p.name, p]));
    for (const p of free) { p.intensity = 0; p.name = ''; }
    for (const l of lights) {
      let p = has.get(at(l));
      if (!p) { p = free.pop(); if (!p) break; p.name = at(l); p.position.set(l.x, l.z, l.y); p.shadow.needsUpdate = true; }
      p.color.set(l.colour === null ? LAMP.color : ofColour(l.colour).light);
      p.intensity = l.watts * LAMP.power * TIMES[time].lamps;
    }
  }
  function light(next: VizLight): void {
    if (shown) shown = { ...shown, ...next };
    const t = TIMES[next.time];
    background.set(t.background); sky.color.set(t.sky); sky.groundColor.set(t.under); sky.intensity = eye ? t.skyInside : t.skyPower; side.intensity = t.side;
    // in the evening there is no sun: its shadows wait for the day
    sun.intensity = eye ? t.sunInside : t.sun; sun.shadow.autoUpdate = ground.visible = t.sun > 0;
    materials.glass.color.set(t.glass); materials.glass.opacity = t.glassOpacity;
    for (const f of ['white', 'furniture', 'floor'] as const) materials[f].color.set(t.colours[f]);
    lightLamps(next);
    bulbs.clear(); for (const l of next.lamps) bulbs.add(lampMesh(l));
    drawArcs(next.arcs);
    // a second click may come before the next frame
    bulbs.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true; invalidate();
  }
  /** The sun over the whole flat, with its shadow map no bigger than it. */
  function aimSun(): void {
    const r = Math.hypot(size.maxx - size.minx, size.maxy - size.miny, size.H) / 2 + 0.5, s = sun.shadow;
    sun.target.position.set((size.minx + size.maxx) / 2, size.H / 2, (size.miny + size.maxy) / 2);
    sun.position.copy(sun.target.position).addScaledVector(SUN, 2 * r);
    Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 4 }); s.camera.updateProjectionMatrix();
  }
  function setPhone(phone: boolean): void {
    if (phone === onPhone) return;
    onPhone = phone; ao.enabled = !phone;
    const n = phone ? 2048 : 4096;
    if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.radius = n / 300; renderer.shadowMap.needsUpdate = true; }
    invalidate();
  }
  /** What is looked at: the eye while it is in the flat, else the middle of the view. */
  function lookedAt(): NonNullable<VizState['from']> {
    const { x, y, z } = camera.position, within = y < size.H && x > size.minx && x < size.maxx && z > size.miny && z < size.maxy;
    const p = eye || within ? camera.position : controls.target;
    return { x: p.x, y: p.z, z: p.y };
  }

  const ray = new THREE.Raycaster(), spot = new THREE.Vector3(), corner = new THREE.Vector3();
  /** The first thing a ray from the camera meets through the point (x, y) of the picture, -1..1; the glass and the cords do not stop it. */
  function met(x: number, y: number): THREE.Intersection | undefined {
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    return ray.intersectObjects([...solids.children, ...bulbs.children, ...floors.children, ...ceilings.children.filter((m) => m.visible)], false)[0];
  }
  /**
   * The Клавиш or the лампа at a point of the page, or the nearest one seen within `grab` px of it: from outside a
   * Клавиш is a few pixels big. Null when there is none.
   */
  function pressAt(clientX: number, clientY: number, grab: number): Press | null {
    const r = el.getBoundingClientRect(), px = clientX - r.left, py = clientY - r.top;
    const direct = met((px / r.width) * 2 - 1, 1 - (py / r.height) * 2)?.object.userData.press as Press | undefined;
    if (direct) return direct;
    const near = [...solids.children, ...bulbs.children].filter((m) => m.userData.press).flatMap((m) => {
      const middle = spot.copy(m.position).project(camera), at = { x: middle.x, y: middle.y };
      if (Math.abs(middle.z) > 1) return [];
      // from the edge of it as it is seen, not from its middle: near by it is bigger than `grab`
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; const k = m.userData.press.lamp ? 1 : 0.5;
      for (const a of [-k, k]) for (const b of [-k, k]) for (const c of [-k, k]) {
        corner.set(a, b, c).applyMatrix4(m.matrixWorld).project(camera); const x = (corner.x + 1) / 2 * r.width, y = (1 - corner.y) / 2 * r.height;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const gap = Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1));
      return gap <= grab ? [{ m, at, gap, off: Math.hypot((at.x + 1) / 2 * r.width - px, (1 - at.y) / 2 * r.height - py) }] : [];
    }).sort((a, b) => a.gap - b.gap || a.off - b.off);
    // one behind a wall is not pressed through it
    return near.find(({ m, at }) => met(at.x, at.y)?.object === m)?.m.userData.press ?? null;
  }
  /** the pointer that may still be a press: where it went down; null once it is a drag or there is another finger */
  let down: { id: number; x: number; y: number } | null = null;
  const pointers = new Set<number>();
  el.addEventListener('pointerdown', (e) => { pointers.add(e.pointerId); down = pointers.size === 1 && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
  el.addEventListener('pointermove', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > on.zone().move) down = null;
    // the hand shows what can be pressed
    if (e.pointerType === 'mouse' && !e.buttons) el.style.cursor = pressAt(e.clientX, e.clientY, on.zone().grab) ? 'pointer' : '';
  });
  el.addEventListener('pointerup', (e) => {
    const was = down; pointers.delete(e.pointerId); down = null;
    const what = was?.id === e.pointerId ? pressAt(e.clientX, e.clientY, on.zone().grab) : null;
    if (what) on.press(what);
  });
  el.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); down = null; });

  /** Turns the head to where the place it is looked from faces, or leaves it as it is when that is any way. */
  function face(): void { if (eye) { const to = eye.towards; inside.enter(to && { right: to.x - eye.x, back: to.y - eye.y }); camera.fov = inside.fov(camera.aspect); camera.updateProjectionMatrix(); } }
  /** Looks from `next`, or from outside. */
  function lookFrom(next: Eye | null): void {
    const was = eye; eye = next;
    if (next) {
      if (!was) {
        // the turn it still glides with is not for inside
        controls.enableDamping = false; controls.update(); controls.enableDamping = true; controls.enabled = false;
        outside.position.copy(camera.position); outside.target.copy(controls.target);
        face();
      }
      camera.position.set(next.x, next.z, next.y);
    } else if (was) {
      inside.leave(); controls.enabled = true; camera.fov = FOV;
      camera.position.copy(outside.position); controls.target.copy(outside.target); controls.update();
      if (fitted()) fit();
    }
    camera.updateProjectionMatrix(); invalidate();
  }
  onDoubleTap(el, () => on.zone(), (x, y) => {
    const r = el.getBoundingClientRect(), hit = met((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2);
    // right by a лампа it was meant for it; farther the floor counts, though both clicks reach the лампа: on, off, as it was.
    // On a phone there is hardly any floor out of reach of every лампа
    if (hit?.object.parent === floors && !pressAt(x, y, on.zone().move)) on.stand(hit.point.x, hit.point.z);
  });
  /** Puts the camera at `off` from the middle of the view; inside, the one it goes back to. */
  function place(off: THREE.Vector3): void { if (eye) { outside.position.copy(outside.target).add(off); return; } camera.position.copy(controls.target).add(off); controls.update(); invalidate(); }

  /** Takes the whole flat in, from outside; inside, for when it is gone out of. */
  function fit(): void {
    measure();
    const target = eye ? outside.target : controls.target; target.set((size.minx + size.maxx) / 2, size.H / 3, (size.miny + size.maxy) / 2);
    const out = new THREE.Vector3().setFromSpherical(new THREE.Spherical(1, 0.72, 0.35));
    // as near as every corner of the flat stays in the picture, seen from there
    const right = new THREE.Vector3(0, 1, 0).cross(out).normalize(), up = out.clone().cross(right), t = Math.tan(FOV * Math.PI / 360) * FIT;
    let dist = controls.minDistance;
    for (const x of [size.minx, size.maxx]) for (const y of [0, size.H]) for (const z of [size.miny, size.maxy]) {
      const p = new THREE.Vector3(x, y, z).sub(target);
      dist = Math.max(dist, p.dot(out) + Math.max(Math.abs(p.dot(up)) / t, Math.abs(p.dot(right)) / t / camera.aspect));
    }
    place(out.multiplyScalar(dist)); fittedAt = (eye ? outside : camera).position.clone();
  }

  /**
   * The view now, `PICTURE` times the screen. It is put together from pieces as big as the canvas, so that nothing is
   * resized for it and the memory of the video card is enough on any screen.
   */
  function drawPicture(): HTMLCanvasElement {
    if (!measure() || renderer.getContext().isContextLost()) throw new Error('nothing is drawn to make a picture of');
    const scale = PICTURE * (window.devicePixelRatio || 1), out = document.createElement('canvas'), piece = document.createElement('canvas');
    out.width = Math.round(width * scale); out.height = Math.round(height * scale);
    const ctx = out.getContext('2d'), pen = piece.getContext('2d'); if (!ctx || !pen) throw new Error('no canvas for the picture');
    // the corners at the edge of a piece are darkened without what is beyond it, so the pieces overlap and each fades
    // into the one before: no line shows between them
    const w = el.width, h = el.height, edge = Math.floor(Math.min(w, h) / 6), dx = w - 2 * edge, dy = h - 2 * edge;
    piece.width = w; piece.height = h;
    const fadeIn = (x: number, y: number): void => {
      const g = pen.createLinearGradient(0, 0, x, y); g.addColorStop(0, 'transparent'); g.addColorStop(1, '#000');
      pen.globalCompositeOperation = 'destination-in'; pen.fillStyle = g; pen.fillRect(0, 0, w, h);
    };
    try {
      for (let y = 0; y < out.height; y += dy) for (let x = 0; x < out.width; x += dx) {
        camera.setViewOffset(out.width, out.height, x - edge, y - edge, w, h);
        composer.render();
        pen.globalCompositeOperation = 'copy'; pen.drawImage(el, 0, 0);
        if (x && ao.enabled) fadeIn(2 * edge, 0);
        if (y && ao.enabled) fadeIn(0, 2 * edge);
        ctx.drawImage(piece, x - edge, y - edge);
      }
    } finally {
      camera.clearViewOffset(); camera.aspect = width / height; camera.updateProjectionMatrix();
      // before the browser shows the canvas again
      composer.render();
    }
    return out;
  }

  /** The scene for „Рендер“; its lights, and its ceilings from outside, are made there. */
  function subject(): Subject {
    const all = [solids, bulbs, apart, arcs, floors, ...(eye ? [ceilings] : [])].flatMap((g) => g.children as THREE.Mesh[]);
    return {
      scene: shown!, meshes: all.filter((m) => m.material !== unseen), shades: shown!.shades.length ? all.filter((m) => m.material === unseen) : [],
      background, sun: SUN, lampLight: (colour) => (colour === null ? new THREE.Color(LAMP.color) : ofColour(colour).light), lamp: LAMP,
    };
  }
  function stopRender(): void { if (!rendering) return; rendering = false; render?.stop(); invalidate(); }
  /** The device cannot do it, or can no more: it is made anew when it is asked for again. */
  function noRender(): void { stopRender(); render = null; on.render(null); }

  setPhone(phone);
  return {
    el, setPhone, light, fit, face, stopRender,
    async render() {
      if (rendering) return;
      rendering = true;
      let createRender;
      try { ({ createRender } = await import('./render.ts')); } catch (e) { rendering = false; throw e; }
      // stopped while it was loading
      if (!rendering) return;
      try { render ??= createRender(renderer, camera, subject, { progress: (p) => on.render(p), failed: noRender }); } catch { noRender(); return; }
      render.changed();
    },
    async picture() {
      const out = (rendering && render?.picture()) || drawPicture();
      return new Promise<Blob>((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('the picture is too big for the browser'))), 'image/png'));
    },
    show(next) {
      size = next.size; shown = next; lookFrom(next.eye);
      for (const m of [...floors.children, ...ceilings.children]) (m as THREE.Mesh).geometry.dispose();
      solids.clear(); apart.clear(); floors.clear(); ceilings.clear();
      for (const b of next.blocks) (b.of === 'glass' || b.of === 'lamp' ? apart : solids).add(blockMesh(b));
      for (const k of next.keys) { const m = blockMesh(k); m.userData.press = { key: { device: k.device, module: k.module, key: k.key } } satisfies Press; solids.add(m); }
      for (const f of next.floors) floors.add(floorMesh(f));
      for (const c of next.ceilings) { const m = ceilingMesh(c); ceilings.add(m); if (c.z < c.top) apart.add(ceilingBlocker(m)); }
      for (const b of next.shades) apart.add(shadeMesh(b));
      aimSun();
      for (const p of pool) p.shadow.needsUpdate = true;
      light(next);
    },
    orbit(dAz, dPol) {
      if (eye) { inside.turn(dAz, -dPol); return; }
      const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      s.theta += dAz; s.phi = Math.min(controls.maxPolarAngle, Math.max(0.02, s.phi + dPol));
      place(new THREE.Vector3().setFromSpherical(s));
    },
    zoom(f) {
      if (eye) { inside.zoom(f); return; }
      const off = camera.position.clone().sub(controls.target);
      place(off.setLength(Math.min(controls.maxDistance, Math.max(controls.minDistance, off.length() / f))));
    },
  };
}
