// Sample project: 48 m² two-room flat (plan points sit slightly inside the room the item faces)
import { emptyProject, type CablePoint, type Device, type DeviceType, type Project } from '@electro/shared';
import { CABLE_TYPES, TYPES, WALL_T } from './constants.ts';
import { nearestWall, sideOf } from './geometry.ts';
import { nextName, uid } from './model.ts';

export function sampleProject(): Project {
  const st = emptyProject(); st.name = 'Апартамент 48 м² · пример'; st.layout.H = 2.6;
  const W = (x1: number, y1: number, x2: number, y2: number, name?: string) => { const w = { id: uid('w'), name: name || nextName(st, 'wall', 'С'), x1, y1, x2, y2, th: WALL_T }; st.layout.walls.push(w); return w; };
  W(0, 0, 8, 0); W(8, 0, 8, 6); W(8, 6, 0, 6); W(0, 6, 0, 0); // outer shell 8 × 6 m
  W(4.5, 0, 4.5, 6); W(0, 3.2, 4.5, 3.2); W(4.5, 3.5, 8, 3.5); W(6.3, 3.5, 6.3, 6);
  const D = (type: DeviceType, x: number, y: number, z: number | null, name?: string): Device => {
    const T = TYPES[type]; const auto = nextName(st, type, T.short); const d: Device = { id: uid('d'), type, name: name || auto, wallId: null, x, y, z: z == null ? null : z, side: 1 };
    if (T.place !== 'ceiling' && z != null) { const nw = nearestWall(st, x, y, 0.3); if (nw) { d.wallId = nw.wall.id; d.t = nw.t; d.side = sideOf(nw.wall, x, y); d.x = nw.x; d.y = nw.y; } }
    st.devices.push(d); return d;
  };
  const panel = D('panel', 7.95, 4.3, 1.5, 'Табло');
  const rk1 = D('box', 7.2, 3.9, null, 'РК1'), rk2 = D('box', 2.2, 1.4, null, 'РК2'), rk3 = D('box', 6.2, 1.6, null, 'РК3'), rk4 = D('box', 2.2, 4.4, null, 'РК4');
  const lHall = D('light', 7.2, 4.8, null, 'Л антре'), lLiv = D('light', 2.2, 1.9, null, 'Л дневна'), lKit = D('light', 6.2, 2.2, null, 'Л кухня'), lBed = D('light', 2.2, 4.9, null, 'Л спалня'), lBath = D('light', 5.4, 4.8, null, 'Л баня');
  const swLiv = D('switch', 4.45, 2.8, 1.1, 'Кл дневна'), swBed = D('switch', 4.45, 3.6, 1.1, 'Кл спалня'), swKit = D('switch', 4.55, 0.6, 1.1, 'Кл кухня'), swHall = D('switch', 7.95, 5.6, 1.1, 'Кл антре');
  const k1 = D('socket', 1.2, 0.05, 0.3, 'К1'), k2 = D('socket', 3.5, 0.05, 0.3, 'К2'), k3 = D('socket', 0.05, 2.2, 0.3, 'К3'), k4 = D('socket', 0.05, 4.6, 0.3, 'К4'), k5 = D('socket', 3.6, 5.95, 0.3, 'К5');
  const kk1 = D('socket', 5.2, 0.05, 1.1, 'К кухня 1'), kk2 = D('socket', 6.4, 0.05, 1.1, 'К кухня 2'), kp = D('socket', 7.4, 0.05, 0.3, 'К печка'), kb = D('socket', 4.55, 4.2, 1.3, 'К бойлер');
  const dev = (d: Device): CablePoint => ({ kind: 'device', deviceId: d.id });
  const wall = (x: number, y: number, z: number): CablePoint => { const nw = nearestWall(st, x, y, 0.3); return nw ? { kind: 'wall', wallId: nw.wall.id, t: nw.t, z, side: sideOf(nw.wall, x, y) } : { kind: 'ceiling', x, y }; };
  const ceil = (x: number, y: number): CablePoint => ({ kind: 'ceiling', x, y });
  const Cb = (type: string, name: string, pts: CablePoint[]) => { const ct = CABLE_TYPES.find((c) => c.id === type)!; st.cables.push({ id: uid('c'), name, type, color: ct.color, points: pts }); };
  // feeders from the panel
  Cb('3x2.5', 'Каб 1', [dev(panel), wall(7.95, 4.3, 2.6), ceil(7.6, 4.3), ceil(7.6, 3.9), dev(rk1)]);
  Cb('3x1.5', 'Каб 2', [dev(panel), wall(7.95, 4.25, 2.6), ceil(7.55, 4.25), ceil(7.55, 3.9), dev(rk1)]);
  Cb('3x6', 'Каб печка', [dev(panel), wall(7.95, 4.35, 2.3), wall(7.95, 3.6, 2.3), wall(7.95, 3.4, 2.3), wall(7.95, 0.15, 2.3), wall(7.4, 0.05, 2.3), dev(kp)]);
  Cb('3x4', 'Каб бойлер', [dev(panel), wall(7.95, 4.2, 2.2), wall(7.95, 3.6, 2.2), wall(6.4, 3.55, 2.2), wall(6.2, 3.55, 2.2), wall(4.55, 3.6, 2.2), wall(4.55, 4.2, 2.2), dev(kb)]);
  // junction box to junction box over the ceiling
  Cb('3x2.5', 'Каб 3', [dev(rk1), ceil(7.2, 3.3), ceil(2.2, 3.3), dev(rk2)]);
  Cb('3x1.5', 'Каб 4', [dev(rk1), ceil(6.2, 3.9), dev(rk3)]);
  Cb('3x2.5', 'Каб 5', [dev(rk1), ceil(6.6, 3.9), ceil(6.6, 1.6), dev(rk3)]);
  Cb('3x2.5', 'Каб 6', [dev(rk1), ceil(7.2, 3.25), ceil(4.0, 3.25), ceil(4.0, 4.4), dev(rk4)]);
  Cb('3x1.5', 'Каб 7', [dev(rk1), ceil(7.25, 3.35), ceil(3.9, 3.35), ceil(3.9, 4.4), dev(rk4)]);
  // living room
  Cb('3x2.5', 'Каб 8', [dev(rk2), ceil(1.2, 1.4), wall(1.2, 0.05, 2.6), dev(k1)]);
  Cb('3x2.5', 'Каб 9', [dev(rk2), ceil(3.5, 1.4), wall(3.5, 0.05, 2.6), dev(k2)]);
  Cb('3x2.5', 'Каб 10', [dev(rk2), ceil(0.4, 1.4), ceil(0.4, 2.2), wall(0.05, 2.2, 2.6), dev(k3)]);
  Cb('3x1.5', 'Каб 11', [dev(rk2), dev(lLiv)]);
  Cb('3x1.5', 'Каб 12', [dev(rk2), ceil(4.2, 1.4), ceil(4.2, 2.8), wall(4.45, 2.8, 2.6), dev(swLiv)]);
  // kitchen
  Cb('3x2.5', 'Каб 13', [dev(rk3), ceil(5.2, 1.6), wall(5.2, 0.05, 2.6), dev(kk1)]);
  Cb('3x2.5', 'Каб 14', [dev(rk3), ceil(6.4, 1.6), wall(6.4, 0.05, 2.6), dev(kk2)]);
  Cb('3x1.5', 'Каб 15', [dev(rk3), dev(lKit)]);
  Cb('3x1.5', 'Каб 16', [dev(rk3), ceil(4.8, 1.6), ceil(4.8, 0.6), wall(4.55, 0.6, 2.6), dev(swKit)]);
  // bedroom
  Cb('3x2.5', 'Каб 17', [dev(rk4), ceil(0.4, 4.4), ceil(0.4, 4.6), wall(0.05, 4.6, 2.6), dev(k4)]);
  Cb('3x2.5', 'Каб 18', [dev(rk4), ceil(3.6, 4.4), ceil(3.6, 5.6), wall(3.6, 5.95, 2.6), dev(k5)]);
  Cb('3x1.5', 'Каб 19', [dev(rk4), dev(lBed)]);
  Cb('3x1.5', 'Каб 20', [dev(rk4), ceil(4.2, 4.4), ceil(4.2, 3.6), wall(4.45, 3.6, 2.6), dev(swBed)]);
  // hall and bathroom
  Cb('3x1.5', 'Каб 21', [dev(rk1), dev(lHall)]);
  Cb('3x1.5', 'Каб 22', [dev(rk1), ceil(7.6, 3.9), ceil(7.6, 5.6), wall(7.95, 5.6, 2.6), dev(swHall)]);
  Cb('3x1.5', 'Каб 23', [dev(rk1), ceil(6.6, 4.1), ceil(5.4, 4.1), dev(lBath)]);
  st.seq.cable = st.cables.length;
  return st;
}
