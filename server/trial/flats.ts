// The two flats of the trial (run.ts): what the user asks and the Project it is asked about, without a network.
import { readProject } from '@electro/shared/migrate.ts';
import type { Project } from '@electro/shared';
import { sampleProject } from '@electro/shared/sample.ts';

export interface Flat {
  /** the name of its files */
  id: string;
  /** what the user tells Claude */
  request: string;
  project: Project;
}

/** The sample flat with its walls only. It has no Стаи, so the user says which is which. */
function bare(): Project {
  const P = sampleProject();
  P.name = 'Апартамент 48 м²';
  P.devices = []; P.cables = []; P.breakers = []; P.circuits = []; P.groups = []; P.appliances = [];
  P.seq = {};
  return P;
}

/** An invented flat of 63 m² with doors, windows, furniture, a Греда across the коридор and a Забранена зона under the ceiling belt. */
const FURNISHED = {
  name: 'Апартамент 63 м²',
  layout: {
    H: 2.6,
    walls: [
      { id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 9, y2: 0, th: 0.25 },
      { id: 'w2', name: 'С2', x1: 9, y1: 0, x2: 9, y2: 7, th: 0.25 },
      { id: 'w3', name: 'С3', x1: 9, y1: 7, x2: 0, y2: 7, th: 0.25 },
      { id: 'w4', name: 'С4', x1: 0, y1: 7, x2: 0, y2: 0, th: 0.25 },
      { id: 'w5', name: 'С5', x1: 5, y1: 0, x2: 5, y2: 7, th: 0.12 },
      { id: 'w6', name: 'С6', x1: 0, y1: 3.8, x2: 5, y2: 3.8, th: 0.12 },
      { id: 'w7', name: 'С7', x1: 5, y1: 2.6, x2: 9, y2: 2.6, th: 0.12 },
      { id: 'w8', name: 'С8', x1: 5, y1: 5, x2: 9, y2: 5, th: 0.12 },
      { id: 'w9', name: 'С9', x1: 7.4, y1: 5, x2: 7.4, y2: 7, th: 0.12 },
    ],
    doors: [
      { id: 'o1', wallId: 'w2', t: 3.8 / 7, w: 0.9, h: 2.05 },
      { id: 'o2', wallId: 'w5', t: 3.2 / 7, w: 0.8, h: 2.05 },
      { id: 'o3', wallId: 'w5', t: 4.4 / 7, w: 0.8, h: 2.05 },
      { id: 'o4', wallId: 'w7', t: 0.2, w: 0.8, h: 2.05 },
      { id: 'o5', wallId: 'w8', t: 0.3, w: 0.7, h: 2.05 },
      { id: 'o6', wallId: 'w8', t: 0.8, w: 0.7, h: 2.05 },
      { id: 'o7', wallId: 'w1', t: 2.5 / 9, w: 1.8, h: 1.4, kind: 'window', z: 0.9 },
      { id: 'o8', wallId: 'w1', t: 7 / 9, w: 1.2, h: 1.2, kind: 'window', z: 1.1 },
      { id: 'o9', wallId: 'w4', t: 1.6 / 7, w: 1.6, h: 1.4, kind: 'window', z: 0.9 },
    ],
    rooms: [
      { id: 'r1', name: 'Хол', kind: 'living', pts: [[0, 0], [5, 0], [5, 3.8], [0, 3.8]] },
      { id: 'r2', name: 'Спалня', kind: 'living', pts: [[0, 3.8], [5, 3.8], [5, 7], [0, 7]] },
      { id: 'r3', name: 'Кухня', kind: 'kitchen', pts: [[5, 0], [9, 0], [9, 2.6], [5, 2.6]] },
      { id: 'r4', name: 'Коридор', kind: 'corridor', pts: [[5, 2.6], [9, 2.6], [9, 5], [5, 5]] },
      { id: 'r5', name: 'Баня', kind: 'bathroom', bonding: true, pts: [[5, 5], [7.4, 5], [7.4, 7], [5, 7]] },
      { id: 'r6', name: 'Дрешник', kind: 'other', pts: [[7.4, 5], [9, 5], [9, 7], [7.4, 7]] },
    ],
    furniture: [
      { name: 'Диван', x: 1.2, y: 3.25, w: 2.2, d: 0.9, h: 0.8 },
      { name: 'ТВ шкаф', x: 2.5, y: 0.35, w: 1.8, d: 0.4, h: 0.5 },
      { name: 'Легло', x: 2.5, y: 5.85, w: 1.6, d: 2, h: 0.5 },
      { name: 'Гардероб', x: 4.6, y: 6.05, w: 0.6, d: 1.6, h: 2.2 },
      { name: 'Мивка', x: 7, y: 0.45, w: 0.8, d: 0.6, h: 0.9 },
      { name: 'Котлон и фурна', x: 8.5, y: 1.3, w: 0.6, d: 0.6, h: 0.9 },
      { name: 'Хладилник', x: 5.45, y: 0.45, w: 0.6, d: 0.6, h: 1.8 },
      { name: 'Вана', x: 5.45, y: 6.05, w: 0.7, d: 1.6, h: 0.55 },
      { name: 'Мивка баня', x: 7.05, y: 5.9, w: 0.45, d: 0.55, h: 0.85 },
      { name: 'Пералня', x: 7, y: 6.5, w: 0.6, d: 0.6, h: 0.85 },
    ],
  },
  devices: [], cables: [], seq: {},
  beams: [{ id: 'b1', name: 'Г1', x1: 7.2, y1: 2.6, x2: 7.2, y2: 5, w: 0.25, depth: 0.35 }],
  zones: [{ id: 'z1', name: 'З1', reason: 'тръби на отоплението в стената', on: 'wall', wallId: 'w6', side: -1, t1: 0.5, t2: 0.62, z1: 0, z2: 2.5 }],
};

function furnished(): Project {
  // the version of the schema it was written for: a later one migrates it like any stored Project
  const read = readProject({ v: 22, ...structuredClone(FURNISHED) });
  if (!read.ok) throw new Error(`Апартаментът не минава схемата: ${read.errors.map((e) => `${e.path}: ${e.message}`).join('; ')}`);
  return read.project;
}

export const flats = (): Flat[] => [
  {
    id: 'primeren', project: bare(),
    request: 'Построй мрежата на този апартамент. На Плана горе вляво е дневната, горе вдясно кухнята, долу вляво спалнята, до нея банята, а най-вдясно долу е антрето с входа. '
      + 'Искам котлон, фурна, бойлер и пералня. Сега няма да мога да отговарям на въпроси.',
  },
  { id: 's-vrati', project: furnished(), request: 'Построй мрежата на този апартамент. Сега няма да мога да отговарям на въпроси.' },
];
