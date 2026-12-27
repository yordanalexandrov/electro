// A Версия as the tools take and name it: by id or by its name; one without a name goes by when it was made.
import { versionName, type LiveProject, type ClaudeProjects } from '../projects.ts';
import type { VersionMeta } from '../versions.ts';
import { done } from './projects.ts';
import { resolve } from './resolve.ts';

export type NamedVersion = VersionMeta & { name: string };

/** The history of `p`, newest first. */
export const versionsOf = (projects: ClaudeProjects, p: LiveProject): NamedVersion[] =>
  done(projects.versions(p.id), p).map((v) => ({ ...v, name: versionName(v) }));

/** The Версия of `p` that `ref` names; refuses otherwise. */
export const findVersion = (projects: ClaudeProjects, p: LiveProject, ref: string): NamedVersion =>
  resolve(versionsOf(projects, p), ref, { one: 'Версия', describe: describeVersion, hint: `versions показва Версиите на „${p.name}“.` });

export const describeVersion = (v: NamedVersion) =>
  ({ id: v.id, име: v.name, вид: v.kind === 'named' ? 'Именувана' : 'Автоматична', направена: v.createdAt });
