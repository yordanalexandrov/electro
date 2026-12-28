// The look from inside: who looks stands in one place and turns the head, with a mouse or a finger.
import { Euler, type PerspectiveCamera } from 'three';

/** How much is seen up and down, degrees; more on an upright screen, which is narrow. */
const FOV = 66, FOV_UPRIGHT = 80;
/** How near it comes at most, by narrowing what is seen. */
const NEAREST = 3;
/** The head goes up and down this far, radians. */
const NOD = 1.3;
/** On coming in it looks this much down, radians: the floor to go on to is in the picture. More at what is near, `UNDER` the eyes, m. */
const DOWN = 0.12, DOWN_NEAR = 0.45, UNDER = 0.7;

export interface Inside {
  /** Looks from the camera to a point `right` of it and `back` from it, or the way it looks now, a little down. */
  enter(to: { right: number; back: number } | null): void;
  leave(): void;
  /** Turns the head to the right and up, radians. */
  turn(right: number, up: number): void;
  /** Comes `f` times nearer. */
  zoom(f: number): void;
  /** The field of view for a picture `aspect` times as wide as it is high. */
  fov(aspect: number): number;
}

export function lookInside(camera: PerspectiveCamera, el: HTMLElement, changed: () => void): Inside {
  let on = false, yaw = 0, pitch = 0, near = 1;
  /** the fingers on the screen, or the mouse, and where each was last */
  const held = new Map<number, { x: number; y: number }>();
  const aim = (): void => { camera.rotation.set(pitch, yaw, 0, 'YXZ'); changed(); };
  const turn = (right: number, up: number): void => { yaw -= right; pitch = Math.max(-NOD, Math.min(NOD, pitch + up)); aim(); };
  const fov = (aspect: number): number => (aspect < 1 ? FOV_UPRIGHT : FOV) / near;
  const zoom = (f: number): void => { near = Math.max(1, Math.min(NEAREST, near * f)); camera.fov = fov(camera.aspect); camera.updateProjectionMatrix(); changed(); };
  const apart = (): number => { const [a, b] = [...held.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };

  el.addEventListener('pointerdown', (e) => {
    if (!on || held.size > 1 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    held.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    const p = held.get(e.pointerId); if (!p) return;
    const was = apart(), dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (was) { zoom(apart() / was); return; }
    // what is in the middle stays under the pointer
    const each = camera.fov * Math.PI / 180 / el.clientHeight;
    turn(-dx * each, dy * each);
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(end, (e) => { held.delete(e.pointerId); });
  el.addEventListener('wheel', (e) => { if (!on) return; e.preventDefault(); zoom(Math.exp(-Math.sign(e.deltaY) * 0.1)); }, { passive: false });

  return {
    turn, zoom, fov,
    enter(to) {
      on = true; near = 1; pitch = -(to ? Math.max(DOWN, Math.min(DOWN_NEAR, Math.atan(UNDER / (Math.hypot(to.right, to.back) || 1)))) : DOWN);
      yaw = to ? Math.atan2(-to.right, -to.back) : new Euler().setFromQuaternion(camera.quaternion, 'YXZ').y; aim();
    },
    leave() { on = false; held.clear(); camera.rotation.order = 'XYZ'; },
  };
}
