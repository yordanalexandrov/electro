// A change of many things names everything that cannot be done at once, so Claude puts it all right in one go.
import { ToolRefusal } from './tool.ts';

export class Refusals {
  /** what was refused, a line for each */
  readonly lines: string[] = [];

  /** What `fn` gives, in a list; nothing when it refuses, and then the refusal is kept under the name of `what`. */
  attempt<R>(what: string, fn: () => R): R[] {
    try { return [fn()]; } catch (e) {
      if (!(e instanceof ToolRefusal)) throw e;
      this.lines.push(`${what}: ${e.message}`);
      return [];
    }
  }

  /** `attempt` for each of the items, named by `what`, its number and `label`. */
  each<T, R>(what: string, items: readonly T[], label: (x: T) => string, fn: (x: T) => R): R[] {
    return items.flatMap((x, i) => this.attempt(`${what} ${i + 1}. ${label(x)}`, () => fn(x)));
  }
}
