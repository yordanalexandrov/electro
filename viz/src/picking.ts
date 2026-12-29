// What is under a point of the canvas: a Клавиш or a лампа to press, a Рамка with a ключ to choose, or the floor to stand on.
import { BoxGeometry, Raycaster, Vector2, Vector3, type Group, type Intersection, type Mesh, type PerspectiveCamera } from 'three';
import type { Aimed } from '@electro/shared/vizPresses.ts';

/** What is drawn and stops the look; a mesh that can be pressed or chosen has its `Aimed` in `userData.aimed`. */
interface Drawn { solids: Group; bulbs: Group; /** not drawn, only pressed */ mouths: Group; floors: Group; ceilings: Group }
/** A long ЛЕД лента is looked for by parts of so many metres: its middle may be out of the picture. */
const PART = 0.25;
export interface Picking {
  aimedAt(clientX: number, clientY: number, grab: number): Aimed | null;
  floorAt(clientX: number, clientY: number, near: number): { x: number; y: number } | null;
}

export function choosing(el: HTMLElement, camera: PerspectiveCamera, { solids, bulbs, mouths, floors, ceilings }: Drawn): Picking {
  const ray = new Raycaster(), spot = new Vector3(), corner = new Vector3();
  /** The first thing a ray from the camera meets through the point (x, y) of the picture, -1..1; the glass and the cords do not stop it. */
  function met(x: number, y: number): Intersection | undefined {
    ray.setFromCamera(new Vector2(x, y), camera);
    return ray.intersectObjects([...solids.children, ...bulbs.children, ...mouths.children, ...floors.children, ...ceilings.children.filter((m) => m.visible)], false)[0];
  }
  /**
   * The Клавиш or the лампа at a point of the page, or the nearest one seen within `grab` px of it: from outside a
   * Клавиш is a few pixels big. The rest of its Рамка is met only right at the point. Null when there is none.
   */
  function aimedAt(clientX: number, clientY: number, grab: number): Aimed | null {
    const r = el.getBoundingClientRect(), px = clientX - r.left, py = clientY - r.top;
    const direct = met((px / r.width) * 2 - 1, 1 - (py / r.height) * 2)?.object.userData.aimed as Aimed | undefined;
    if (direct) return direct;
    const near = [...solids.children, ...bulbs.children, ...mouths.children].filter((m) => m.userData.aimed && !('frame' in m.userData.aimed)).flatMap((m) => {
      const box = (m as Mesh).geometry instanceof BoxGeometry, n = box ? Math.ceil(m.scale.x / PART) : 1;
      return Array.from({ length: n }, (_, i) => ({ m, box, from: i / n - 0.5, to: (i + 1) / n - 0.5 }));
    }).flatMap(({ m, box, from, to }) => {
      const middle = spot.set(box ? (from + to) / 2 : 0, 0, 0).applyMatrix4(m.matrixWorld).project(camera), at = { x: middle.x, y: middle.y };
      if (Math.abs(middle.z) > 1) return [];
      // from the edge of it as it is seen, not from its middle: near by it is bigger than `grab`
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity; // a ball and a disc are of radius 1, a box of side 1
      const k = box ? 0.5 : 1;
      for (const a of box ? [from, to] : [-k, k]) for (const b of [-k, k]) for (const c of [-k, k]) {
        corner.set(a, b, c).applyMatrix4(m.matrixWorld).project(camera);
        // one that goes on behind the camera would be seen all over the picture
        if (corner.z > 1) return [];
        const x = (corner.x + 1) / 2 * r.width, y = (1 - corner.y) / 2 * r.height;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      const gap = Math.hypot(Math.max(x0 - px, 0, px - x1), Math.max(y0 - py, 0, py - y1));
      return gap <= grab ? [{ m, at, gap, off: Math.hypot((at.x + 1) / 2 * r.width - px, (1 - at.y) / 2 * r.height - py) }] : [];
    }).sort((a, b) => a.gap - b.gap || a.off - b.off);
    // one behind a wall is not pressed through it
    return near.find(({ m, at }) => met(at.x, at.y)?.object === m)?.m.userData.aimed ?? null;
  }
  /**
   * The place in the plan of the floor at a point of the page, for a double tap; null when there is something else. Within `near` px of a
   * лампа it was meant for it; farther the floor counts, though a single tap reaches the лампа: on a phone there is hardly any
   * floor out of reach of every лампа.
   */
  function floorAt(x: number, y: number, near: number): { x: number; y: number } | null {
    const r = el.getBoundingClientRect(), hit = met((x - r.left) / r.width * 2 - 1, 1 - (y - r.top) / r.height * 2);
    return hit?.object.parent === floors && !aimedAt(x, y, near) ? { x: hit.point.x, y: hit.point.z } : null;
  }
  return { aimedAt, floorAt };
}
