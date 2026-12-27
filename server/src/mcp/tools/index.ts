// The tools the MCP server offers, in the order Claude sees them. A new one is a file here and a line in the list.
import type { Tool } from '../tool.ts';
import { addHole } from './addHole.ts';
import { createVariant } from './createVariant.ts';
import { editCables } from './editCables.ts';
import { editDevices } from './editDevices.ts';
import { editCircuits } from './editCircuits.ts';
import { editLighting } from './editLighting.ts';
import { getBom } from './getBom.ts';
import { getObjects } from './getObjects.ts';
import { getProject } from './getProject.ts';
import { getRoutingContext } from './getRoutingContext.ts';
import { listProjects } from './listProjects.ts';
import { renderView } from './renderView.ts';
import { runChecks } from './runChecks.ts';
import { versions } from './versions.ts';

export const TOOLS: readonly Tool[] = [
  listProjects,
  getProject,
  getObjects,
  getRoutingContext,
  runChecks,
  getBom,
  renderView,
  createVariant,
  editCircuits,
  editCables,
  addHole,
  editDevices,
  editLighting,
  versions,
];
