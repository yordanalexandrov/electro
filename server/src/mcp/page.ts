// An answer too long to read at once is cut, and says so: what is shown, of how many, and how to ask for the
// rest (spec #140, story 12). A tool with a list of any length takes `fromInput` and cuts it with `page`.
import { z } from 'zod';
import { ToolRefusal } from './tool.ts';

/** How long the rows of one answer may be, in characters of JSON. Claude Code takes up to 25 000 tokens of a tool. */
const MAX_CHARS = 30_000;

export const fromInput = z.int().min(0).default(0).describe('От кой ред нататък, когато предишният отговор е бил съкратен; иначе не се подава');

export const jsonSize = (x: unknown): number => JSON.stringify(x).length;

export interface Page<T> {
  rows: T[];
  /** goes into the answer: `съкратено` when `rows` are not all of them, else nothing */
  note: { съкратено?: { показани: string; останалото: string } };
}

/** The rows from `from` on that fit in one answer, at least one. `size` is what a row adds to it, asked of each in turn. */
export function page<T>(all: readonly T[], from: number, size: (row: T) => number = jsonSize): Page<T> {
  if (from && from >= all.length) throw new ToolRefusal(`Няма ред ${from}: редовете са ${all.length} и се броят от 0.`);
  let to = from;
  for (let sum = 0; to < all.length; to++) {
    sum += size(all[to]!);
    if (sum > MAX_CHARS && to > from) break;
  }
  if (!from && to === all.length) return { rows: [...all], note: {} };
  return {
    rows: all.slice(from, to),
    note: {
      съкратено: {
        показани: `${from + 1}–${to} от ${all.length}`,
        останалото: to < all.length
          ? `Това не е всичко. За следващите извикай пак със същите параметри и from: ${to}. Ако знакът за състоянието тогава е друг, Проектът е променен: започни отначало.`
          : 'Това е краят. Предишните са в отговорите с по-малък from.',
      },
    },
  };
}
