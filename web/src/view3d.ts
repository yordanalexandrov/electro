// 3D view (three.js 0.128): scene, raycasting, pointer input.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CablePoint, CableSegment, Device, Strip } from '@electro/shared';
import { sectionColour, TYPES, WALL_T, ZSTEP } from '@electro/shared/constants.ts';
import { cableType, isDeviceTool } from './constants.ts';
import {
  bounds, cableById, ceilingHeightAt, ceilingOnRay, devById, devMount, devPos, isCeil, isNiche, isStrip, nearestWall, projWall, ptPos, roomAt, roomName, sideOf, sideRaw, snapGrid, wallById, wallLen, wallN, wallOff, wallPieces, wallPt, wallPtLabel, ceilH, type XYZ } from '@electro/shared/geometry.ts';
import { addColumn, addDevice, addHole, addRoomCeiling, commit, pushHistoryMark, revertChange, setMaterial, type HistoryMark } from './model.ts';
import { FingerTaps, LONG_PRESS_MS, pointerKind, pressMode, PressTrack, yieldsToPen, ZONES } from './input.ts';
import { role } from './pointer.ts';
import { closeWhich, offerWhich } from './which.ts';
import { cablePath, cablePt } from '@electro/shared/cablePath.ts';
import { modulePlaces, overPlaces } from '@electro/shared/frames.ts';
import { BOARD, type LiningAt, type ZoneAt } from '@electro/shared/cavity.ts';
import { beamEnd, beamSolid, columnPlace, columnSolid, holeDir, holePos, holeThrough, outsideSolids, selectableIn, type Solid } from '@electro/shared/structure.ts';
import { levelSurface, wallZones } from '@electro/shared/belts.ts';
import { ZONE_COLOURS, ZONE_OPACITY, zoneShapes, type BathZone } from '@electro/shared/bathZones.ts';
import { moveDevice } from '@electro/shared/devices.ts';
import { beltPoint, ceilingPoint, drawsStrip, holeSnap, dragDevice, dragWall, floorPoint, keepsCables, onKeepKey, lastDraftPt, lastDraftZ, placesOnWall, placeZ, snapWallPoint, snapZ, STRIP_IN_PLAN, type Drag } from './snap.ts';
import { boardPieces } from '@electro/shared/niche.ts';
import { stripMiddle, stripParts } from '@electro/shared/strips.ts';
import { profileOut } from '@electro/shared/visualization.ts';
import { cleanPt } from '@electro/shared/drawing.ts';
import { app, beltsShown, focusNow, onStage, geometryOff, penMode, shows3, snapOn, splitOn, zone, type Snap } from './state.ts';
import { C, markColour, readColors, UNRESOLVED_YELLOW } from './theme.ts';
import { beamTap, cableTap, ceilingTap, liningTap, wallTap, zoneTap } from './tools.ts';
import { rebuild, renderPointer, toast } from './ui.ts';
import { clamp, cm, fmt } from '@electro/shared/util.ts';
import { $ } from './util.ts';
import { showObjectChecks } from './checksPanel.ts';
import { badgeAt } from './marks.ts';
import { checkMarks, MARK_SIGN, type CheckMark, type Selection } from '@electro/shared/validate.ts';
import { unresolvedDots } from '@electro/shared/unresolved.ts';
import { cableCircuitColour } from '@electro/shared/circuits.ts';

/** A name over an object, or the badge of a Проверка (`badge`), which shows even with the names off. */
interface Label3 { el: HTMLDivElement; pos: THREE.Vector3; badge?: boolean }
interface T3State {
  ok: boolean;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  el: HTMLCanvasElement;
  controls: OrbitControls;
  gStatic: THREE.Group; gFloor: THREE.Group; gWalls: THREE.Group; gStruct: THREE.Group;
  /** Окачени тавани, Обшивки and Забранени зони: picked after anything else under the pointer, so that they do not cover the installation */
  gCav: THREE.Group; gBelts: THREE.Group; gZones: THREE.Group; gDev: THREE.Group; gCab: THREE.Group; gHandles: THREE.Group; gOver: THREE.Group;
  ray: THREE.Raycaster;
  ndc: THREE.Vector2;
  occ?: THREE.Raycaster;
  G: { cyl: THREE.CylinderGeometry; sph: THREE.SphereGeometry; box: THREE.BoxGeometry };
  mats: Record<string, THREE.Material>;
  disp: THREE.BufferGeometry[];
  labels: Label3[];
  UP: THREE.Vector3;
  ceilGrid?: THREE.GridHelper;
  tip: { pos: THREE.Vector3; text: string } | null;
}
export const T3 = { ok: false } as T3State;
let dirty3 = true;
export function markDirty3(): void { dirty3 = true; }

export function init3D(): boolean {
  let renderer: THREE.WebGLRenderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); } catch { return false; }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const el = renderer.domElement; el.id = 'cv3'; $('stage').insertBefore(el, $('labels'));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 300);
  camera.position.set(6, 10, 14);
  T3.renderer = renderer; T3.scene = scene; T3.camera = camera; T3.el = el;
  bindPointer3(el); // our handlers run before OrbitControls' handlers
  const controls = new OrbitControls(camera, el);
  controls.enableDamping = true; controls.dampingFactor = 0.14; controls.screenSpacePanning = true;
  controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 0.6; controls.maxDistance = 80;
  controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
  controls.addEventListener('change', () => { dirty3 = true; });
  T3.controls = controls;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8890a0, 0.8));
  const sun = new THREE.DirectionalLight(0xffffff, 0.55); sun.position.set(6, 14, 9); scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.25); fill.position.set(-8, 6, -5); scene.add(fill);
  T3.gStatic = new THREE.Group(); T3.gFloor = new THREE.Group(); T3.gWalls = new THREE.Group(); T3.gStruct = new THREE.Group(); T3.gCav = new THREE.Group(); T3.gBelts = new THREE.Group(); T3.gZones = new THREE.Group(); T3.gDev = new THREE.Group(); T3.gCab = new THREE.Group(); T3.gHandles = new THREE.Group(); T3.gOver = new THREE.Group();
  [T3.gStatic, T3.gFloor, T3.gWalls, T3.gStruct, T3.gCav, T3.gBelts, T3.gZones, T3.gDev, T3.gCab, T3.gHandles, T3.gOver].forEach((g) => scene.add(g));
  T3.ray = new THREE.Raycaster(); T3.ndc = new THREE.Vector2();
  T3.G = { cyl: new THREE.CylinderGeometry(1, 1, 1, 10, 1), sph: new THREE.SphereGeometry(1, 16, 12), box: new THREE.BoxGeometry(1, 1, 1) };
  T3.mats = {}; T3.disp = []; T3.labels = []; T3.tip = null;
  T3.UP = new THREE.Vector3(0, 1, 0);
  T3.ok = true;
  applyTheme3();
  new ResizeObserver(resize3D).observe(el);
  resize3D();
  (function loop() { requestAnimationFrame(loop); if (!shows3()) return; controls.update(); if (dirty3) { dirty3 = false; renderer.render(scene, camera); updateLabels3(); } })();
  return true;
}
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** The colours of стоманобетон (walls, Греди, Колони) and гипсокартон in 3D. */
const CONCRETE = '#9aa1aa', DRYWALL = '#ece8df';
export function resize3D(): void { if (!T3.ok) return; const r = T3.el.getBoundingClientRect(); if (!r.width || !r.height) return; T3.renderer.setSize(r.width, r.height, false); T3.camera.aspect = r.width / r.height; T3.camera.updateProjectionMatrix(); dirty3 = true; }
function mat3<M extends THREE.Material>(key: string, make: () => M): M { if (!T3.mats[key]) T3.mats[key] = make(); return T3.mats[key] as M; }
function lambert(color: string, extra?: THREE.MeshLambertMaterialParameters) { return mat3('l' + color + JSON.stringify(extra || {}), () => new THREE.MeshLambertMaterial(Object.assign({ color }, extra || {}))); }
export function applyTheme3(): void {
  if (!T3.ok) return; readColors();
  Object.values(T3.mats).forEach((m) => m.dispose()); T3.mats = {};
  T3.scene.background = new THREE.Color(C.paper);
  const g = T3.gStatic; g.children.slice().forEach((o) => { g.remove(o); (o as THREE.Mesh).geometry?.dispose(); });
  const minor = new THREE.GridHelper(60, 600, C.gm, C.gm); minor.position.y = 0.001;
  const major = new THREE.GridHelper(60, 60, C.gM, C.gM); major.position.y = 0.002;
  g.add(minor, major);
  const ceil = new THREE.GridHelper(60, 120, C.acc, C.acc); const cm_ = ceil.material as THREE.Material; cm_.transparent = true; cm_.opacity = 0.16; cm_.depthWrite = false; T3.ceilGrid = ceil; g.add(ceil);
  rebuild3D();
}
/** G key: grid visibility in 3D (the ceiling grid follows the tool instead). */
export function setGrid3(show: boolean): void { if (!T3.ok) return; T3.gStatic.children.forEach((o) => { if (o !== T3.ceilGrid) o.visible = show; }); dirty3 = true; }
/**
 * Of two faces in one plane the same one is always drawn on top, instead of patches of both: a Колона over
 * a Греда over a wall. The lower layer is drawn a fraction of a millimetre smaller (`inset`) and a step back
 * in depth (`behind`), which holds from afar too.
 */
const LAYER = { column: 0, beam: 1, concrete: 2, brick: 3, drywall: 4 } as const;
type Layer = keyof typeof LAYER;
const behind = (l: Layer): THREE.MeshLambertMaterialParameters => ({ polygonOffset: true, polygonOffsetFactor: LAYER[l] * 0.3, polygonOffsetUnits: LAYER[l] + 1 });
/** Makes a box of `w` × `h` × `d` m smaller from all sides but the floor, for its layer. */
function inset(m: THREE.Mesh, l: Layer, w: number, h: number, d: number): void {
  const e = LAYER[l] * 0.0005;
  m.scale.x *= (w - 2 * e) / w; m.scale.y *= (h - e) / h; m.scale.z *= (d - 2 * e) / d; m.position.y -= e / 2;
}
/** The edges of a box as lines, without what of them is in `solids`. */
function addEdges3(g: THREE.Group, m: THREE.Mesh, mat: THREE.Material, solids: readonly Solid[]): void {
  const eg = new THREE.EdgesGeometry(m.geometry), pos = eg.getAttribute('position'), pts: THREE.Vector3[] = [];
  m.updateMatrix();
  const at = (i: number) => { const v = new THREE.Vector3().fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(m.matrix); return { x: v.x, y: v.z, z: v.y }; };
  for (let i = 0; i < pos.count; i += 2) for (const ends of outsideSolids(at(i), at(i + 1), solids)) for (const v of ends) pts.push(V3(v.x, v.z, v.y));
  eg.dispose(); if (!pts.length) return;
  const geo = new THREE.BufferGeometry().setFromPoints(pts); T3.disp.push(geo); g.add(new THREE.LineSegments(geo, mat));
}
function clearGroup(g: THREE.Group): void { g.children.slice().forEach((o) => g.remove(o)); }
const toV3 = (q: XYZ): THREE.Vector3 => V3(q.x, q.z, q.y);
const fromV3 = (v: THREE.Vector3): XYZ => ({ x: v.x, y: v.z, z: v.y });
function devFrame3(d: Device) { const { pos, out, wall } = devMount(app.S, d); return { pos: toV3(pos), n: toV3(out), wall }; }
const pt3 = (p: CablePoint): THREE.Vector3 => toV3(cablePt(app.S, p));
const path3 = (pts: CablePoint[], segs: readonly CableSegment[] = []): THREE.Vector3[] => cablePath(app.S, pts, segs).map(toV3);
function seg3(group: THREE.Group, a: THREE.Vector3, b: THREE.Vector3, r: number, mat: THREE.Material, ud?: object): void {
  const d = b.clone().sub(a); const len = d.length(); if (len < 1e-4) return;
  const m = new THREE.Mesh(T3.G.cyl, mat); m.scale.set(r, len, r); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(T3.UP, d.normalize());
  if (ud) m.userData = ud; group.add(m);
}
function ball3(group: THREE.Group, p: THREE.Vector3, r: number, mat: THREE.Material, ud?: object): THREE.Mesh { const m = new THREE.Mesh(T3.G.sph, mat); m.scale.setScalar(r); m.position.copy(p); if (ud) m.userData = ud; group.add(m); return m; }
/** A zone in the баня: the nearer the water, the stronger the colour. */
function zoneMat(zone: BathZone): THREE.Material {
  return mat3('zone' + zone, () => new THREE.MeshBasicMaterial({ color: ZONE_COLOURS[zone], transparent: true, opacity: ZONE_OPACITY[zone], depthWrite: false, side: THREE.DoubleSide }));
}
export function rebuild3D(): void {
  if (!T3.ok) return; readColors();
  const S = app.S, sel = app.sel, xray = app.xray;
  T3.disp.forEach((g) => g.dispose()); T3.disp = [];
  [T3.gFloor, T3.gWalls, T3.gStruct, T3.gCav, T3.gBelts, T3.gZones, T3.gDev, T3.gCab, T3.gHandles].forEach(clearGroup);
  T3.labels = []; document.querySelectorAll('#labels .lbl').forEach((e) => e.remove());
  const H = ceilH(S);
  const see = xray ? { transparent: true, opacity: 0.28, depthWrite: false } : {};
  // the Материал на стена shows in its colour: стоманобетон grey, гипсокартон light
  const wallMats = { concrete: lambert(CONCRETE, { ...see, ...behind('concrete') }), brick: lambert(C.wall3, { ...see, ...behind('brick') }), drywall: lambert(DRYWALL, { ...see, ...behind('drywall') }) };
  const seeSel = xray ? { transparent: true, opacity: 0.45, depthWrite: false } : {}, wallSel = lambert(C.acc, { ...seeSel, ...behind('concrete') });
  const edgeMat = mat3('edge', () => new THREE.LineBasicMaterial({ color: C.wall, transparent: true, opacity: 0.55 }));
  const columns = S.columns.map((c) => columnSolid(c, H)), beams = S.beams.map((b) => beamSolid(b, H)), solids = [...columns, ...beams];
  for (const w of S.layout.walls) {
    const L = wallLen(w); if (L < 0.02) continue; const th = w.th || WALL_T; const isSel = sel && sel.kind === 'wall' && sel.id === w.id;
    const ux = (w.x2 - w.x1) / L, uy = (w.y2 - w.y1) / L, rot = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    for (const { a, b, z0, z1 } of wallPieces(S, w)) {
      const geo = new THREE.BoxGeometry(b - a, z1 - z0, th); T3.disp.push(geo); const mid = (a + b) / 2;
      const m = new THREE.Mesh(geo, isSel ? wallSel : wallMats[w.material]); m.position.set(w.x1 + ux * mid, (z0 + z1) / 2, w.y1 + uy * mid); m.rotation.y = rot;
      m.userData = { kind: 'wall', id: w.id }; T3.gWalls.add(m);
      addEdges3(T3.gWalls, m, edgeMat, solids); inset(m, w.material, b - a, z1 - z0, th);
    }
  }
  // the belts on both faces of every wall (§9 т. 3, §10 т. 7): shown by overlay3D
  const beltMat = mat3('belt', () => new THREE.MeshBasicMaterial({ color: C.acc, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  for (const w of S.layout.walls) {
    const L = wallLen(w); if (L < 0.02) continue; const th = w.th || WALL_T, n = wallN(w), rot = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    for (const z of wallZones(S, w, S.settings.beltProfile)) {
      const geo = new THREE.PlaneGeometry(z.u1 - z.u0, z.z1 - z.z0); T3.disp.push(geo); const mid = (z.u0 + z.u1) / 2 / L;
      for (const side of [1, -1]) {
        const p = { x: w.x1 + (w.x2 - w.x1) * mid + n.x * side * (th / 2 + 0.004), y: w.y1 + (w.y2 - w.y1) * mid + n.y * side * (th / 2 + 0.004) };
        const m = new THREE.Mesh(geo, beltMat); m.position.set(p.x, (z.z0 + z.z1) / 2, p.y); m.rotation.y = rot; T3.gBelts.add(m);
      }
    }
  }
  // the zones 0/1/2 in the баня (§10 т. 7): see-through prisms, shown by overlay3D
  for (const z of zoneShapes(S)) {
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(z.pts.map((p) => new THREE.Vector2(p.x, p.y))), { depth: z.z1 - z.z0, bevelEnabled: false }); T3.disp.push(geo);
    const m = new THREE.Mesh(geo, zoneMat(z.zone)); m.rotation.x = Math.PI / 2; m.position.y = z.z1; m.renderOrder = 3 - z.zone; T3.gZones.add(m);
  }
  // the Конструкция: Греди under the ceiling, Колони from the floor to the ceiling, Отвори through them (§8)
  const structSel = lambert(C.acc, seeSel);
  const solid3 = (o: Solid, kind: 'beam' | 'column', id: string, hidden: readonly Solid[]) => {
    const isSel = sel?.kind === kind && sel.id === id;
    const m = new THREE.Mesh(T3.G.box, lambert(isSel ? C.acc : CONCRETE, { ...(isSel ? seeSel : see), ...behind(kind) }));
    m.scale.set(o.w, o.z1 - o.z0, o.d); m.position.set(o.x, (o.z0 + o.z1) / 2, o.y); m.rotation.y = -o.a;
    m.userData = { kind, id }; T3.gStruct.add(m);
    addEdges3(T3.gStruct, m, edgeMat, hidden); inset(m, kind, o.w, o.z1 - o.z0, o.d);
  };
  S.beams.forEach((b, i) => {
    const o = beams[i]!; if (o.w < 0.02) return;
    solid3(o, 'beam', b.id, [...columns, ...beams.slice(0, i)]);
    addLabel3(b.name, V3(o.x, o.z0 - 0.05, o.y), sel?.kind === 'beam' && sel.id === b.id);
  });
  S.columns.forEach((c, i) => {
    solid3(columns[i]!, 'column', c.id, columns.slice(0, i));
    addLabel3(c.name, V3(c.x, H + 0.05, c.y), sel?.kind === 'column' && sel.id === c.id);
  });
  const holeMat = mat3('hole', () => new THREE.MeshBasicMaterial({ color: C.fg })), holePerm = mat3('holeP', () => new THREE.MeshBasicMaterial({ color: C.warn }));
  for (const o of S.holes) {
    const p = holePos(S, o), d = holeDir(S, o), through = holeThrough(S, o);
    const isSel = sel?.kind === 'hole' && sel.id === o.id;
    const m = new THREE.Mesh(T3.G.cyl, isSel ? structSel : o.status === 'permitted' ? holePerm : holeMat);
    m.scale.set(o.dia / 2, through + 0.02, o.dia / 2); m.position.set(p.x, p.z, p.y); m.quaternion.setFromUnitVectors(T3.UP, V3(d.x, 0, d.y));
    m.userData = { kind: 'hole', id: o.id }; T3.gStruct.add(m);
  }
  // Окачени тавани (see-through, at the height of their gypsum board), Обшивки in front of their face, Забранени зони in red (§8)
  const cavSel = mat3('cavSel', () => new THREE.MeshBasicMaterial({ color: C.acc, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  const ceilMat = mat3('ceilT', () => new THREE.MeshLambertMaterial({ color: DRYWALL, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
  const liningMat = lambert(DRYWALL, see), zoneMat3 = mat3('zoneT', () => new THREE.MeshBasicMaterial({ color: C.bad, transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide }));
  for (const c of S.ceilings) {
    const geo = new THREE.ShapeGeometry(boardPieces(S, c).map((pts) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))))); T3.disp.push(geo);
    const isSel = sel?.kind === 'ceiling' && sel.id === c.id;
    const m = new THREE.Mesh(geo, isSel ? cavSel : ceilMat); m.rotation.x = Math.PI / 2; m.position.y = c.h; m.userData = { kind: 'ceiling', id: c.id }; T3.gCav.add(m);
  }
  for (const l of S.linings) {
    const w = wallById(S, l.wallId); if (!w) continue;
    const L = wallLen(w) * (l.t2 - l.t1), d = l.depth + BOARD, n = wallN(w), mid = wallPt(w, (l.t1 + l.t2) / 2), k = l.side * ((w.th || WALL_T) / 2 + d / 2);
    const isSel = sel?.kind === 'lining' && sel.id === l.id;
    const m = new THREE.Mesh(T3.G.box, isSel ? cavSel : liningMat); m.scale.set(L, H, d); m.position.set(mid.x + n.x * k, H / 2, mid.y + n.y * k); m.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
    m.userData = { kind: 'lining', id: l.id }; T3.gCav.add(m);
  }
  for (const z of S.zones) {
    const isSel = sel?.kind === 'zone' && sel.id === z.id, mat = isSel ? cavSel : zoneMat3;
    if (z.on === 'wall') {
      const w = wallById(S, z.wallId); if (!w) continue;
      const geo = new THREE.PlaneGeometry(wallLen(w) * (z.t2 - z.t1), z.z2 - z.z1); T3.disp.push(geo);
      const n = wallN(w), mid = wallPt(w, (z.t1 + z.t2) / 2), k = z.side * ((w.th || WALL_T) / 2 + 0.006);
      const m = new THREE.Mesh(geo, mat); m.position.set(mid.x + n.x * k, (z.z1 + z.z2) / 2, mid.y + n.y * k); m.rotation.y = -Math.atan2(w.y2 - w.y1, w.x2 - w.x1);
      m.userData = { kind: 'zone', id: z.id }; T3.gCav.add(m);
    } else {
      const geo = new THREE.PlaneGeometry(z.x2 - z.x1, z.y2 - z.y1); T3.disp.push(geo);
      const cx = (z.x1 + z.x2) / 2, cy = (z.y1 + z.y2) / 2, y = z.on === 'floor' ? 0.008 : ceilingHeightAt(S, cx, cy) - 0.006;
      const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.set(cx, y, cy); m.userData = { kind: 'zone', id: z.id }; T3.gCav.add(m);
    }
  }
  // room floors and furniture (not pickable)
  const floorMat = lambert(C.floor, { side: THREE.DoubleSide });
  for (const r of S.layout.rooms) {
    const sh = new THREE.Shape(r.pts.map(([x, y]) => new THREE.Vector2(x, y))); const geo = new THREE.ShapeGeometry(sh); T3.disp.push(geo);
    const m = new THREE.Mesh(geo, floorMat); m.rotation.x = Math.PI / 2; m.position.y = 0.004; T3.gFloor.add(m);
  }
  const furnMat = lambert('#b9c1cc', { transparent: true, opacity: 0.55 });
  for (const f of S.layout.furniture) {
    const m = new THREE.Mesh(T3.G.box, furnMat); m.scale.set(f.w, f.h, f.d); m.position.set(f.x, f.h / 2, f.y); m.rotation.y = -(f.a || 0); T3.gFloor.add(m);
    addLabel3(f.name, V3(f.x, f.h + 0.05, f.y), false, 'furn');
  }
  // the marks of the Проверки (§10 т. 6): an outline and a badge in the colour of the most severe one
  const marks = checkMarks(app.checks, sel, app.showAllWarnings);
  // the yellow dot of a Нерешена стойност (§11 т. 4): small, as the outline is for the Проверки
  const dots = unresolvedDots(S);
  const dotMat = mat3('unresolved', () => new THREE.MeshBasicMaterial({ color: UNRESOLVED_YELLOW }));
  const markMat = (m: CheckMark) => mat3('mark-' + m, () => new THREE.MeshBasicMaterial({ color: markColour(m), transparent: true, opacity: 0.45, depthWrite: false }));
  // devices
  const inv = mat3('inv', () => new THREE.MeshBasicMaterial({ visible: false }));
  const halo = mat3('halo', () => new THREE.MeshBasicMaterial({ color: C.acc, transparent: true, opacity: 0.35, depthWrite: false }));
  // in „Конструкция“ the installation fades and is not picked (§8 т. 2); in „Осветление“ what is not lighting fades (§7 т. 4), and what „Покажи“ is not on
  const faint = { transparent: true, opacity: 0.25, depthWrite: false };
  let fade: typeof faint | undefined; const focus = focusNow(), seen = onStage();
  // a row of „Сметка“ lights its objects and the rest fades (§12 т. 9)
  const fadeIf = (id: string) => { fade = app.mode === 'construction' || (!!focus && !focus.has(id)) || (!!app.lit && !app.lit.has(id)) ? faint : undefined; };
  const fadeL = (col: string, extra?: THREE.MeshLambertMaterialParameters) => lambert(col, fade ? { ...extra, ...fade } : extra);
  const glow = { emissive: '#ffb43a', emissiveIntensity: 0.6 };
  // a ЛЕД лента: its Профил and what shines of it along every part, вграден or открит, with a block at its захранен край; in a Ниша it is on the edge of the board, by the процеп
  const strip3 = (d: Strip): void => {
    const isSel = sel?.kind === 'device' && sel.id === d.id, mark = marks.get(d.id), niche = isNiche(d), out = niche ? 0 : profileOut(S, d);
    const mid = toV3(stripMiddle(S, d)), fed = devPos(S, d);
    for (const p of stripParts(S, d)) {
      const L = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y); if (L < 1e-4) continue;
      const bar = (w: number, h: number, y: number, mat: THREE.Material, ud?: object) => {
        const m = new THREE.Mesh(T3.G.box, mat); m.scale.set(L, h, w); m.position.set((p.a.x + p.b.x) / 2, y, (p.a.y + p.b.y) / 2); m.rotation.y = -Math.atan2(p.b.y - p.a.y, p.b.x - p.a.x);
        if (ud) m.userData = ud; T3.gDev.add(m);
      };
      // 3D is mostly looked at from above: what shines is seen over the ceiling too, a little wider than it is made
      if (niche) bar(0.02, 0.02, p.z + 0.01, fadeL('#ffd27a', glow));
      else { bar(0.045, out, p.z - out / 2, fadeL('#3b434e')); bar(0.03, out + 0.012, p.z - out / 2, fadeL('#ffd27a', glow)); }
      if (isSel) bar(0.1, 0.08, p.z - 0.03, halo);
      if (mark) bar(0.13, 0.1, p.z - 0.03, markMat(mark));
      bar(0.14, 0.12, p.z - 0.05, inv, { kind: 'device', id: d.id });
    }
    const end = new THREE.Mesh(T3.G.box, fadeL('#3b434e')); end.scale.set(0.05, 0.03, 0.05); end.position.set(fed.x, fed.z - 0.015, fed.y); end.userData = { kind: 'device', id: d.id }; T3.gDev.add(end);
    if (mark) addBadge3(d.id, mark, mid);
    if (dots.has(d.id)) ball3(T3.gDev, V3(fed.x + 0.06, fed.z - 0.05, fed.y), 0.045, dotMat);
    addLabel3(d.name, mid.clone().add(V3(0, -0.08, 0)), isSel);
  };
  for (const d of S.devices) {
    if (!seen(d.id)) continue;
    fadeIf(d.id);
    if (isStrip(d)) { strip3(d); continue; }
    const f = devFrame3(d); const g = new THREE.Group(); g.position.copy(f.pos);
    if (f.wall) g.lookAt(f.pos.clone().add(f.n)); else g.rotation.x = Math.PI / 2; // local +Z points out of the mounting surface
    const B = (sx: number, sy: number, sz: number, z: number, col: string) => { const m = new THREE.Mesh(T3.G.box, fadeL(col)); m.scale.set(sx, sy, sz); m.position.z = z; g.add(m); return m; };
    const Cy = (r: number, h: number, z: number, col: string, extra?: THREE.MeshLambertMaterialParameters) => { const m = new THREE.Mesh(T3.G.cyl, fadeL(col, extra)); m.scale.set(r, h, r); m.rotation.x = Math.PI / 2; m.position.z = z; g.add(m); return m; };
    if (d.type === 'panel') { B(0.34, 0.46, 0.1, 0.05, '#3b434e'); B(0.27, 0.36, 0.012, 0.104, '#68727f'); B(0.2, 0.04, 0.01, 0.112, '#f08a24'); }
    else if (d.type === 'frame') {
      // the plate with a place per slot, along the wall or up it, and each Модул on its places
      B(...overPlaces(d, d.slots, 0.13), 0.008, 0.004, '#3b434e');
      for (const { m, u, v } of modulePlaces(d)) {
        const at = (x: THREE.Mesh, off = 0) => { x.position.x = u + off; x.position.y = v; };
        at(B(...overPlaces(d, m.size, 0.11), 0.014, 0.012, '#f7f8fa'));
        if (m.kind === 'socket') at(Cy(0.04, 0.012, 0.024, '#2f7fd9'));
        else if (m.kind === 'lan') at(B(0.045, 0.032, 0.012, 0.024, '#2f9e63')); // the port of a LAN розетка
        else m.keys.forEach((_, k) => at(B(0.05 / m.keys.length, 0.075, 0.012, 0.025, '#d98a2b'), (k - (m.keys.length - 1) / 2) * 0.027));
      }
    }
    else if (d.type === 'box') { Cy(0.05, 0.04, 0.02, '#8d96a2'); Cy(0.052, 0.006, 0.042, '#aab2bc'); }
    else if (d.type === 'outlet') { B(0.09, 0.09, 0.03, 0.015, '#f7f8fa'); Cy(0.012, 0.03, 0.045, '#3b434e'); }
    // a Луна is flat in its ceiling: a white ring and what shines in it
    else if (d.type === 'light' && d.kind === 'downlight') { Cy(0.07, 0.012, 0.006, '#f7f8fa'); Cy(0.05, 0.012, 0.012, '#ffd27a', glow); }
    else if (d.type === 'light') { Cy(0.006, 0.16, 0.08, '#3b434e'); const b = new THREE.Mesh(T3.G.sph, fadeL('#ffd27a', glow)); b.scale.setScalar(0.075); b.position.z = 0.22; g.add(b); }
    const isSel = !!sel && sel.kind === 'device' && sel.id === d.id, hangs = d.type === 'light' && d.kind === 'pendant';
    if (isSel) { const h = new THREE.Mesh(T3.G.sph, halo); h.scale.setScalar(0.17); h.position.z = hangs ? 0.2 : 0.04; g.add(h); }
    const mark = marks.get(d.id);
    if (mark) {
      const o = new THREE.Mesh(T3.G.sph, markMat(mark)); o.scale.setScalar(d.type === 'panel' ? 0.32 : 0.2); o.position.z = hangs ? 0.2 : 0.04; g.add(o);
      g.updateMatrixWorld(); addBadge3(d.id, mark, o.getWorldPosition(new THREE.Vector3()));
    }
    if (dots.has(d.id)) { const o = new THREE.Mesh(T3.G.sph, dotMat); o.scale.setScalar(0.045); o.position.set(d.type === 'panel' ? -0.2 : -0.09, d.type === 'panel' ? 0.26 : 0.09, 0.08); g.add(o); }
    const px = new THREE.Mesh(T3.G.sph, inv); px.scale.setScalar(d.type === 'panel' ? 0.26 : 0.13); px.position.z = hangs ? 0.18 : 0.05; px.userData = { kind: 'device', id: d.id }; g.add(px);
    T3.gDev.add(g);
    addLabel3(d.name, f.wall ? f.pos.clone().addScaledVector(f.n, 0.08).add(V3(0, d.type === 'panel' ? 0.3 : 0.1, 0)) : f.pos.clone().addScaledVector(f.n, hangs ? 0.32 : 0.08), isSel);
  }
  // cables
  for (const c of S.cables) {
    const isSel = sel && sel.kind === 'cable' && sel.id === c.id;
    if (!seen(c.id)) continue;
    fadeIf(c.id);
    const m = fadeL(app.planColor === 'circuit' ? cableCircuitColour(S, c, C.muted) : c.color, isSel ? { emissive: C.acc, emissiveIntensity: 0.45 } : {});
    const P = path3(c.points, c.segments); const r = isSel ? 0.016 : 0.011;
    for (let i = 1; i < P.length; i++) { seg3(T3.gCab, P[i - 1]!, P[i]!, r, m); seg3(T3.gCab, P[i - 1]!, P[i]!, 0.06, inv, { kind: 'cable', id: c.id }); }
    for (const p of P) ball3(T3.gCab, p, r, m);
    if (dots.has(c.id) && P.length > 1) ball3(T3.gCab, P[0]!.clone().lerp(P[1]!, 1 / 3), 0.035, dotMat);
    const mark = marks.get(c.id);
    if (mark && P.length > 1) {
      const mm = markMat(mark);
      for (let i = 1; i < P.length; i++) seg3(T3.gCab, P[i - 1]!, P[i]!, 0.04, mm);
      const k = Math.floor((P.length - 1) / 2); addBadge3(c.id, mark, P[k]!.clone().lerp(P[k + 1]!, 0.5));
    }
  }
  // handles for the selection, as big as the last pointer wants them (§16 т. 3): a mouse's are as they were
  const hsz = zone().handle / ZONES.mouse.handle;
  const hm = mat3('handle', () => new THREE.MeshBasicMaterial({ color: C.acc, depthTest: false, transparent: true, opacity: 0.9 }));
  // on a phone there are no handles (§16 т. 9)
  if (sel && sel.kind === 'cable' && !geometryOff()) { const c = cableById(S, sel.id); if (c) c.points.forEach((p, i) => { if (p.kind === 'device') return; const b = ball3(T3.gHandles, pt3(p), 0.045 * hsz, hm, { kind: 'handle', h: 'cablePt', id: c.id, idx: i }); b.renderOrder = 10; }); }
  if (sel && sel.kind === 'wall' && !geometryOff() && !S.sh3d) { const w = wallById(S, sel.id); if (w) { ([[w.x1, w.y1, 1], [w.x2, w.y2, 2]] as const).forEach(([x, y, end]) => { const b = ball3(T3.gHandles, V3(x, 0.03, y), 0.09 * hsz, hm, { kind: 'handle', h: 'wallEnd', id: w.id, end }); b.renderOrder = 10; }); } }
  overlay3D();
}
function addBadge3(id: string, m: CheckMark, pos: THREE.Vector3): void {
  const el = document.createElement('div'); el.className = 'lbl badge ' + m; el.dataset.badge = id; el.textContent = MARK_SIGN[m]; $('labels').appendChild(el);
  T3.labels.push({ el, pos, badge: true });
}
function addLabel3(text: string, pos: THREE.Vector3, isSel: boolean, cls?: string): void {
  const el = document.createElement('div'); el.className = 'lbl' + (isSel ? ' sel' : '') + (cls ? ' ' + cls : ''); el.textContent = text; $('labels').appendChild(el);
  T3.labels.push({ el, pos });
}
function updateLabels3(): void {
  const r = T3.el.getBoundingClientRect(); const cam = T3.camera; const v = new THREE.Vector3();
  const occRay = T3.occ || (T3.occ = new THREE.Raycaster()); const wallMeshes = T3.gWalls.children.filter((o) => (o as THREE.Mesh).isMesh);
  const dist = cam.position.distanceTo(T3.controls.target);
  for (const l of T3.labels) {
    if ((!app.showLabels && !l.badge) || !shows3()) { l.el.style.display = 'none'; continue; }
    v.copy(l.pos).project(cam);
    const dl = cam.position.distanceTo(l.pos); const far = dl > Math.max(14, dist * 1.6);
    if (v.z > 1 || v.z < -1 || far) { l.el.style.display = 'none'; continue; }
    if (!app.xray) {
      occRay.set(cam.position, l.pos.clone().sub(cam.position).normalize()); occRay.far = dl - 0.03;
      if (occRay.intersectObjects(wallMeshes, false).length) { l.el.style.display = 'none'; continue; }
    }
    l.el.style.display = ''; l.el.style.transform = `translate(${((v.x + 1) / 2 * r.width).toFixed(1)}px,${((1 - v.y) / 2 * r.height).toFixed(1)}px) translate(-50%,-150%)`;
  }
  const tip = $('tip3');
  if (T3.tip && shows3()) {
    v.copy(T3.tip.pos).project(cam);
    if (v.z < 1) { tip.hidden = false; tip.textContent = T3.tip.text; tip.style.transform = `translate(${((v.x + 1) / 2 * r.width).toFixed(1)}px,${((1 - v.y) / 2 * r.height).toFixed(1)}px) translate(14px,-130%)`; } else tip.hidden = true;
  } else tip.hidden = true;
}
// transient overlay: drafts, hover marker, ceiling grid
let hover3: { snap: Snap | null } | null = null;
/** Where the pointer last was over the drawing with the tool „Кабел“, as a point of a Трасе: kept when it leaves for „Към Разгъвката“. */
let under3: CablePoint | null = null;
/** The point of a Кабел under the pointer in 3D, for the sheet beside it; null when there is none. */
export const cableSnap3 = (): Snap | null => (hover3?.snap?.kind ? hover3.snap : null);
export function clearHover3(): void { hover3 = null; under3 = null; }
/** The point of a Трасе under the pointer with the tool „Кабел“ (on a wall or the ceiling), or null. */
export const pointUnder3 = (): CablePoint | null => under3;
export function overlay3D(): void {
  if (!T3.ok) return; readColors();
  const S = app.S, draft = app.draft;
  const g = T3.gOver; g.children.slice().forEach((o) => { g.remove(o); if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); });
  if (T3.ceilGrid) { T3.ceilGrid.visible = (['cable', 'light', 'box', 'beam', 'ceiling'].includes(app.tool) || (app.tool === 'outlet' && app.outletPlace === 'ceiling')); T3.ceilGrid.position.y = ceilH(S); }
  T3.gBelts.visible = beltsShown();
  T3.gZones.visible = app.showBathZones;
  T3.tip = null;
  const acc = mat3('accT', () => new THREE.MeshLambertMaterial({ color: C.acc, transparent: true, opacity: 0.45, depthWrite: false }));
  const mk = mat3('mk', () => new THREE.MeshBasicMaterial({ color: C.acc, depthTest: false }));
  // the point of a Кабел under the pointer in the sheet beside 3D shows here too
  const snap = hover3?.snap ?? (splitOn() && app.hover?.snap?.kind ? app.hover.snap : null);
  if (draft && draft.type === 'wall') {
    const pts = draft.pts.slice(); if (snap) pts.push(snap as { x: number; y: number });
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!; const L = Math.hypot(b.x - a.x, b.y - a.y); if (L < 0.01) continue;
      const geo = new THREE.BoxGeometry(L + WALL_T, ceilH(S), WALL_T); const m = new THREE.Mesh(geo, acc); m.userData.own = true; m.position.set((a.x + b.x) / 2, ceilH(S) / 2, (a.y + b.y) / 2); m.rotation.y = -Math.atan2(b.y - a.y, b.x - a.x); g.add(m);
    }
    draft.pts.forEach((p) => { const b = ball3(g, V3(p.x, 0.02, p.y), 0.06, mk); b.renderOrder = 11; });
    if (snap && draft.pts.length) { const a = draft.pts[draft.pts.length - 1]!; T3.tip = { pos: V3(snap.x!, 0.05, snap.y!), text: fmt(Math.hypot(snap.x! - a.x, snap.y! - a.y)) + ' м' + (snap.label ? ' · ' + snap.label : '') }; }
  }
  if (draft && draft.type === 'beam' && snap?.pos3) {
    const a = draft.pts[0]!, b = snap.pos3, L = Math.hypot(b.x - a.x, b.z - a.y);
    if (L > 0.01) { const m = new THREE.Mesh(T3.G.box, acc); m.scale.set(L, 0.35, 0.25); m.position.set((a.x + b.x) / 2, ceilH(S) - 0.175, (a.y + b.z) / 2); m.rotation.y = -Math.atan2(b.z - a.y, b.x - a.x); g.add(m); }
    const p = ball3(g, V3(a.x, ceilH(S) - 0.02, a.y), 0.05, mk); p.renderOrder = 11;
  }
  if (draft && draft.type === 'ceiling') {
    // the corners of an Окачен таван being drawn, on the slab
    const H = ceilH(S), pts = draft.pts.map((p) => V3(p.x, H - 0.02, p.y)); if (snap?.pos3) pts.push(snap.pos3);
    for (let i = 1; i < pts.length; i++) seg3(g, pts[i - 1]!, pts[i]!, 0.015, mk);
    pts.forEach((p) => { const b = ball3(g, p, 0.05, mk); b.renderOrder = 11; });
  }
  if (draft && draft.type === 'strip') {
    // a ЛЕД лента being drawn in the sheet beside 3D, under its ceiling
    const pts = draft.pts.map((p) => V3(p.x, ceilingHeightAt(S, p.x, p.y) - 0.02, p.y));
    for (let i = 1; i < pts.length; i++) seg3(g, pts[i - 1]!, pts[i]!, 0.015, mk);
    pts.forEach((p) => { const b = ball3(g, p, 0.05, mk); b.renderOrder = 11; });
  }
  if (draft && (draft.type === 'lining' || draft.type === 'zone')) {
    const a = draft.pts[0]!, w = 'wallId' in a ? wallById(S, a.wallId) : undefined;
    const at = w && 't' in a ? wallPt(w, a.t) : 'x' in a ? { x: a.x, y: a.y } : null;
    const z = 'z' in a ? a.z : 'on' in a && a.on === 'floor' ? 0.02 : 'on' in a && a.on === 'ceiling' ? ceilH(S) - 0.02 : ceilH(S) / 2;
    if (at) { const b = ball3(g, V3(at.x, z, at.y), 0.05, mk); b.renderOrder = 11; }
  }
  if (draft && draft.type === 'cable') {
    const pts = draft.pts.slice(); if (snap && snap.kind) pts.push(cleanPt(snap));
    const ct = cableType(app.cableType);
    const colour = sectionColour(ct.section);
    const m = mat3('draftCab' + colour, () => new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85 }));
    const P = path3(pts, draft.segs); for (let i = 1; i < P.length; i++) seg3(g, P[i - 1]!, P[i]!, 0.014, m); P.forEach((p) => ball3(g, p, 0.02, m));
  }
  if (snap) {
    let pos: THREE.Vector3 | null = null;
    if (snap.kind) pos = pt3(cleanPt(snap));
    else if (snap.pos3) pos = snap.pos3;
    else if (snap.x != null) pos = V3(snap.x, 0.02, snap.y!);
    if (pos) { const b = ball3(g, pos, 0.035, mk); b.renderOrder = 12; if (!T3.tip && snap.label) T3.tip = { pos, text: snap.label }; }
  }
  dirty3 = true;
}

// raycasting helpers
function cast3(e: { clientX: number; clientY: number }): void { const r = T3.el.getBoundingClientRect(); T3.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); T3.ray.setFromCamera(T3.ndc, T3.camera); }
function hits3(groups: THREE.Object3D[]) { return T3.ray.intersectObjects(groups, true).filter((h) => h.object.userData && h.object.userData.kind); }
function planeHit(y: number): THREE.Vector3 | null { const v = new THREE.Vector3(); const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y); return T3.ray.ray.intersectPlane(pl, v) ? v : null; }
function floorPt() { const v = planeHit(0); return v ? { x: v.x, y: v.z } : null; }
function ceilPt() { const v = planeHit(ceilH(app.S)); return v ? { x: v.x, y: v.z, dist: v.distanceTo(T3.ray.ray.origin) } : null; }
/** The point under the pointer on the ceiling a device is on: an Окачен таван or the slab, or its own height `z`. */
function deviceCeilPt(z: number | null = null) { const { origin, direction } = T3.ray.ray; return ceilingOnRay(app.S, fromV3(origin), fromV3(direction), z); }
function wallInfo(h: THREE.Intersection) {
  const S = app.S; const w = wallById(S, h.object.userData.id); if (!w) return null; const pr = projWall(w, h.point.x, h.point.z);
  const raw = sideRaw(w, h.point.x, h.point.z); const th = w.th || WALL_T;
  const side = Math.abs(raw) > th * 0.3 ? (raw < 0 ? -1 : 1) : sideOf(w, T3.camera.position.x, T3.camera.position.z);
  return { wall: w, t: pr.t, side, x: pr.x, y: pr.y, hz: clamp(h.point.y, 0, ceilH(S)) };
}
function firstWallHit() { const h = hits3([T3.gWalls])[0]; return h ? wallInfo(h) : null; }
function snapPlace3(kind: Device['type']) {
  const S = app.S; const wantWall = placesOnWall(kind);
  if (wantWall) {
    const wi = firstWallHit(); if (!wi) return { ok: false as const, label: 'Посочете лицето на стена' };
    const z = app.fixDevH ? placeZ(kind) : clamp(Math.round(wi.hz / ZSTEP) * ZSTEP, 0, ceilH(S));
    const o = wallOff(wi.wall, wi.t, wi.side, 0.02);
    return { ok: true as const, wallId: wi.wall.id, t: wi.t, side: wi.side, x: wi.x, y: wi.y, z, label: 'стена ' + wi.wall.name + ' · h ' + cm(z) + ' см', pos3: V3(o.x, z, o.y) };
  }
  const c = deviceCeilPt(); if (!c) return { ok: false as const, label: 'Посочете тавана' };
  const x = snapGrid(c.x), y = snapGrid(c.y);
  return { ok: true as const, wallId: null, x, y, z: null, label: 'таван', pos3: V3(x, ceilingHeightAt(S, x, y) - 0.02, y) };
}
/**
 * The next point of a Cable under the pointer in 3D: a device, a point on the wall at the pointer's
 * height pulled onto its belts (§9 t. 3), or by the level a point on the ceiling or in the floor.
 */
function snapCable3(): Snap | null {
  const S = app.S;
  const dh = hits3([T3.gDev])[0];
  if (dh) { const d = devById(S, dh.object.userData.id); if (d) return { kind: 'device', deviceId: d.id, label: TYPES[d.type].label + ' ' + d.name }; }
  // a point on an Отвор goes into it (§9 т. 5)
  const hh = hits3([T3.gStruct])[0], hole = hh?.object.userData.kind === 'hole' ? S.holes.find((o) => o.id === hh.object.userData.id) : undefined;
  if (hole) return holeSnap(hole);
  const wi = firstWallHit(), tol = zone().snap / dist3PxScale();
  if (wi) {
    const raw = snapOn() ? snapZ(wi.hz) : Math.round(wi.hz * 100) / 100;
    // the belts pull from the pointer's own height; the 5 cm step is for the rest
    const b = beltPoint(wi.wall, wi.t, wi.hz, tol);
    let t = b.t, z = b.z !== wi.hz ? b.z : raw;
    const lp = lastDraftPt();
    if (snapOn() && app.ortho && lp) { // keep runs on the same wall horizontal or vertical
      const lw = lp.kind === 'wall' ? lp.wallId : (lp.kind === 'device' ? (devById(S, lp.deviceId) || { wallId: null }).wallId : null);
      if (lw === wi.wall.id) {
        const q = ptPos(S, lp); const lt = projWall(wi.wall, q.x, q.y).t; const L = wallLen(wi.wall);
        if (Math.abs(t - lt) * L < Math.abs(z - q.z)) t = lt; else z = q.z;
      }
    }
    return { kind: 'wall', wallId: wi.wall.id, t, z, side: wi.side, label: wallPtLabel(S, wi.wall, z) + (b.label ? ' · ' + b.label : '') };
  }
  if (levelSurface(S, app.cableLevel, lastDraftZ()) === 'floor') {
    const f = floorPt(); if (!f) return null;
    const q = floorPoint(f.x, f.y, tol); return { kind: 'floor', x: q.x, y: q.y, label: q.label };
  }
  const c = ceilPt(); if (!c) return null;
  // the edge of the ceiling and the wall
  const nw = snapOn() ? nearestWall(S, c.x, c.y, 0.15) : null;
  if (nw) return { kind: 'wall', wallId: nw.wall.id, t: nw.t, z: ceilH(S), side: sideOf(nw.wall, c.x, c.y), label: wallPtLabel(S, nw.wall, ceilH(S)) };
  const q = ceilingPoint(c.x, c.y); return { kind: 'ceiling', x: q.x, y: q.y, label: 'таван' };
}
/** What a tool of the Конструкция does under the pointer in 3D (§8 т. 3), with where and what it says. */
type Struct3 =
  | { kind: 'beamPt'; x: number; y: number; label: string }
  | { kind: 'column'; x: number; y: number; a: number; label: string }
  | { kind: 'hole'; host: 'beam' | 'column' | 'wall'; hostId: string; x: number; y: number; z: number; label: string }
  | { kind: 'material'; wallId: string; x: number; y: number; z: number; label: string }
  | { kind: 'none'; label: string };
/** What „Окачен таван“, „Обшивка“ or „Забранена зона“ does under the pointer in 3D (§8 т. 3). */
type Cav3 =
  | { kind: 'ceilingPt'; x: number; y: number; close?: boolean; label: string }
  | { kind: 'ceilingRoom'; roomId: string; x: number; y: number; label: string }
  | { kind: 'liningPt'; at: LiningAt; x: number; y: number; z: number; label: string }
  | { kind: 'zonePt'; at: ZoneAt; x: number; y: number; z: number; label: string }
  | { kind: 'none'; label: string };
function cav3(): Cav3 {
  const S = app.S, tool = app.tool, H = ceilH(S), d = app.draft;
  if (tool === 'ceiling') {
    if (app.ceilingWhole) { const f = floorPt(), r = f && roomAt(S, f.x, f.y); return r ? { kind: 'ceilingRoom', roomId: r.id, x: f.x, y: f.y, label: 'Окачен таван в цялата Стая ' + roomName(S, r) } : { kind: 'none', label: 'Посочете пода на Стая' }; }
    const c = ceilPt(); if (!c) return { kind: 'none', label: 'Посочете тавана' };
    const first = d?.type === 'ceiling' && d.pts.length > 2 ? d.pts[0]! : null;
    if (first && Math.hypot(first.x - c.x, first.y - c.y) <= zone().snap / dist3PxScale()) return { kind: 'ceilingPt', x: first.x, y: first.y, close: true, label: 'затваря тавана' };
    const p = snapOn() ? { x: snapGrid(c.x), y: snapGrid(c.y) } : { x: Math.round(c.x * 100) / 100, y: Math.round(c.y * 100) / 100 };
    return { kind: 'ceilingPt', ...p, label: d?.type === 'ceiling' ? 'следващ ъгъл' : 'първи ъгъл на Окачения таван' };
  }
  const wi = firstWallHit();
  if (tool === 'lining') {
    if (!wi) return { kind: 'none', label: 'Посочете стена' };
    const first = d?.type === 'lining' ? d.pts[0] : undefined, L = wallLen(wi.wall) || 1, t = snapOn() ? clamp(snapGrid(wi.t * L) / L, 0, 1) : wi.t, p = wallPt(wi.wall, t);
    return { kind: 'liningPt', at: { wallId: wi.wall.id, t, side: first?.side ?? (wi.side < 0 ? -1 : 1) }, x: p.x, y: p.y, z: wi.hz, label: (first ? 'край на Обшивката' : 'начало на Обшивка') + ' по стена ' + wi.wall.name };
  }
  // „Забранена зона“: on the wall under the pointer, else on the floor or the ceiling by the level
  if (wi) {
    const L = wallLen(wi.wall) || 1, t = snapOn() ? clamp(snapGrid(wi.t * L) / L, 0, 1) : wi.t, z = snapOn() ? snapZ(wi.hz) : Math.round(wi.hz * 100) / 100, p = wallPt(wi.wall, t);
    return { kind: 'zonePt', at: { on: 'wall', wallId: wi.wall.id, side: wi.side < 0 ? -1 : 1, t, z }, x: p.x, y: p.y, z, label: 'Забранена зона по стена ' + wi.wall.name };
  }
  const on = app.zoneOn, v = on === 'floor' ? floorPt() : ceilPt(); if (!v) return { kind: 'none', label: 'Посочете стена, пода или тавана' };
  const x = snapOn() ? snapGrid(v.x) : v.x, y = snapOn() ? snapGrid(v.y) : v.y;
  return { kind: 'zonePt', at: { on, x, y }, x, y, z: on === 'floor' ? 0.02 : H - 0.02, label: 'Забранена зона ' + (on === 'floor' ? 'на пода' : 'на тавана') };
}
function struct3(): Struct3 {
  const S = app.S, tool = app.tool;
  if (tool === 'beam') {
    const c = ceilPt(); if (!c) return { kind: 'none', label: 'Посочете тавана' };
    const d = app.draft, p = d?.type === 'beam' ? beamEnd(S, d.pts[0]!, c.x, c.y, snapOn()) : snapOn() ? { x: snapGrid(c.x), y: snapGrid(c.y) } : c;
    return { kind: 'beamPt', x: p.x, y: p.y, label: d?.type === 'beam' ? 'край на Гредата · ' + fmt(Math.hypot(p.x - d.pts[0]!.x, p.y - d.pts[0]!.y)) + ' м' : 'начало на Греда' };
  }
  if (tool === 'column') { const f = floorPt(); if (!f) return { kind: 'none', label: 'Посочете пода' }; const p = columnPlace(S, f.x, f.y, zone().snap / dist3PxScale()); return { kind: 'column', ...p, label: 'Колона' }; }
  const h = hits3([T3.gStruct, T3.gWalls])[0];
  if (tool === 'material') {
    const wi = h?.object.userData.kind === 'wall' ? wallInfo(h) : null;
    return wi ? { kind: 'material', wallId: wi.wall.id, x: wi.x, y: wi.y, z: wi.hz, label: 'стена ' + wi.wall.name } : { kind: 'none', label: 'Посочете стена' };
  }
  const u = h?.object.userData;
  if (u && (u.kind === 'beam' || u.kind === 'column')) return { kind: 'hole', host: u.kind, hostId: u.id, x: h!.point.x, y: h!.point.z, z: h!.point.y, label: 'Отвор в ' + (u.kind === 'beam' ? 'Греда' : 'Колона') };
  const wi = u?.kind === 'wall' ? wallInfo(h!) : null;
  if (wi && wi.wall.material === 'concrete') return { kind: 'hole', host: 'wall', hostId: wi.wall.id, x: wi.x, y: wi.y, z: snapZ(wi.hz), label: 'Отвор в стена ' + wi.wall.name };
  return { kind: 'none', label: 'Посочете Греда, Колона или стоманобетонна стена' };
}
function computeSnap3(): Snap | null {
  const tool = app.tool;
  if (tool === 'ceiling' || tool === 'lining' || tool === 'zone') {
    const s = cav3(), H = ceilH(app.S);
    if (s.kind === 'none') return { label: s.label };
    const z = s.kind === 'ceilingPt' ? H - 0.02 : s.kind === 'ceilingRoom' ? 0.02 : s.z;
    return { pos3: V3(s.x, z, s.y), label: s.label };
  }
  if (tool === 'beam' || tool === 'column' || tool === 'hole' || tool === 'material') {
    const s = struct3(), S = app.S;
    if (s.kind === 'none') return { label: s.label };
    const z = s.kind === 'beamPt' ? ceilH(S) - 0.02 : s.kind === 'column' ? 0.02 : s.z;
    return { pos3: V3(s.x, z, s.y), label: s.label };
  }
  if (tool === 'wall') { const f = floorPt(); return f ? snapWallPoint3(f.x, f.y) : null; }
  if (tool === 'cable') return snapCable3();
  if (drawsStrip()) return { label: STRIP_IN_PLAN };
  if (isDeviceTool(tool)) { const s = snapPlace3(tool); return s.ok ? { pos3: s.pos3, label: s.label } : { label: s.label }; }
  return null;
}
function snapWallPoint3(x: number, y: number): Snap { const keep = app.view.s; app.view.s = Math.max(30, dist3PxScale()); const p = snapWallPoint(x, y); app.view.s = keep; return p; }
function dist3PxScale(): number { const d = T3.camera.position.distanceTo(T3.controls.target); return clamp(900 / d, 20, 300); }
function pickHit3() { // small devices win over the cables that run into them
  // in „Конструкция“ the installation is not picked (§8 т. 2)
  const groups = selectableIn(app.mode, 'device') ? [T3.gDev, T3.gCab, T3.gStruct, T3.gWalls] : [T3.gStruct, T3.gWalls];
  // the see-through Окачени тавани, Обшивки and Забранени зони only where nothing else is hit
  const all = hits3(groups); if (!all.length) return hits3([T3.gCav])[0] ?? null;
  const dh = all.find((h) => h.object.userData.kind === 'device');
  if (dh && !all.some((h) => h.object.userData.kind === 'wall' && h.distance < dh.distance - 0.05)) return dh;
  return all[0]!;
}
function pick3() {
  const h = pickHit3(); if (!h) return null;
  const u = h.object.userData; return { kind: u.kind, id: u.id };
}
function pickDrag3(): Drag | null {
  const S = app.S, sel = app.sel;
  const hh = T3.ray.intersectObjects(T3.gHandles.children, false)[0];
  if (hh) { const u = hh.object.userData; return u.h === 'cablePt' ? { kind: 'cablePt', id: u.id, idx: u.idx } : { kind: 'wallEnd', id: u.id, end: u.end }; }
  if (!sel) return null;
  const h = pickHit3(); if (!h) return null; const u = h.object.userData;
  // a ЛЕД лента is drawn and moved in the Plan
  if (sel.kind === 'device' && u.kind === 'device' && u.id === sel.id) { const d = devById(S, u.id); if (d && isStrip(d)) return null; }
  if (sel.kind === 'device' && u.kind === 'device' && u.id === sel.id) return { kind: 'device', id: u.id };
  if (sel.kind === 'wall' && u.kind === 'wall' && u.id === sel.id && !S.sh3d) { const w = wallById(S, u.id); const f = floorPt(); if (w && f) return { kind: 'wallMove', id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2, start: f }; }
  return null;
}
function applyDrag3(d: Drag, keep: boolean): void {
  const S = app.S;
  if (d.kind === 'wallEnd' || d.kind === 'wallMove') { const f = floorPt(); if (f) dragWall(d, f.x, f.y, d.kind === 'wallMove' ? d.start : undefined); return; }
  if (d.kind === 'device') {
    const dev = devById(S, d.id); if (!dev) return;
    if (dev.wallId || TYPES[dev.type].place === 'wall') { const wi = firstWallHit(); if (!wi) return; dragDevice(d, keep, () => moveDevice(S, dev, { wallId: wi.wall.id, t: wi.t, side: wi.side, z: app.fixDevH ? dev.z : clamp(Math.round(wi.hz / ZSTEP) * ZSTEP, 0, ceilH(S)) })); }
    else { const c = deviceCeilPt(dev.z); if (c) dragDevice(d, keep, () => moveDevice(S, dev, { wallId: null, x: snapGrid(c.x), y: snapGrid(c.y), z: dev.z })); }
    return;
  }
  if (d.kind === 'cablePt') {
    const c = cableById(S, d.id); if (!c) return; const p = c.points[d.idx]; if (!p || p.kind === 'device') return;
    // a dragged point snaps as a drawn one does (§9 т. 3)
    const tol = zone().snap / dist3PxScale();
    if (p.kind === 'wall') {
      const wi = firstWallHit(); if (!wi) return;
      const ceil = isCeil(S, p.z), b = beltPoint(wi.wall, wi.t, ceil ? p.z : wi.hz, tol, ceil);
      p.wallId = wi.wall.id; p.t = b.t; p.side = wi.side;
      if (!ceil) p.z = b.z !== wi.hz ? b.z : snapOn() ? clamp(Math.round(wi.hz / ZSTEP) * ZSTEP, 0, ceilH(S)) : Math.round(wi.hz * 100) / 100;
    } else if (p.kind === 'floor') { const f = floorPt(); if (f) { const q = floorPoint(f.x, f.y, tol); p.x = q.x; p.y = q.y; } }
    else if (p.kind === 'ceiling') { const cp = ceilPt(); if (cp) { p.x = snapGrid(cp.x); p.y = snapGrid(cp.y); } }
  }
}
function tap3(): void {
  const tool = app.tool;
  if (tool === 'select') { app.sel = pick3(); commit(); if (app.sel && app.pointer === 'touch' && window.innerWidth <= 860) toast('Влачете маркирания елемент, за да го местите'); return; }
  if (tool === 'wall') { const f = floorPt(); if (f) wallTap(snapWallPoint3(f.x, f.y)); return; }
  if (tool === 'ceiling' || tool === 'lining' || tool === 'zone') {
    const s = cav3();
    if (s.kind === 'none') toast(s.label);
    else if (s.kind === 'ceilingPt') ceilingTap(s);
    else if (s.kind === 'ceilingRoom') { const r = app.S.layout.rooms.find((o) => o.id === s.roomId); if (r) addRoomCeiling(r); }
    else if (s.kind === 'liningPt') liningTap(s.at);
    else zoneTap(s.at);
    return;
  }
  if (tool === 'beam' || tool === 'column' || tool === 'hole' || tool === 'material') {
    const s = struct3();
    if (s.kind === 'none') toast(s.label);
    else if (s.kind === 'beamPt') beamTap(s);
    else if (s.kind === 'column') addColumn(s);
    else if (s.kind === 'hole') addHole({ host: s.host, hostId: s.hostId }, s.x, s.y, s.z);
    else { const w = wallById(app.S, s.wallId); if (w) setMaterial(w, app.material); }
    return;
  }
  if (drawsStrip()) { toast(STRIP_IN_PLAN); return; }
  if (isDeviceTool(tool)) { const s = snapPlace3(tool); if (!s.ok) { toast(s.label); return; } addDevice(tool, s); return; }
  if (tool === 'cable') { const s = snapCable3(); if (s) cableTap(s); else toast('Посочете стена, таван или елемент'); }
}
/** Every object under the pointer, the one a click selects first: what „Кое?“ offers (§16 т. 3). */
function pickAll3(): Selection[] {
  const first = pickHit3(); if (!first) return [];
  const groups = selectableIn(app.mode, 'device') ? [T3.gDev, T3.gCab, T3.gStruct, T3.gWalls] : [T3.gStruct, T3.gWalls];
  const out: Selection[] = [];
  // the see-through Окачени тавани, Обшивки and Забранени зони come last
  for (const h of [first, ...hits3(groups), ...hits3([T3.gCav])]) { const u = h.object.userData; if (!out.some((s) => s.kind === u.kind && s.id === u.id)) out.push({ kind: u.kind, id: u.id }); }
  return out;
}
/** „Кое?“ for the objects under the client point (cx, cy), when there are several; nothing is selected until one is picked. */
function offer3(cx: number, cy: number, current = 0, list = (cast3({ clientX: cx, clientY: cy }), pickAll3())): void {
  // in 3D nothing is under everything: the floor is not picked
  offerWhich(app.S, list, () => false, current, cx, cy, (sel) => { taps3.clear(); app.sel = sel; commit(); });
}
/** the taps of a finger: a second tap at the same place, and the preview of a point (client px) */
const taps3 = new FingerTaps<{ clientX: number; clientY: number }>();
/** Drops a finger's preview and „Кое?“ as it was: the tool, the view or the draft changed. */
export function clearPreview3(): void { if (taps3.previewing) hover3 = null; taps3.clear(); }

/** A finger tapped at the client point (cx, cy): it selects, or shows and then puts a point. In 3D a double tap does nothing more. */
function fingerTap3(cx: number, cy: number): void {
  const at = { clientX: cx, clientY: cy };
  const t = taps3.tap({ x: cx, y: cy, t: performance.now() }, { tool: app.tool, role: 'tool', here: at, list: () => (cast3(at), pickAll3()) });
  if (t.do === 'select') { app.sel = t.sel; commit(); offer3(cx, cy, t.i, t.list); }
  else if (t.do === 'confirm') { cast3(t.at); tap3(); hover3 = null; renderPointer('3d'); }
  else if (t.do === 'preview') { cast3(t.at); hover3 = { snap: computeSnap3() }; renderPointer('3d'); }
}

/** Where the camera is, to put it back when the system takes a press away (§16 т. 2). */
type Cam3 = { pos: THREE.Vector3; target: THREE.Vector3 };
const camNow = (): Cam3 => ({ pos: T3.camera.position.clone(), target: T3.controls.target.clone() });
function camBack(c: Cam3): void { T3.camera.position.copy(c.pos); T3.controls.target.copy(c.target); T3.controls.update(); dirty3 = true; }

function bindPointer3(el: HTMLCanvasElement): void {
  let p3: { id: number; track: PressTrack; x: number; y: number; t: number; drag: Drag | null; mark: HistoryMark | null; cam: Cam3; long: ReturnType<typeof setTimeout> | undefined } | null = null;
  const down = new Set<number>();
  /** the presses left out (the palm in Režим писалка), and the fingers that only turn the view, with the camera before them */
  const ignored = new Set<number>(), viewOnly = new Set<number>();
  let viewCam: Cam3 | null = null;
  /** a right click of the mouse: „Кое?“ when it does not move */
  let right: { x: number; y: number } | null = null;
  // OrbitControls takes a finger from the touch events: the palm and the pen (which it takes as a mouse) do not reach it
  const blockTouch = (e: TouchEvent) => {
    const pen = [...e.touches].some((t) => (t as Touch & { touchType?: string }).touchType === 'stylus');
    if (pen || ignored.size) e.stopImmediatePropagation();
  };
  el.addEventListener('touchstart', blockTouch); el.addEventListener('touchmove', blockTouch);
  el.addEventListener('pointerdown', (e) => {
    const kind = pointerKind(e.pointerType), r = role(e);
    // our handlers run before OrbitControls': the palm does not reach it
    if (r === 'ignore') { ignored.add(e.pointerId); e.stopImmediatePropagation(); return; }
    if (viewOnly.size && yieldsToPen('view', kind, penMode())) {
      // a palm that came down before the pen was near: the camera it turned goes back, and it is left out from now on
      if (viewCam) camBack(viewCam);
      for (const id of viewOnly) { ignored.add(id); down.delete(id); }
      viewOnly.clear(); viewCam = null;
    }
    down.add(e.pointerId);
    if (r === 'view') { if (!viewOnly.size) viewCam = camNow(); viewOnly.add(e.pointerId); return; }
    if (down.size - viewOnly.size > 1) { if (p3?.mark) commit(); if (p3) clearTimeout(p3.long); p3 = null; T3.controls.enabled = true; return; }
    if (kind === 'mouse' && e.button === 2) { right = { x: e.clientX, y: e.clientY }; p3 = null; return; }
    if (kind === 'mouse' && e.button !== 0) { p3 = null; return; }
    cast3(e);
    // a finger only turns the view (§16 т. 4); an Изтрит Проект is only read: a drag over it turns the camera, not the element
    const drag = (pressMode(kind, { role: r, tool: app.tool, button: e.button, space: app.spaceDown }) === 'tool' && app.tool === 'select' && !app.readOnly && !geometryOff()) ? pickDrag3() : null;
    const p = p3 = { id: e.pointerId, track: new PressTrack(kind), x: e.clientX, y: e.clientY, t: performance.now(), drag, mark: null as HistoryMark | null, cam: camNow(), long: undefined as ReturnType<typeof setTimeout> | undefined };
    if (drag) { T3.controls.enabled = false; try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } }
    // „Кое?“ with a long press of a mouse or a pen; the press still drags after it
    if (app.tool === 'select' && kind !== 'touch') p.long = setTimeout(() => { if (p3 === p && app.tool === 'select' && app.viewMode === '3d' && p.track.longPress()) offer3(p.x, p.y); }, LONG_PRESS_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (ignored.has(e.pointerId)) return;
    if (right && Math.hypot(e.clientX - right.x, e.clientY - right.y) > ZONES.mouse.move) right = null;
    if (p3 && p3.id === e.pointerId) {
      if (p3.track.move(e.clientX - p3.x, e.clientY - p3.y)) { clearTimeout(p3.long); closeWhich(); }
      if (p3.drag && p3.track.hasMoved) { cast3(e); p3.mark ??= pushHistoryMark(); applyDrag3(p3.drag, keepsCables(e)); rebuild(); }
      return;
    }
    if (e.pointerType === 'touch') return;
    cast3(e); const f = floorPt(); if (f) $('coords').textContent = `x ${fmt(f.x)}  y ${fmt(f.y)} м`;
    hover3 = { snap: computeSnap3() }; renderPointer('3d');
    if (app.tool === 'cable') under3 = hover3.snap?.kind ? cleanPt(hover3.snap) : null;
    let over = false; if (app.tool === 'select') { over = !!(badgeAt($('labels'), e.clientX, e.clientY, pointerKind(e.pointerType)) || T3.ray.intersectObjects(T3.gHandles.children, false)[0] || pickHit3()); }
    el.style.cursor = app.tool === 'pan' ? 'grab' : app.tool === 'select' ? (over ? 'pointer' : 'default') : 'crosshair';
  });
  const up = (e: PointerEvent) => {
    if (ignored.delete(e.pointerId)) return;
    const cancel = e.type === 'pointercancel';
    down.delete(e.pointerId);
    if (viewOnly.delete(e.pointerId)) {
      // a finger that only turned the view: a cancel puts the camera back (§16 т. 2)
      if (cancel && viewCam) camBack(viewCam);
      if (!viewOnly.size) viewCam = null;
      return;
    }
    if (cancel && e.pointerType === 'mouse') right = null;
    if (right && e.pointerType === 'mouse' && e.button === 2) { const r = right; right = null; if (!cancel && app.tool === 'select') offer3(r.x, r.y); return; }
    if (!p3 || p3.id !== e.pointerId) return;
    const p = p3; p3 = null; T3.controls.enabled = true; clearTimeout(p.long);
    // a press the system took away (§16 т. 2): what it dragged and where it turned the camera go back
    if (cancel) { if (p.mark) revertChange(p.mark); camBack(p.cam); return; }
    const how = p.track.release();
    if (how === 'moved') { if (p.mark) commit(); return; }
    if (how === 'offered' || performance.now() - p.t >= 800) return;
    // the badge of a Проверка is over the drawing: a tap on it shows its rows, not what is under it
    const badge = app.tool === 'select' ? badgeAt($('labels'), p.x, p.y, p.track.kind) : null;
    if (badge) { closeWhich(); taps3.clear(); showObjectChecks(badge); return; }
    if (p.track.kind === 'touch') { fingerTap3(e.clientX, e.clientY); return; }
    closeWhich(); cast3(e); tap3();
  };
  onKeepKey((keep) => { if (p3?.drag && p3.mark) { applyDrag3(p3.drag, keep); rebuild(); } });
  window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  el.addEventListener('pointerleave', () => { if (!p3 && !taps3.previewing) { hover3 = null; renderPointer('3d'); } });
}
export function fit3D(top: boolean): void {
  if (!T3.ok) return; resize3D(); const S = app.S; const b = bounds(S); const cx = (b.minx + b.maxx) / 2, cy = (b.miny + b.maxy) / 2; const size = Math.max(3, b.maxx - b.minx, b.maxy - b.miny);
  const c = T3.controls, cam = T3.camera; c.target.set(cx, top ? 0 : 0.6, cy);
  const fov = cam.fov * Math.PI / 180; const dist = (size * 0.66) / Math.tan(fov / 2) / Math.min(1, cam.aspect) + 1.5;
  if (top) cam.position.set(cx, dist * 0.8 + ceilH(S), cy + 0.001);
  else { const s = new THREE.Spherical(dist * 1.02, 0.72, 0.5); const off = new THREE.Vector3().setFromSpherical(s); cam.position.copy(c.target).add(off); }
  cam.lookAt(c.target); c.update(); dirty3 = true;
}
/** Turns the camera to look at (x, y) on the plan at height z, from where it looks now. */
export function focus3(x: number, y: number, z: number): void {
  if (!T3.ok) return; const c = T3.controls, cam = T3.camera;
  const off = cam.position.clone().sub(c.target); c.target.set(x, z, y); cam.position.copy(c.target).add(off); c.update(); dirty3 = true;
}
export function orbit3(dAz: number, dPol: number): void { const c = T3.controls, cam = T3.camera; const off = cam.position.clone().sub(c.target); const s = new THREE.Spherical().setFromVector3(off); s.theta += dAz; s.phi = clamp(s.phi + dPol, 0.02, Math.PI * 0.495); off.setFromSpherical(s); cam.position.copy(c.target).add(off); c.update(); dirty3 = true; }
export function dolly3(f: number): void { const c = T3.controls, cam = T3.camera; const off = cam.position.clone().sub(c.target); const L = clamp(off.length() / f, c.minDistance, c.maxDistance); off.setLength(L); cam.position.copy(c.target).add(off); c.update(); dirty3 = true; }
/** Tool switch: the left mouse button and one finger pan with the „Ръка“ tool, rotate otherwise. */
export function setTool3(pan: boolean): void { if (!T3.ok) return; T3.controls.mouseButtons.LEFT = pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE; T3.controls.touches.ONE = pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE; }
/** PNG snapshot of the 3D view. */
/** Where a point (x, y, z) of the Project is in the window in 3D; null behind the camera. */
export function screen3(x: number, y: number, z: number): { x: number; y: number } | null {
  if (!T3.ok) return null;
  const v = V3(x, z, y).project(T3.camera), r = T3.el.getBoundingClientRect();
  if (v.z > 1) return null;
  return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
}
export function snapshot3(): string { T3.renderer.render(T3.scene, T3.camera); return T3.el.toDataURL('image/png'); }
