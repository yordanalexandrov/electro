// The Plan and the Разгъвка as the app draws them, as a picture, with the names of the Кабели on it.
import type { Project, Room, Wall } from '@electro/shared';
import { frameOf, renderElevation, roomWalls, tOf, type Face } from '@electro/shared/elevation.ts';
import { bounds, roomName } from '@electro/shared/geometry.ts';
import { LIGHT_INK } from '@electro/shared/ink.ts';
import { renderPlan } from '@electro/shared/planSvg.ts';
import { unresolvedDots } from '@electro/shared/unresolved.ts';
import { checkMarks, checkReport } from '@electro/shared/validate.ts';
import { z } from 'zod';
import { toPng } from '../picture.ts';
import { answerHeader, openProject, projectRef, showInput } from '../projects.ts';
import { resolve } from '../resolve.ts';
import { defineTool, Picture, ToolRefusal } from '../tool.ts';

/** The longer side of a picture, px: what Claude sees without it being shrunk. */
const LONG = 1568;
/** The Plan around the walls or the Стая, m. */
const MARGIN = 0.5;
/** Around a face: its heights are written left of it, and the devices by the floor under it, px. */
const FACE_PAD = 40;

export const renderView = defineTool({
  name: 'render_view',
  title: 'Картинка на Плана или стена',
  description: 'Чертежът от приложението като картинка: без room и wall е целият План, само с room е Планът на тази Стая, а с wall е Разгъвката на стената, гледана от Стаята room. '
    + 'Когато стената има лица към няколко Стаи, room е задължително. Кабелите са в цвета на Веригата си и с името си; в Плана пунктир е по тавана, точки са в пода, плътна линия е по стена. '
    + 'Пендел е кръг с кръст, Луна – кръг с точка, а ЛЕД лента в Профил – двойна линия, в Ниша – ивица до стената (процепът) с дебел пунктир по ръба на тавана; квадратчето е захраненият край. '
    + 'Червена значка „!“ е Грешка, оранжева „!“ е Предупреждение, сива „✓“ е Прието отклонение, а жълта точка е Нерешена стойност. Проверките на Вериги и Апарати не са на чертежа, виж run_checks. '
    + 'На стената бледото с пунктир е от другата ѝ страна, а оранжевите ивици са поясите за Кабели.',
  input: z.object({
    project: projectRef,
    show: showInput,
    room: z.string().optional().describe('Стая: id или единствено име от get_project'),
    wall: z.string().optional().describe('стена: id или единствено име, напр. С1'),
  }),
  readOnly: true,
  async run({ project, show, room, wall }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data;
    if (!P.layout.walls.length) throw new ToolRefusal('В Проекта още няма стени и няма какво да се покаже.');
    const r = room === undefined ? undefined : resolve(P.layout.rooms.map((x) => ({ id: x.id, name: roomName(P, x), room: x })), room, { one: 'Стая', hint: 'get_project показва Стаите.' }).room;
    const { markup, W, H, about } = wall === undefined
      ? plan(P, r)
      : face(P, resolve(P.layout.walls, wall, { one: 'стена', hint: `Стените са: ${P.layout.walls.map((w) => w.name).join(', ')}.` }), r);
    return new Picture(await toPng(markup, W, H), { ...answerHeader(opened), ...about });
  },
});

interface View { markup: string; W: number; H: number; about: object }

/** What every view shows: the marks of all Проверки, and the names of the Кабели. */
function scene(P: Project) {
  return {
    S: P, colors: LIGHT_INK, sel: null, draft: null, snap: null, showGrid: false, showLabels: true, byFinger: true, draftColor: '',
    marks: checkMarks(checkReport(P), null, true), dots: unresolvedDots(P), tags: true,
  };
}

/** The Plan of the whole Project, or of `r` with what is just around it. */
function plan(P: Project, r: Room | undefined): View {
  const b = r ? { minx: Math.min(...r.pts.map((p) => p[0])), miny: Math.min(...r.pts.map((p) => p[1])), maxx: Math.max(...r.pts.map((p) => p[0])), maxy: Math.max(...r.pts.map((p) => p[1])) } : bounds(P);
  const w = b.maxx - b.minx + MARGIN * 2, h = b.maxy - b.miny + MARGIN * 2, s = LONG / Math.max(w, h), W = Math.round(w * s), H = Math.round(h * s);
  const markup = renderPlan({ ...scene(P), view: { s, ox: (MARGIN - b.minx) * s, oy: (MARGIN - b.miny) * s }, W, H, colorBy: 'circuit' });
  return { markup, W, H, about: { изглед: 'План', ...(r ? { Стая: roomName(P, r) } : {}) } };
}

/** The face of `w` towards `r`, or towards the only Стая it has. */
function face(P: Project, w: Wall, r: Room | undefined): View {
  const faces = P.layout.rooms.flatMap((room) => roomWalls(P, room).filter((x) => x.f.wall.id === w.id).map((x) => ({ room, ...x })));
  const rooms = [...new Set(faces.map((x) => x.room))], names = rooms.map((x) => `„${roomName(P, x)}“ (${x.id})`).join(', ');
  if (r && !rooms.includes(r)) throw new ToolRefusal(`Стена ${w.name} няма лице към Стая „${roomName(P, r)}“. ${rooms.length ? `Има към: ${names}.` : 'Няма и към друга Стая; покажи я без room.'}`);
  if (!r && rooms.length > 1) throw new ToolRefusal(`Стена ${w.name} има лица към няколко Стаи: ${names}. Посочи с room от коя да се гледа.`);
  const from = r ?? rooms[0], here = faces.filter((x) => x.room === from);
  const side = here[0]?.f.side ?? busierSide(P, w), f = frameOf(P, w.id, side)!;
  // the stretch along the Стая; the whole wall when no Стая is drawn along it
  const u0 = here.length ? Math.min(...here.map((x) => x.u0)) : 0, u1 = here.length ? Math.max(...here.map((x) => x.u1)) : f.L;
  const s = (LONG - FACE_PAD * 2) / Math.max(u1 - u0, f.H), W = Math.round((u1 - u0) * s) + FACE_PAD * 2, H = Math.round(f.H * s) + FACE_PAD * 2;
  const along = (u: number) => Number((tOf(f, u) * f.L).toFixed(2));
  const markup = renderElevation({ ...scene(P), wallId: w.id, side, view: { s, ox: FACE_PAD - u0 * s, oy: FACE_PAD }, W, H, byCircuit: true, belts: true });
  return { markup, W, H, about: { изглед: 'Разгъвка', стена: w.name, Стая: from ? roomName(P, from) : null, 'от началото на стената, m': { 'ляв край': along(u0), 'десен край': along(u1) } } };
}

/** Which face to show when no Стая says so: the one with more devices on it. */
function busierSide(P: Project, w: Wall): Face {
  const back = P.devices.filter((d) => d.wallId === w.id).map((d) => (d.side ?? 1) < 0);
  return back.filter(Boolean).length * 2 > back.length ? -1 : 1;
}
