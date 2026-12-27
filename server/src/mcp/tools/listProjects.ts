import { z } from 'zod';
import { describeProject } from '../projects.ts';
import { defineTool } from '../tool.ts';

export const listProjects = defineTool({
  name: 'list_projects',
  title: 'Списък с Проекти',
  description: 'Изброява Проектите и Вариантите: id, име и кога са променени, първо последно променените. За Вариант казва и от кой Проект е направен и дали е Работен Вариант, тоест дали Claude може да пише в него. Казва и кой Проект има Предложена промяна. Изтритите Проекти не влизат.',
  input: z.object({}),
  readOnly: true,
  run: (_args, { projects }) => ({ Проекти: projects.live().map(describeProject) }),
});
