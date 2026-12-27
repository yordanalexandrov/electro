// Objects are named to the tools by id or by a name only one of them has (spec #140).
import { ToolRefusal } from './tool.ts';

export interface Kind<T> {
  /** what is looked for, as in „Няма <one> „X“.“: „Проект“, „Верига“ */
  one: string;
  /** where to see what there is, at the end of the refusal */
  hint?: string;
  /** a candidate in the refusal, enough to tell it from the others of the same name; its id is always there */
  describe?: (item: T) => object;
  /** other names it goes by in the app and in the answers: „Q3 Печка“ of the Верига „Печка“ */
  aliases?: (item: T) => string[];
}

const fold = (s: string) => s.trim().toLocaleLowerCase('bg');

/**
 * The one of `items` that `ref` names: by id, else by its exact name, else by its name whatever the case.
 * Refuses when there is none, or when there are several, listing them.
 */
export function resolve<T extends { id: string; name: string }>(items: readonly T[], ref: string, kind: Kind<T>): T {
  const byId = items.find((x) => x.id === ref.trim());
  if (byId) return byId;
  const names = (x: T) => [x.name, ...(kind.aliases?.(x) ?? [])];
  const loose = items.filter((x) => names(x).some((n) => fold(n) === fold(ref)));
  const exact = loose.filter((x) => names(x).some((n) => n.trim() === ref.trim()));
  const found = exact.length ? exact : loose;
  if (found.length === 1) return found[0]!;
  if (!found.length) throw new ToolRefusal(`Няма ${kind.one} с id или име „${ref}“.${kind.hint ? ' ' + kind.hint : ''}`);
  const list = found.map((x) => `- ${JSON.stringify({ id: x.id, име: x.name, ...kind.describe?.(x) })}`).join('\n');
  throw new ToolRefusal(`Името „${ref}“ не е единствено, отговарят му ${found.length}. Посочи id на един от тях:\n${list}`);
}
