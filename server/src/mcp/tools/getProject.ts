// The summary of a Project: every Стая, device, Табло, Верига and Кабел in a line of its own, with its id.
import { controlOf } from '@electro/shared/lighting.ts';
import { z } from 'zod';
import { describeBreaker, describeCable, describeDevice, describePanel, describeRoom, describeSwitching, groupMakeup, groupRef, nameOf } from '../describe.ts';
import { describeProject, openProject, projectRef, showInput, shownOf, stateOf } from '../projects.ts';
import { defineTool } from '../tool.ts';

export const getProject = defineTool({
  name: 'get_project',
  title: 'Какво има в Проекта',
  description: 'Обобщение на един Проект или Вариант: всичките му Стаи, устройства (Рамки, Лампи, Разклонителни кутии, Изводи за кабел), Табла, Вериги, Кабели и Осветителни групи с Клавишите им, с id на всяко. '
    + 'Без Трасетата на Кабелите, Конструкцията и Уредите (за тях е get_objects) и без Проверките (run_checks). Височините са в метри от готовия под.',
  input: z.object({ project: projectRef, show: showInput }),
  readOnly: true,
  run({ project, show }, { projects }) {
    const opened = openProject(projects, project, show), P = opened.data;
    return {
      ...describeProject(opened), ...shownOf(opened), ...stateOf(opened),
      'височина на тавана, m': P.layout.H,
      Стаи: P.layout.rooms.map((r) => describeRoom(P, r)),
      устройства: P.devices.filter((d) => d.type !== 'panel').map((d) => ({ ...describeDevice(P, d), ...describeSwitching(P, d) })),
      Табла: P.devices.filter((d) => d.type === 'panel').map((d) => describePanel(P, d)),
      Вериги: P.circuits.map((c) => {
        const b = P.breakers.find((x) => x.id === c.breakerId);
        return {
          id: c.id, име: c.name,
          Табло: b && nameOf(P.devices, b.panelId),
          Апарат: b && describeBreaker(b),
          Кабели: P.cables.filter((x) => x.circuitId === c.id).length,
        };
      }),
      Кабели: P.cables.map((c) => describeCable(P, c)),
      'Осветителни групи': P.groups.map((g) => ({ ...groupRef(g), управление: controlOf(P, g).value.label, ...groupMakeup(P, g) })),
    };
  },
});
