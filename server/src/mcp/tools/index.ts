// The tools the MCP server offers, in the order Claude sees them. A new one is a file here and a line in the list.
import type { Tool } from '../tool.ts';
import { createVariant } from './createVariant.ts';
import { getProject } from './getProject.ts';
import { listProjects } from './listProjects.ts';
import { renderView } from './renderView.ts';
import { versions } from './versions.ts';

export const TOOLS: readonly Tool[] = [listProjects, getProject, renderView, createVariant, versions];
