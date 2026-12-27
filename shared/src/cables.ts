// Adding a Кабел as a pure function of the Project, the same for one drawn by hand and one of Claude (spec #140).
import { CABLE_KIND, type Cable, type CablePoint, type CableSegment, type Project } from './index.ts';
import { freshId } from './boards.ts';
import { sectionColour } from './constants.ts';
import { newSegments } from './segments.ts';

export interface NewCable {
  points: CablePoint[];
  circuitId: string | null;
  cores: number;
  /** mm² */
  section: number;
  /** the next „Каб7“ without one */
  name?: string;
  /** the Участъци by their place; a missing one is „в мазилка“, in a гофре */
  segments?: readonly CableSegment[];
}

/** `P` with a new Кабел at the end, and that Кабел. `P` itself is not changed. */
export function addCable(P: Project, c: NewCable): { project: Project; cable: Cable } {
  const project = { ...P, seq: { ...P.seq } };
  const id = freshId(project, 'cableId', 'c');
  const name = c.name ?? 'Каб' + (project.seq.cable = (project.seq.cable || 0) + 1);
  const cable: Cable = {
    id, name, kind: CABLE_KIND, cores: c.cores, section: c.section,
    segments: newSegments(c.points).map((d, i) => c.segments?.[i] ?? d), color: sectionColour(c.section), circuitId: c.circuitId, points: c.points,
  };
  project.cables = [...P.cables, cable];
  return { project, cable };
}
