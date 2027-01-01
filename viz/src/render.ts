// „Рендер“ (spec #161): the view computed with raytracing, over the live one. Loaded when it is first asked for. Every
// sample adds to the picture, so it clears up as it is looked at; when the view changes the live one is seen and it
// starts from the beginning.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { DenoiseMaterial, GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import { inPoly } from '@electro/shared/util.ts';
import { CUT, type Lamp, type VizLight, type VizScene } from '@electro/shared/visualization.ts';
import { decayOf, GROUND, isWash, LAMP, OWN, shapeOf, shineAs, SUN, SUN_COLOUR, TIMES, WASHED } from './light.ts';

/** What is rendered: the scene as it is drawn live, without its lights and what is not seen. */
export interface Subject {
  scene: VizScene;
  meshes: THREE.Mesh[];
  /** what is not seen but stops the light of the лампи */
  shades: THREE.Mesh[];
  background: THREE.Color;
  /** the colour of the light of a лампа, by that of its група */
  lampLight(colour: string | null): THREE.Color;
}
/** How far it is. */
export interface RenderProgress {
  /** how many samples each pixel has, and with how many it is ready; with none yet the live view is still seen */
  samples: number; of: number;
  seconds: number;
}
export interface Render {
  /** The live view was drawn anew: starts from the beginning, once it is left alone. */
  changed(): void;
  /** Stops for good; the live view is to be drawn over the picture. */
  stop(): void;
  /** The picture so far, in the pixels it is computed in; null before there is one. */
  picture(): HTMLCanvasElement | null;
}

/** So many samples a pixel make a ready picture. */
const SAMPLES = 100;
/** On a sharp screen it has up to so many pixels. */
const PIXELS = 1e6;
/** How long the view is left alone before it starts, ms: not at every step of a turn. */
const QUIET = 250;
/** How long the video card may work without a break, ms, for the page and the screen to go on: the picture is cut in tiles by it. */
const BREAK = 50;
/** How many times the light goes on from what it falls on. */
const BOUNCES = 5;
/** How many times it goes through glass and what is not seen. */
const THROUGH = 30;
/** This far from the middle of a прозорец, m, is what is on the other side of the wall. */
const BEYOND = 0.45;
/** What is not seen is this far, m, from what is. */
const CLEAR = 0.005;
/** How far from its middle the light of a лампа may come, m: from one point its shadows would be hard. */
const SOFT = 0.09;
/** A step that spreads any number of points evenly over 0..1. */
const GOLDEN = (Math.sqrt(5) - 1) / 2;
/** The sun is seen this wide, as a part of its distance: more than it is, for its shadows to be soft too. */
const SUN_WIDTH = 0.012;
/**
 * How strong the light is by day, in the evening and in „Нощна схема“: that of the sky from every side, in the colours of
 * `TIMES`, that of the sun, and of the лампи against the live view, where it does not go on from the walls. Inside, by day, all is stronger, as there.
 */
const LIGHT: Record<VizLight['time'], Record<'outside' | 'inside', { power: number; sun: number; lamps: number }>> = {
  day: { outside: { power: 0.75, sun: 2.3, lamps: 0.1 }, inside: { power: 12, sun: 30, lamps: 0.1 } },
  evening: { outside: { power: 0.2, sun: 0, lamps: 0.5 }, inside: { power: 0.8, sun: 0, lamps: 0.5 } },
  night: { outside: { power: 0.4, sun: 0, lamps: 1.6 }, inside: { power: 0.4, sun: 0, lamps: 1.6 } },
};

/**
 * What is other than in the shader of the library, which is kept at one version. It takes one of the lights at random for
 * each point, though in a flat most of them are in other Стаи, so 100 samples leave grains: here it is the likelier the more
 * light it would give there, while the sun, and the sky, are half of the choices. And a „matte“ material is not seen and
 * stops only the light of the лампи: what they do not light though it is not drawn. A Луна and a ЛЕД лента light the way they do in the live view.
 */
const CHANGES: [string, string][] = [
  ['float lightsDenom;', 'float lightsDenom; float skyShare; bool overWall = false;'],
  ['float( lights.count + 1u );', 'max( 1.0, 2.0 * float( lights.count ) ); skyShare = lights.count == 0u ? 1.0 : 0.5;'],
  ['envPdf /= lightsDenom;', 'envPdf *= skyShare;'],
  ['LightRecord randomLightSample(', `${WASHED}
  float lightThere( Light light, vec3 p, float rest ) {
    if ( light.type == DIR_LIGHT_TYPE ) return max( rest, 1e-4 );
    vec3 d = light.type == POINT_LIGHT_TYPE ? light.u - p : light.position - p;
    float far = max( dot( d, d ), 0.01 ), there = dot( light.color, vec3( 0.2126, 0.7152, 0.0722 ) ) * light.intensity / far;
    return light.type == POINT_LIGHT_TYPE ? there * max( ${shapeOf('light.decay', 'd.y / sqrt( far )')} * washed( light.decay, d ), 0.001 ) : there * light.area * max( dot( normalize( cross( light.u, light.v ) ), d ) / sqrt( far ), 0.05 );
  }
  // what the lights but the sun give there, and what all do
  vec2 lightsThere( sampler2D lights, uint count, vec3 p ) {
    float rest = 0.0, suns = 0.0;
    for ( uint i = 0u; i < count; i ++ ) { Light light = readLightInfo( lights, i ); if ( light.type == DIR_LIGHT_TYPE ) suns ++; else rest += lightThere( light, p, 0.0 ); }
    return vec2( rest, rest + suns * max( rest, 1e-4 ) );
  }
  LightRecord randomLightSample(`],
  ['uint l = uint( ruv.x * float( lightCount ) );', `vec2 all = lightsThere( lights, lightCount, rayOrigin );
    uint l = 0u; float sum = 0.0, there = 0.0;
    for ( uint i = 0u; i < lightCount; i ++ ) { l = i; there = lightThere( readLightInfo( lights, i ), rayOrigin, all.x ); sum += there; if ( ruv.x * all.y < sum ) break; }`],
  ['randomAreaLightSample( light, rayOrigin, ruv.yz );\n\n\t\t}\n', 'randomAreaLightSample( light, rayOrigin, ruv.yz );\n\n\t\t}\n\t\tresult.pdf *= there * float( lightCount ) / all.y;\n'],
  // the wall is centimetres from a лампа in a Ниша: the few rays that find it there would leave bright grains all over the Стая
  ['lightDist, light.decay ), 0.01 )', `lightDist, light.decay ), ${isWash('light.decay')} ? 0.0225 : 0.01 )`],
  ['pow( lightDist, light.decay )', `pow( lightDist, ${decayOf('light.decay')} )`],
  ['light.color * light.intensity * distanceFalloff;', `light.color * light.intensity * distanceFalloff * ${shapeOf('light.decay', 'rec.direction.y')} * washed( light.decay, rec.direction );`],
  // the same choice for a прозорец that is met by chance
  ['lightRec.pdf / lightsDenom );', 'lightRec.pdf / lightsDenom * lightThere( readLightInfo( lights.tex, i ), ray.origin, 0.0 ) * float( lights.count ) / lightsThere( lights.tex, lights.count, ray.origin ).y );'],
  // nor does it go over the walls once it fell on something: a ray after its first bounce brings none of it from behind them
  ['if ( material.matte && state.firstRay )', 'if ( material.matte && ! state.transmissiveRay ) overWall = true;\n\t\t\t\t\t\tif ( false )'],
  ['rayOrigin, rand3( 6 ) );', 'rayOrigin, rand3( 6 ) ); if ( overWall && lightRec.type != DIR_LIGHT_TYPE ) lightRec.pdf = 0.0;'],
  ['material.side != 0.0 && surfaceHit.side != material.side', 'material.matte || material.side != 0.0 && surfaceHit.side != material.side'],
  ['if ( ! material.castShadow && isShadowRay ) {', `if ( material.matte && rayDist > 1e9 ) { i -= sign( transmissiveTraversals ); transmissiveTraversals -= sign( transmissiveTraversals ); continue; }
    if ( ! material.castShadow && isShadowRay ) {`],
];
/** What the library, kept at one version, has no public way for. */
interface Inner {
  isCompiling: boolean;
  _pathTracer: { setSize(w: number, h: number): void; material: THREE.ShaderMaterial & { lights: { updateFrom(lights: readonly THREE.Light[]): void } } };
}

/** Makes what computes the picture with `renderer`; throws where that cannot be. `failed` is for when it turns out later. */
export function createRender(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, subject: () => Subject, on: { progress(p: RenderProgress): void; failed(): void }): Render {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  // the live view does with half as exact numbers
  if (!renderer.extensions.has('EXT_color_buffer_float')) throw new Error('the picture cannot be added up on this device');
  const tracer = new WebGLPathTracer(renderer), inner = tracer as unknown as Inner;
  for (const [was, is] of CHANGES) {
    const { material } = inner._pathTracer;
    if (!material.fragmentShader.includes(was)) throw new Error(`the shader has no ${was}`);
    material.fragmentShader = material.fragmentShader.replaceAll(was, is);
  }
  Object.assign(tracer, { renderToCanvas: false, rasterizeScene: false, renderDelay: 0, bounces: BOUNCES, transmissiveBounces: THROUGH, filterGlossyFactor: 0.5 });

  // as the live view, first in the colours of the screen and then smoothed: a bright spot is only as far from the rest as it is seen
  const toned = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }), tone = new OutputPass(); tone.renderToScreen = false;
  const smooth = new DenoiseMaterial({ kSigma: 1.5, toneMapped: false }), quad = new FullScreenQuad(smooth);
  smooth.map = toned.texture; smooth.fragmentShader = smooth.fragmentShader.replace('#include <colorspace_fragment>', '');

  let traced = new THREE.Scene(), sky: GradientEquirectTexture | null = null;
  /** its own geometry, to be let go with it */
  let made: THREE.BufferGeometry[] = [];
  let lights: { light: THREE.Light; at: THREE.Vector3; soft: number; /** it moves only along the ceiling it is in */ flat?: boolean; /** it moves along the line of a ЛЕД лента: the parts of it, and its share of their length */ line?: { parts: NonNullable<Lamp['line']>; from: number; to: number } }[] = [];
  let windows: THREE.Light[] = [];
  /** where along their lines the ЛЕД ленти light from now, 0..1 */
  let share = 0;
  let frame = 0, quietFrom = 0, started = 0, sampleFrom = 0, tile: WebGLSync | null = null, checked = false;

  /** The materials as the path tracer needs them. */
  function materialOf(m: THREE.Material): THREE.Material {
    if (m instanceof THREE.MeshBasicMaterial) {
      // what shines in the live view gives light here. A лампа is in the middle of its bulb: a material with one side lets the light out
      // What is only seen to shine is a few times over white: enough to look lit in a bright Стая, while it is too narrow to light the Стая
      const emissive = m.userData.seenOnly ? m.color.clone().multiplyScalar(0.7) : m.color;
      return new THREE.MeshStandardMaterial({ color: '#000000', roughness: 1, emissive, transparent: m.transparent, opacity: m.opacity });
    }
    const out = m.clone();
    // with two sides it stops the light from wherever it comes
    if (!m.transparent) out.side = THREE.DoubleSide;
    // of the glass every ray sees all or nothing: with less of it there are fewer grains
    else out.opacity /= 2;
    return out;
  }
  function add(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh { made.push(geometry); const m = new THREE.Mesh(geometry, material); traced.add(m); return m; }
  function build(): void {
    const { scene, meshes, shades, background, lampLight } = subject(), { time, lamps } = scene.light, inside = !!scene.eye, t = LIGHT[time][inside ? 'inside' : 'outside'];
    for (const g of made) g.dispose();
    sky?.dispose(); made = []; windows = []; traced = new THREE.Scene();
    const materials = new Map<THREE.Material, THREE.Material>();
    for (const m of meshes) {
      const own = m.material as THREE.Material, copy = m.clone(false); let material = materials.get(own);
      if (!material) materials.set(own, material = materialOf(own));
      copy.material = material; copy.visible = true; traced.add(copy);
    }
    // over the cut walls of „Нощна схема“ the light of the лампи is stopped, as in the live view
    const shade = Object.assign(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }), { matte: true });
    for (const m of shades) {
      const copy = m.clone(false), top = m.position.y + m.scale.y / 2, bottom = Math.max(m.position.y - m.scale.y / 2, CUT + CLEAR); copy.material = shade; traced.add(copy);
      // a ray that goes through it goes on a little further, and would go through what is right behind it too
      copy.scale.y = top - bottom; copy.position.y = (top + bottom) / 2; copy.scale.z -= 2 * CLEAR;
    }
    // from outside a ceiling is seen only from under it. A material with one side lets the sun in through it; from over an Окачен
    // таван the wall there is not lit by the лампа under it
    if (!inside) for (const c of scene.ceilings) {
      const seen = camera.position.y < c.z; if (!seen && c.z === c.top) continue;
      add(new THREE.ShapeGeometry(new THREE.Shape(c.pts.map(([x, y]) => new THREE.Vector2(x, y)))).rotateX(Math.PI / 2), seen ? new THREE.MeshStandardMaterial({ color: OWN.white, roughness: 0.9 }) : shade).position.y = c.z;
    }
    // nor does what lights from a Ниша go over the board of its таван: its edge stops it
    if (!inside) for (const { mouth: m, glow, wall } of lamps) if (m && glow && wall) {
      const top = glow[0]!.z1, edge = add(new THREE.PlaneGeometry(m.w, top - m.z0), shade), out = m.d / 2 + CLEAR / 2;
      edge.position.set(m.x - wall.x * out, (top + m.z0) / 2, m.y - wall.y * out); edge.rotation.y = -m.a;
    }

    sky = new GradientEquirectTexture(64); sky.exponent = 1;
    sky.topColor.set(TIMES[time].sky).multiplyScalar(t.power); sky.bottomColor.set(TIMES[time].under).multiplyScalar(t.power); sky.update();
    traced.background = background.clone();

    lights = lamps.filter((l) => l.lit).flatMap((s) => s.points.map((p, i, { length }) => {
      const light = new THREE.PointLight(lampLight(s.colour), 0, LAMP.reach), flat = s.kind !== 'pendant'; shineAs(light, s, t.lamps);
      return { light, at: new THREE.Vector3(p.x, p.z, p.y), soft: flat ? s.r : SOFT, flat, ...(s.line ? { line: { parts: s.line, from: i / length, to: (i + 1) / length } } : {}) };
    }));
    if (!inside) traced.environment = sky;
    // into a Стая the sky comes through its прозорци: each gives its light, for it is seldom met by chance
    else for (const b of scene.blocks) if (b.of === 'glass') {
      const out = new THREE.Vector3(-Math.sin(b.a), 0, Math.cos(b.a)), at = new THREE.Vector3(b.x, (b.z0 + b.z1) / 2, b.y);
      const room = (side: number): boolean => scene.floors.some((f) => inPoly(f.pts, b.x + out.x * side * BEYOND, b.y + out.z * side * BEYOND));
      const into = [1, -1].filter(room); if (into.length !== 1) continue;
      const light = new THREE.RectAreaLight(sky.topColor.clone().lerp(sky.bottomColor, 0.5), 1, b.w, b.z1 - b.z0), to = out.multiplyScalar(into[0]!);
      light.position.copy(at).addScaledVector(to, b.d); light.lookAt(light.position.clone().add(to));
      traced.add(light); windows.push(light);
    }
    if (t.sun) {
      const light = new THREE.DirectionalLight(SUN_COLOUR, t.sun); traced.add(light.target);
      lights.push({ light, at: SUN, soft: SUN_WIDTH });
      // the ground is as bright as what is around it, but for the shadow of the flat; a matt surface gives back 7/8 of what it is lit with here
      const lit = sky.bottomColor.clone().lerp(sky.topColor, 5 / 6).multiplyScalar(inside ? 0 : 1).add(light.color.clone().multiplyScalar(t.sun * SUN.y / Math.PI)).multiplyScalar(7 / 8), c = background;
      const ground = add(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: new THREE.Color(c.r / lit.r, c.g / lit.g, c.b / lit.b), roughness: 1, specularIntensity: 0 }));
      ground.position.y = -GROUND;
    }
    for (const l of lights) traced.add(l.light);
    move();
  }
  /** Somewhere in its share of the line of a ЛЕД лента: `share`, 0..1, of it. */
  function along({ parts, from, to }: NonNullable<(typeof lights)[number]['line']>, share: number, at: THREE.Vector3): THREE.Vector3 {
    const runs = parts.map(({ a, b }) => Math.hypot(b.x - a.x, b.y - a.y));
    let left = (from + share * (to - from)) * runs.reduce((L, w) => L + w, 0), i = 0;
    while (i < runs.length - 1 && left > runs[i]!) left -= runs[i++]!;
    // under a lower Окачен таван than its point is on it goes down with the line
    const { a, b } = parts[i]!, k = runs[i] ? left / runs[i]! : 0;
    return at.set(a.x + (b.x - a.x) * k, a.z, a.y + (b.y - a.y) * k);
  }
  /** Moves every light a little, that of a ЛЕД лента along its line: over the samples its shadows come out soft. */
  function move(): void {
    // evenly along it whatever the samples are, or a лента by a wall would come out in spots
    share = (share + GOLDEN) % 1;
    for (const { light, at, soft, flat, line } of lights) {
      if (line) along(line, share, at);
      light.position.randomDirection().multiplyScalar(soft * Math.cbrt(Math.random())); if (flat) light.position.y = 0; light.position.add(at); light.updateMatrixWorld();
    }
  }

  function begin(): void {
    build();
    // one pixel of it for one of the page, or more on a small sharp screen, where the time is enough for them
    const { x: width, y: height } = renderer.getSize(new THREE.Vector2()), more = Math.sqrt(PIXELS / (width * height));
    tracer.renderScale = Math.max(1, Math.min(window.devicePixelRatio || 1, renderer.getPixelRatio(), more)) / renderer.getPixelRatio(); tracer.tiles.set(4, 4);
    tracer.setScene(traced, camera);
    started = 0;
  }
  function drop(): void { if (tile) gl.deleteSync(tile); tile = null; }
  function report(): void { on.progress({ samples: Math.floor(tracer.samples), of: SAMPLES, seconds: started ? (performance.now() - started) / 1000 : 0 }); }
  /** The picture so far, smoothed less the more samples it has, on the screen or in `target`. */
  function show(target: THREE.WebGLRenderTarget | null): void {
    const { width, height } = tracer.target, clear = Math.min(1, tracer.samples / SAMPLES);
    toned.setSize(width, height);
    tone.render(renderer, toned, tracer.target, 0, false);
    smooth.sigma = 4 - 1.5 * clear; smooth.threshold = 0.22 - 0.11 * clear;
    renderer.setRenderTarget(target); quad.render(renderer); renderer.setRenderTarget(null);
  }
  function step(now: number): void {
    frame = requestAnimationFrame(guarded);
    if (quietFrom) { if (now - quietFrom < QUIET) return; quietFrom = 0; begin(); return; }
    if (tile) {
      if (gl.getSyncParameter(tile, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      drop();
      if (Number.isInteger(tracer.samples)) {
        const n = Math.ceil(Math.sqrt((now - sampleFrom) / BREAK)); sampleFrom = now;
        tracer.tiles.setScalar(Math.min(8, Math.max(1, n)));
        show(null); report();
        if (tracer.samples >= SAMPLES) { cancelAnimationFrame(frame); frame = 0; return; }
        move(); inner._pathTracer.material.lights.updateFrom([...lights.map((l) => l.light), ...windows]);
      }
    }
    tracer.renderSample();
    if (inner.isCompiling) return;
    if (!checked) {
      const { currentProgram } = renderer.properties.get(inner._pathTracer.material) as { currentProgram?: { diagnostics?: { runnable: boolean } } };
      if (currentProgram?.diagnostics?.runnable === false) throw new Error('the device does not take the shader');
      checked = true;
    }
    if (!started) started = sampleFrom = now;
    tile = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  }
  const guarded = (now: number): void => { try { step(now); } catch (e) { console.error(e); stop(); on.failed(); } };

  function changed(): void { drop(); if (tracer.samples) tracer.reset(); started = 0; quietFrom = performance.now(); report(); if (!frame) frame = requestAnimationFrame(guarded); }
  // what it keeps for a picture is let go
  function stop(): void { cancelAnimationFrame(frame); frame = 0; drop(); if (!gl.isContextLost()) inner._pathTracer.setSize(1, 1); toned.dispose(); }
  return {
    changed, stop,
    picture() {
      if (tracer.samples < 1) return null;
      const { width, height } = tracer.target, target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }), px = new Uint8Array(width * height * 4);
      try { show(target); renderer.readRenderTargetPixels(target, 0, 0, width, height, px); } finally { target.dispose(); }
      const out = document.createElement('canvas'); out.width = width; out.height = height;
      const pen = out.getContext('2d'); if (!pen) throw new Error('no canvas for the picture');
      const data = pen.createImageData(width, height), row = width * 4;
      // the rows come from the bottom up
      for (let y = 0; y < height; y++) data.data.set(px.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
      for (let i = 3; i < data.data.length; i += 4) data.data[i] = 255;
      pen.putImageData(data, 0, 0);
      return out;
    },
  };
}
