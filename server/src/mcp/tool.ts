// What every MCP tool is made with: `defineTool`, one in each file of `tools/`, and `ToolRefusal`, thrown from
// anywhere below it when the tool cannot do what was asked.
import type { McpServer } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import type { ClaudeProjects } from '../projects.ts';

/** What the tools work with. */
export interface ToolContext {
  /** the store as Claude has it: outside a Работен Вариант its writes make a Предложена промяна; `openProject` in `projects.ts` finds one by id or name */
  projects: ClaudeProjects;
}

/** A tool says no: the message, in Bulgarian, is what Claude reads and tells the user. */
export class ToolRefusal extends Error {}

/** The answer of a tool that shows a picture: the PNG, and what is on it, sent as JSON before it. */
export class Picture {
  readonly png: Uint8Array;
  readonly about: object;
  constructor(png: Uint8Array, about: object) { this.png = png; this.about = about; }
}

export interface Tool {
  name: string;
  register(server: McpServer, ctx: ToolContext): void;
}

interface ToolDef<I extends z.ZodObject> {
  /** in English, as in the table of spec #140 */
  name: string;
  /** in Bulgarian, with the words of GLOSSARY.md */
  title: string;
  description: string;
  input: I;
  /** the tool changes nothing */
  readOnly: boolean;
  /** the answer, sent as JSON, or a `Picture`; its keys and words are in Bulgarian */
  run(args: z.output<I>, ctx: ToolContext): object | Promise<object>;
}

export function defineTool<I extends z.ZodObject>({ name, title, description, input, readOnly, run }: ToolDef<I>): Tool {
  return {
    name,
    register(server, ctx) {
      // a key the tool does not know is refused: dropped, it would be a wish Claude thinks was heard
      const config = { title, description, inputSchema: input.strict() as z.ZodObject, annotations: { readOnlyHint: readOnly, openWorldHint: false } };
      server.registerTool(name, config, async (args) => {
        try {
          const answer = await run(args as z.output<I>, ctx), pic = answer instanceof Picture ? answer : null;
          return {
            content: [
              { type: 'text', text: JSON.stringify(pic ? pic.about : answer) },
              ...(pic ? [{ type: 'image' as const, data: Buffer.from(pic.png).toString('base64'), mimeType: 'image/png' }] : []),
            ],
          };
        } catch (e) {
          if (!(e instanceof ToolRefusal)) console.error(`MCP ${name}:`, e);
          const text = e instanceof ToolRefusal ? e.message : 'Вътрешна грешка в сървъра. Нищо не е върнато.';
          return { isError: true, content: [{ type: 'text', text }] };
        }
      });
    },
  };
}
