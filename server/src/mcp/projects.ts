// A Project as the tools take and name it, itself or with its Предложена промяна. The Изтрити are not there for them, and reading is not an
// opening, so when the user last opened the Project stays as the app left it.
import type { Project } from '@electro/shared';
import { z } from 'zod';
import type { ClaudeProjects, LiveProject, ReadByClaude, Refusal, Result, Shown, State } from '../projects.ts';
import { resolve } from './resolve.ts';
import { ToolRefusal } from './tool.ts';

/** The state a tool that writes was asked from: `STATE` of the last answer about the Project. */
export const revInput: z.ZodType<State> = z.union([z.int(), z.string()]).describe('„знак за състоянието (rev)“ от последния отговор за този Проект, както е там: число за Проекта, текст за Предложената му промяна');
/** The input every tool about one Project takes, for `openProject`. */
export const projectRef = z.string().describe('Проект или Вариант: id или единствено име от list_projects');

/** The input of a tool that reads what is in a Project, for `openProject`. */
export const showInput = z.enum(['project', 'proposal']).optional()
  .describe('Само когато Проектът има Предложена промяна: project показва Проекта без нея, proposal показва нея. Иначе не се подава: показва се това, върху което се прави следващата промяна');

export type OpenProject = LiveProject & ReadByClaude;

/** The Project `ref` names, by id or by a name only it has, without its document; refuses otherwise. */
export function findProject(projects: ClaudeProjects, ref: string): LiveProject {
  return resolve(projects.live(), ref, {
    one: 'Проект', describe: describeProject, hint: 'list_projects показва всички. Изтритите не се отварят тук, а се възстановяват в приложението.',
  });
}

/** The same with its document: the Project or its Предложена промяна, as `show` says. */
export function openProject(projects: ClaudeProjects, ref: string, show?: Shown): OpenProject {
  const live = findProject(projects, ref);
  const read = projects.read(live.id, show);
  if (!read.ok && read.refused === 'no-proposal') throw new ToolRefusal(refusalText(read, live));
  if (!read.ok) throw new ToolRefusal(`Записът на Проект „${live.name}“ не може да се прочете.`);
  return { ...live, ...read.value };
}

/** How a Project stands in an answer. */
export function describeProject(p: LiveProject) {
  return {
    id: p.id, име: p.name, променен: p.updatedAt, ...(p.origin ? { 'Вариант на': p.origin.name } : {}), ...(p.working ? { 'Работен Вариант': true } : {}),
    ...(p.proposal ? { 'Предложена промяна': p.proposal.stale ? 'остаряла' : 'чака потребителя' } : {}),
  };
}

/** The value of an operation on `p`, or its refusal in the words Claude reads. */
export function done<T, K extends Refusal['refused']>(result: Result<T, K>, p: LiveProject): T {
  if (result.ok) return result.value;
  throw new ToolRefusal(refusalText(result, p));
}

function refusalText(r: Refusal, p: LiveProject): string {
  switch (r.refused) {
    case 'proposal-waits': return `Нищо не е записано: „${p.name}“ има Предложена промяна и новите промени се трупат в нея, а подаденият знак е на Проекта без нея. Прочети го отново без show и подай знака оттам.`;
    case 'no-proposal': return `„${p.name}“ няма Предложена промяна: не е правена, приложена е или е отхвърлена.`;
    case 'conflict': return `Нищо не е записано: прочетеното вече не е последното състояние на „${p.name}“. Проектът или Предложената му промяна са променени междувременно, или тя е приложена, отхвърлена или остаряла. Проектът сега е на rev ${r.rev}. Прочети го отново и реши дали промяната още е нужна.`;
    case 'not-found': return `Проект „${p.name}“ вече го няма.`;
    case 'deleted': return `Проект „${p.name}“ е изтрит. Възстановява се в приложението.`;
    case 'no-version': return `В „${p.name}“ няма такава Версия.`;
    case 'stored-invalid': return `Записът на „${p.name}“ или на Версията му не може да се прочете.`;
    case 'invalid': return `Нищо не е записано: промяната би развалила „${p.name}“: ${r.errors.map((e) => e.message).join(' ')}`;
    default: return `Промяната на „${p.name}“ е отказана.`;
  }
}

/**
 * The state an answer was read from: the rev of the Project, or the state of its Предложена промяна. A tool that
 * writes asks for it back and refuses when there is a newer one, so every answer about what is in a Project carries it.
 */
export const STATE = 'знак за състоянието (rev)';
export const stateOf = (p: Pick<LiveProject, 'state'>) => ({ [STATE]: p.state });

/** Which of the two an answer shows, in every answer about a Project that has a Предложена промяна; nothing without one. */
export function shownOf({ shown, proposal, working }: Pick<ReadByClaude, 'shown' | 'proposal' | 'working'>) {
  if (!proposal) return {};
  if (shown === 'proposal') {
    return { показано: proposal.stale
      ? 'остаряла Предложена промяна, не Проектът. Проектът е променен след нея, затова не може да се приложи и нищо не се добавя към нея.'
      : 'Предложената промяна: Проектът, какъвто би станал след „Приложи“. В Проекта още я няма.' };
  }
  if (working) return { показано: 'Проектът. Предложената промяна отпреди разрешението не е в него.' };
  return { показано: proposal.stale
    ? 'Проектът. Предложената му промяна е остаряла, защото той е променен след нея; следващата промяна я заменя.'
    : 'Проектът без Предложената промяна, която чака потребителя. Следващите промени се правят върху нея, а не върху този знак.' };
}

/** The start of an answer about a part of a Project: which one, which of the two and in which state. */
export const answerHeader = (p: Pick<LiveProject, 'id' | 'name' | 'state' | 'proposal' | 'working'> & { shown?: Shown }) =>
  ({ Проект: { id: p.id, име: p.name }, ...(p.shown ? shownOf({ ...p, shown: p.shown }) : {}), ...stateOf(p) });

/** Where a change of Claude went. `before` is what it was made of. */
export function writtenText(before: Pick<LiveProject, 'proposal'>, saved: Pick<ReadByClaude, 'shown'>): string {
  if (saved.shown === 'project') return 'да';
  return 'не в Проекта: подготвена е Предложена промяна и тя чака. Проектът се променя само ако потребителят я прегледа в приложението и натисне „Приложи“.'
    + (before.proposal?.stale ? ' Предишната, остаряла Предложена промяна е заменена и промените от нея ги няма.' : '');
}
