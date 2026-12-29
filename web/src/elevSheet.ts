// The Разгъвка as a sheet on the stage: one face of a wall, world point (u, H − z) in metres,
// u along the face and z the height from the floor (see elevation.ts).
import type { DeviceType, Project } from '@electro/shared';
import { isDeviceTool } from './constants.ts';
import { dragOnFace, fitFace, frameOf, hitFaceAll, isStructureDrag, pickFaceDrag, placeOnFace, renderElevation, snapFaceCable, inFrontOfFace, holeOnFace, snapHeight, snapU, tOf, type Face, type FaceDrag, type Frame, type SnapOpts } from '@electro/shared/elevation.ts';
import type { LiningAt, ZoneAt } from '@electro/shared/cavity.ts';
import { BEAM_W, COLUMN_SIZE, columnPlace, selectableIn, structureEditableIn } from '@electro/shared/structure.ts';
import type { Sheet } from './sheet.ts';
import { dragDevice, drawsStrip, lastDraftPt, placeZ, STRIP_IN_PLAN } from './snap.ts';
import { app, beltsShown, snapOn, zone, type Selection, type Snap, focusScene, onStage } from './state.ts';
import { cm, fmt } from '@electro/shared/util.ts';
import { checkMarks } from '@electro/shared/validate.ts';
import { unresolvedDots } from '@electro/shared/unresolved.ts';

/** Which wall and face the Разгъвка shows, and what the user is told about it. */
export interface ElevWall { wallId: string | null; side: Face; /** said once, when the wall shown is not the one chosen; else null */ notice: string | null }

/**
 * The wall on the Разгъвка: the chosen one while it exists. When there is none chosen yet
 * (the Разгъвка opened for the first time), the selected wall, else the first, without a word.
 * When the chosen wall is gone (deleted, undone, another Project opened), the same fallback,
 * on its front face, and the user is told: the Разгъвка does not change walls silently.
 * `deleted`: the user has just deleted it here, so the notice is also the „Изтрито“ of the delete.
 * Null wallId when there are no walls.
 */
export function elevWall(S: Project, chosen: { wallId: string | null; side: Face }, sel: Selection | null, deleted = false): ElevWall {
  if (frameOf(S, chosen.wallId, chosen.side)) return { wallId: chosen.wallId, side: chosen.side, notice: null };
  const next = (sel?.kind === 'wall' && frameOf(S, sel.id, 1) ? sel.id : S.layout.walls[0]?.id) ?? null;
  if (chosen.wallId == null) return { wallId: next, side: chosen.side, notice: null };
  const name = next && S.layout.walls.find((w) => w.id === next)!.name;
  const notice = deleted
    ? (name ? `Изтрито. Показана е стена ${name}.` : 'Изтрито. Други стени няма.')
    : (name ? `Стената на Разгъвката я няма. Показана е стена ${name}.` : 'Стената на Разгъвката я няма, а други стени няма.');
  return { wallId: next, side: 1, notice };
}

/** The reach to grab an object or a handle on the sheet, m: by the last pointer (§16 т. 3). */
const reach = () => zone().grab / app.elev.view.s;
/** The reach to snap to on the sheet, m: by the last pointer (§16 т. 3). */
const snapReach = () => zone().snap / app.elev.view.s;
/** A device of `tool` at (u, z) on the face: at the height set in the HUD, or „по клика“. */
const place = (f: Frame, tool: DeviceType, u: number, z: number) => placeOnFace(app.S, f, tool, u, z, app.fixDevH ? placeZ(tool) : null);
/** How a Cable point snaps on the face now: to the belts of the Project's profile, unless Shift is held (§9 т. 3). */
const faceSnap = (): SnapOpts => ({ tol: snapReach(), profile: app.S.settings.beltProfile, snap: snapOn() });
/** Where a click of „Обшивка“ or „Забранена зона“ at (u, z) is on the face: on the grid with snapping on. */
function faceAt(f: Frame, u: number, z: number): { t: number; z: number } {
  return snapOn() ? { t: tOf(f, snapU(f, u)), z: snapHeight(z, f.H) } : { t: tOf(f, Math.round(u * 100) / 100), z: Math.round(Math.min(Math.max(z, 0), f.H) * 100) / 100 };
}
const liningOn = (f: Frame, u: number, z: number): LiningAt => ({ wallId: f.wall.id, t: faceAt(f, u, z).t, side: f.side });
const zoneOn = (f: Frame, u: number, z: number): ZoneAt => ({ on: 'wall', wallId: f.wall.id, side: f.side, ...faceAt(f, u, z) });
function snap(f: Frame, u: number, z: number): Snap | null {
  const tool = app.tool;
  if (tool === 'lining' || tool === 'zone') {
    const p = faceAt(f, u, z), drafting = app.draft?.type === tool;
    const label = tool === 'lining' ? (drafting ? 'край на Обшивката' : 'начало на Обшивка') : drafting ? 'срещуположен ъгъл на Забранената зона' : 'ъгъл на Забранена зона';
    return { kind: 'wall', wallId: f.wall.id, t: p.t, z: p.z, side: f.side, label };
  }
  if (tool === 'beam') { const p = inFrontOfFace(f, snapU(f, u), BEAM_W / 2); return { ...p, label: app.draft?.type === 'beam' ? 'край на Гредата' : 'начало на Греда' }; }
  if (tool === 'cable') return snapFaceCable(app.S, f, u, z, { ...faceSnap(), ortho: app.ortho, last: lastDraftPt() });
  if (isDeviceTool(tool)) {
    const s = place(f, tool, u, z);
    return s.ok ? { kind: 'wall', wallId: s.wallId!, t: s.t!, z: s.z!, side: s.side!, label: s.label } : null;
  }
  return null;
}

/** How the other Лице shows on the screen, by „Отзад“. */
export const backOnSheet = (): 'faint' | 'hidden' => (app.showBack ? 'faint' : 'hidden');
/** What a click at (u, z) may select, of what is on the drawing. */
const hits = (f: Frame, u: number, z: number) => { const seen = onStage(); return hitFaceAll(app.S, f, u, z, reach(), app.mode, { hideBack: !app.showBack, sel: app.sel }).filter((s) => (s.kind !== 'device' && s.kind !== 'cable') || seen(s.id)); };

/** The Разгъвка of face `f`; with no face (no walls), an empty sheet that still pans and zooms. */
export function elevSheet(f: Frame | null): Sheet<FaceDrag> {
  return {
    get view() { return app.elev.view; },
    fit: (W, H) => (f ? fitFace(f, W, H, 48) : null),
    coords: (w) => (f ? `по стената ${fmt(w.x)} м  h ${cm(f.H - w.y)} см` : `x ${fmt(w.x)}  y ${fmt(w.y)} м`),
    snap: (w) => (f ? snap(f, w.x, f.H - w.y) : null),
    tap(w) {
      if (!f) return null;
      const tool = app.tool, u = w.x, z = f.H - w.y;
      if (tool === 'select') return { kind: 'select', sel: hits(f, u, z)[0] ?? { kind: 'wall', id: f.wall.id } };
      // a Колона stands close up to the face, a Греда runs along it under the ceiling (§8 т. 3)
      if (tool === 'column') { const p = inFrontOfFace(f, snapU(f, u), COLUMN_SIZE / 2); return { kind: 'column', at: columnPlace(app.S, p.x, p.y, snapReach()) }; }
      if (tool === 'beam') return { kind: 'beamPt', at: inFrontOfFace(f, snapU(f, u), BEAM_W / 2) };
      if (tool === 'material') return { kind: 'material', wallId: f.wall.id };
      if (tool === 'lining') return { kind: 'liningPt', at: liningOn(f, u, z) };
      if (tool === 'zone') return { kind: 'zonePt', at: zoneOn(f, u, z) };
      if (tool === 'ceiling') return { kind: 'say', text: 'Окаченият таван се чертае в Плана или в 3D' };
      if (tool === 'hole') {
        const o = holeOnFace(app.S, f, u, z);
        return o ? { kind: 'hole', ...o } : { kind: 'say', text: 'Кликнете върху Греда, Колона или стоманобетонна стена' };
      }
      if (tool === 'wall') return { kind: 'say', text: 'Стените се чертаят в Плана или в 3D' };
      if (drawsStrip()) return { kind: 'say', text: STRIP_IN_PLAN };
      if (isDeviceTool(tool)) { const s = place(f, tool, u, z); return s.ok ? { kind: 'place', tool, at: s } : { kind: 'say', text: s.label }; }
      if (tool === 'cable') { const s = snap(f, u, z); return s && { kind: 'cablePt', at: s }; }
      return null;
    },
    // the wall itself is under everything on its face
    pickAll: (w) => (f ? [...hits(f, w.x, f.H - w.y), { kind: 'wall', id: f.wall.id }] : []),
    choose: (sel) => ({ kind: 'select', sel }),
    background: (s) => !!f && s.kind === 'wall' && s.id === f.wall.id,
    pickDrag(w) {
      if (!f) return null;
      const d = pickFaceDrag(app.S, f, app.sel, w.x, f.H - w.y, reach());
      // the Конструкция moves only in „Конструкция“, the installation only outside it (§8 т. 2)
      if (d && !isStructureDrag(d) && !onStage()(d.id)) return null;
      return d && (isStructureDrag(d) ? structureEditableIn(app.mode) : selectableIn(app.mode, d.kind === 'device' ? 'device' : 'cable')) ? d : null;
    },
    drag(d, w, _start, keep = false) {
      if (!f) return;
      const move = () => dragOnFace(app.S, f, d, w.x, f.H - w.y, faceSnap());
      if (d.kind === 'device') dragDevice(d, keep, move); else move();
      if (d.kind === 'device') app.sel = { kind: 'device', id: d.id };
    },
    render: (sc) => (f ? renderElevation({ ...sc, S: app.S, wallId: f.wall.id, side: f.side, view: app.elev.view, back: backOnSheet(), marks: checkMarks(app.checks, app.sel, app.showAllWarnings), dots: unresolvedDots(app.S), belts: beltsShown(), byCircuit: app.planColor === 'circuit', ...focusScene() }) : ''),
  };
}
