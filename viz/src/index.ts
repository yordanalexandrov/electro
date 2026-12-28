// The scene of „Визуализация“ (spec #161): its own canvas and a newer three.js than the working 3D (web/src/view3d.ts),
// loaded when the view is first opened. It draws the description of `describeScene` and knows nothing of the Project.
// It draws only when something changed: a new description, a turn of the camera, another size.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import type { Block, Eye, Finish, Floor, Lamp, VizCeiling, VizScene } from '@electro/shared/visualization.ts';
import { onDoubleTap } from './doubleTap.ts';
import { lookInside } from './inside.ts';

export interface Viz {
  /** its canvas, for the page to show and hide */
  readonly el: HTMLCanvasElement;
  /**
   * Draws `scene` in place of the one before. The camera stays, unless the place it is looked from is another: it goes
   * there, looking the same way when it was inside, and back outside it is as it was left.
   */
  show(scene: VizScene): void;
  /** Takes the whole flat in, from outside; inside it does nothing. */
  fit(): void;
  /** Turns the camera around the middle of the view, by radians; inside, the head to the same side. */
  orbit(dAz: number, dPol: number): void;
  /** Comes `f` times nearer. */
  zoom(f: number): void;
  /** On a phone the corners are not darkened: it is too much for it. */
  setPhone(on: boolean): void;
  /** The view as it is now, as a PNG of twice the pixels of the screen each way; rejects when it cannot be made. */
  picture(): Promise<Blob>;
}

const MATERIALS: Record<Finish, () => THREE.Material> = {
  white: () => new THREE.MeshStandardMaterial({ color: '#f6f4f0', roughness: 0.9 }),
  frame: () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 }),
  furniture: () => new THREE.MeshStandardMaterial({ color: '#d6d0c6', roughness: 0.85 }),
  floor: () => new THREE.MeshStandardMaterial({ color: '#cdae86', roughness: 0.8 }),
  plate: () => new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.4 }),
  recess: () => new THREE.MeshStandardMaterial({ color: '#b4b8be', roughness: 0.6 }),
  dark: () => new THREE.MeshStandardMaterial({ color: '#3a3e45', roughness: 0.6 }),
  glass: () => new THREE.MeshStandardMaterial({ color: '#a9cbe0', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
};
/** The glass, and what is too small for the shadow map: around its shadow there would be a ring of light. */
const NO_SHADOW: ReadonlySet<Block['of']> = new Set(['glass', 'lamp', 'device', 'key']);
const BACKGROUND = '#eef0f3';
/** The ground around the flat is this much under its floors, m, so that they do not flicker into each other. */
const GROUND = 0.01;
/** How much is seen up and down from outside, degrees. */
const FOV = 36;
/** The part of the picture „Побери“ fills. */
const FIT = 0.86;
/** The picture to save has this many pixels for one of the screen, each way. */
const PICTURE = 2;
/** How strong the sky and the sun are: inside, where the ceilings stop the sun, the eye gets used to less light. */
const DAYLIGHT = { outside: { sky: 2.3, sun: 2.3 }, inside: { sky: 3.1, sun: 5 } };
/**
 * Inside, the ceilings and the walls go on this much over the flat, m, where it is not seen. The shadow of what is only a
 * few centimetres away lets light through, and there would be a line of sun along the top of the walls.
 */
const ROOF = 0.3;
/** Where the sun comes from: an ordinary direction, not that of the flat. */
const SUN = new THREE.Vector3(-0.75, 1.25, 0.5).normalize();

/**
 * Makes the scene in `stage`, before `before`; throws when the browser has no WebGL 2. `stand` is called with the place
 * in the plan of a double click or a double tap on the floor.
 */
export function createViz(stage: HTMLElement, before: Element | null, phone: boolean, stand: (x: number, y: number) => void): Viz {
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

  const scene = new THREE.Scene(); scene.background = new THREE.Color(BACKGROUND);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 300);
  const materials = Object.fromEntries(Object.entries(MATERIALS).map(([k, make]) => [k, make()])) as Record<Finish, THREE.Material>;
  const bulb = new THREE.MeshStandardMaterial({ color: '#fdf6e8', roughness: 0.4 });
  const box = new THREE.BoxGeometry(1, 1, 1), ball = new THREE.SphereGeometry(1, 32, 20);
  /** cylinders that fill the unit box, with the axis up and across it */
  const round = { z: new THREE.CylinderGeometry(0.5, 0.5, 1, 32), d: new THREE.CylinderGeometry(0.5, 0.5, 1, 32).rotateX(Math.PI / 2) };
  /** in the shadow map of what throws no shadow: with VSM whatever takes shadows is drawn there, `castShadow` or not */
  const noShadow = new THREE.MeshDepthMaterial({ colorWrite: false, depthWrite: false });
  /** what is drawn of the description: apart is what does not darken what is behind it, the glass and the thin cords */
  const solids = new THREE.Group(), apart = new THREE.Group(), floors = new THREE.Group(), ceilings = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -GROUND; ground.receiveShadow = true;
  // the sky, stronger from one side, so that two walls in the shade are told apart
  const sky = new THREE.HemisphereLight('#f5f8ff', '#e9e3da'), side = new THREE.DirectionalLight('#eaf1ff', 0.55); side.position.set(0.9, 0.5, 0.35);
  const sun = new THREE.DirectionalLight('#fff4e6'); sun.castShadow = true; sun.shadow.blurSamples = 25; sun.shadow.normalBias = 0.02; sun.shadow.bias = -0.0004;
  scene.add(solids, apart, floors, ceilings, ground, sky, side, sun, sun.target);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
  const ao = new GTAOPass(scene, camera, 4, 4);
  ao.updateGtaoMaterial({ radius: 0.4, distanceExponent: 1, thickness: 0.6, scale: 1.1, samples: 24 });
  ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 12, rings: 3, samples: 24 });
  const renderAo = ao.render.bind(ao);
  ao.render = (...args) => { apart.visible = false; renderAo(...args); apart.visible = true; };
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(ao); composer.addPass(new OutputPass());

  const controls = new OrbitControls(camera, el);
  controls.enableDamping = true; controls.dampingFactor = 0.14; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 1; controls.maxDistance = 80;
  controls.addEventListener('change', () => invalidate());
  const inside = lookInside(camera, el, () => invalidate());
  /** where it is looked from, inside, and the camera outside to go back to */
  let eye: Eye | null = null;
  const outside = { position: new THREE.Vector3(), target: new THREE.Vector3() };

  let onPhone: boolean | null = null;
  let frame = 0, width = 0, height = 0, size: VizScene['size'] = { minx: 0, miny: 0, maxx: 6, maxy: 4, H: 2.6 };
  /** Draws in the next frame, once for whatever changed until then. */
  function invalidate(): void { if (!frame) frame = requestAnimationFrame(draw); }
  function draw(): void {
    cancelAnimationFrame(frame); frame = 0;
    if (!el.clientWidth || !el.clientHeight) return;
    // while the camera glides to a stop it asks for the next frame itself
    if (!eye) controls.update();
    // a ceiling is seen only from under it
    for (const m of ceilings.children) m.visible = camera.position.y < m.userData.z;
    composer.render();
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
  new ResizeObserver(() => { if (measure()) draw(); }).observe(el);
  el.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate = true; invalidate(); });

  function blockMesh(b: Block): THREE.Mesh {
    const m = new THREE.Mesh(b.round ? round[b.round] : box, materials[b.finish]);
    const top = b.z1 + (eye && b.of === 'wall' && b.z1 > size.H - 0.01 ? ROOF : 0);
    m.scale.set(b.w, top - b.z0, b.d); m.position.set(b.x, (b.z0 + top) / 2, b.y); m.rotation.y = -b.a;
    m.receiveShadow = true;
    if (NO_SHADOW.has(b.of)) m.customDepthMaterial = noShadow; else m.castShadow = true;
    return m;
  }
  function floorMesh(f: Floor): THREE.Mesh {
    const geo = new THREE.ShapeGeometry(new THREE.Shape(f.pts.map(([x, y]) => new THREE.Vector2(x, -y)))).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, materials[f.finish]); m.receiveShadow = true;
    return m;
  }
  function lampMesh(l: Lamp): THREE.Mesh {
    const m = new THREE.Mesh(ball, bulb); m.scale.setScalar(l.r); m.position.set(l.x, l.z, l.y);
    m.receiveShadow = true; m.customDepthMaterial = noShadow;
    return m;
  }
  function ceilingMesh(c: VizCeiling): THREE.Mesh {
    const top = c.top + (c.stopsSun ? ROOF : 0);
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(c.pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: top - c.z, bevelEnabled: false }).rotateX(Math.PI / 2);
    const m = new THREE.Mesh(geo, materials[c.finish]); m.position.y = top; m.userData.z = c.z; m.receiveShadow = true;
    if (c.stopsSun) m.castShadow = true; else m.customDepthMaterial = noShadow;
    return m;
  }
  /** The sun over the whole flat, with its shadow map no bigger than it. */
  function aimSun(): void {
    const r = Math.hypot(size.maxx - size.minx, size.maxy - size.miny, size.H) / 2 + 0.5, s = sun.shadow;
    sun.target.position.set((size.minx + size.maxx) / 2, size.H / 2, (size.miny + size.maxy) / 2);
    sun.position.copy(sun.target.position).addScaledVector(SUN, 2 * r);
    Object.assign(s.camera, { left: -r, right: r, top: r, bottom: -r, near: r * 0.5, far: r * 4 }); s.camera.updateProjectionMatrix();
  }
  function setPhone(on: boolean): void {
    if (on === onPhone) return;
    onPhone = on; ao.enabled = !on;
    const n = on ? 2048 : 4096;
    if (sun.shadow.mapSize.x !== n) { sun.shadow.mapSize.set(n, n); sun.shadow.map?.dispose(); sun.shadow.map = null; sun.shadow.radius = n / 300; renderer.shadowMap.needsUpdate = true; }
    invalidate();
  }
  /** Looks from `next`, or from outside. */
  function lookFrom(next: Eye | null): void {
    const was = eye, light = DAYLIGHT[next ? 'inside' : 'outside']; eye = next; sky.intensity = light.sky; sun.intensity = light.sun;
    if (next) {
      if (!was) {
        // the turn it still glides with is not for inside
        controls.enableDamping = false; controls.update(); controls.enableDamping = true; controls.enabled = false;
        outside.position.copy(camera.position); outside.target.copy(controls.target);
        inside.enter(next.towards && { right: next.towards.x - next.x, back: next.towards.y - next.y }); camera.fov = inside.fov(camera.aspect);
      }
      camera.position.set(next.x, next.z, next.y);
    } else if (was) {
      inside.leave(); controls.enabled = true; camera.fov = FOV;
      camera.position.copy(outside.position); controls.target.copy(outside.target); controls.update();
    }
    camera.updateProjectionMatrix(); invalidate();
  }
  const ray = new THREE.Raycaster();
  onDoubleTap(el, (x, y) => {
    const r = el.getBoundingClientRect(); camera.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2), camera);
    // what is not drawn is not in the way, nor is the glass: the floor is seen through it
    const seen = [solids, apart, floors, ceilings].flatMap((g) => g.children).filter((m) => m.visible && (m as THREE.Mesh).material !== materials.glass);
    const hit = ray.intersectObjects(seen, false)[0];
    if (hit?.object.parent === floors) stand(hit.point.x, hit.point.z);
  });
  /** Puts the camera at `off` from the middle of the view. */
  function place(off: THREE.Vector3): void { camera.position.copy(controls.target).add(off); controls.update(); invalidate(); }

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

  setPhone(phone);
  return {
    el, setPhone,
    async picture() {
      const out = drawPicture();
      return new Promise<Blob>((ok, no) => out.toBlob((b) => (b ? ok(b) : no(new Error('the picture is too big for the browser'))), 'image/png'));
    },
    show(next) {
      size = next.size; lookFrom(next.eye);
      for (const m of [...floors.children, ...ceilings.children]) (m as THREE.Mesh).geometry.dispose();
      solids.clear(); apart.clear(); floors.clear(); ceilings.clear();
      for (const b of [...next.blocks, ...next.keys]) (b.of === 'glass' || b.of === 'lamp' ? apart : solids).add(blockMesh(b));
      for (const f of next.floors) floors.add(floorMesh(f));
      for (const l of next.lamps) solids.add(lampMesh(l));
      for (const c of next.ceilings) ceilings.add(ceilingMesh(c));
      aimSun(); renderer.shadowMap.needsUpdate = true; invalidate();
    },
    fit() {
      measure(); if (eye) return;
      controls.target.set((size.minx + size.maxx) / 2, size.H / 3, (size.miny + size.maxy) / 2);
      const out = new THREE.Vector3().setFromSpherical(new THREE.Spherical(1, 0.72, 0.35));
      // as near as every corner of the flat stays in the picture, seen from there
      const right = new THREE.Vector3(0, 1, 0).cross(out).normalize(), up = out.clone().cross(right), t = Math.tan(camera.fov * Math.PI / 360) * FIT;
      let dist = controls.minDistance;
      for (const x of [size.minx, size.maxx]) for (const y of [0, size.H]) for (const z of [size.miny, size.maxy]) {
        const p = new THREE.Vector3(x, y, z).sub(controls.target);
        dist = Math.max(dist, p.dot(out) + Math.max(Math.abs(p.dot(up)) / t, Math.abs(p.dot(right)) / t / camera.aspect));
      }
      place(out.multiplyScalar(dist));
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
