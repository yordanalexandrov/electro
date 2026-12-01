import { describe, expect, it } from 'vitest';
import { emptyProject, type Project } from '@electro/shared';
import { frameFromTemplate } from './frames.ts';
import { acceptDeviation, checkReport } from './validate.ts';
import { defaultSections, packageSheets, PACKAGE_SECTIONS, renderPackage, versionText, type PackageInput, type SectionId } from './package.ts';

/**
 * A 4 m wall along the x axis with a panel (1 m) and a Рамка with a гнездо (3 m, 30 cm)
 * on it, a lamp on the ceiling, a wall Cable panel → Рамка in the belt over the floor and a ceiling Cable
 * panel → lamp, each on its Верига. Every Проверка passes.
 */
function flat(): Project {
  const P = emptyProject();
  P.name = 'Апартамент 48 м²';
  P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  P.layout.rooms.push({ id: 'r1', name: 'Хол', kind: 'living', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], area: 12 });
  P.devices.push(
    { id: 't', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
    { id: 'k', type: 'frame', name: 'К1', wallId: 'w1', t: 0.75, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) },
    { id: 'l', type: 'light', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15 },
  );
  const mcb = (id: string) => ({ id, panelId: 't', parentId: null, kind: 'mcb' as const, name: id, In: 16, curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 });
  P.breakers.push(mcb('Q1'), mcb('Q2'));
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null }, { id: 'V2', breakerId: 'Q2', name: 'Осветление', kc: null });
  P.cables.push(
    // down from the panel, along the belt over the floor and up to the Рамка (Т1, Т2)
    { id: 'c1', name: 'Каб1', type: '3x2.5', color: '#2f7fd9', circuitId: 'V1', points: [{ kind: 'device', deviceId: 't' }, { kind: 'wall', wallId: 'w1', t: 0.25, z: 0.2, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.2, side: 1 }, { kind: 'device', deviceId: 'k' }] },
    { id: 'c2', name: 'Каб2', type: '3x1.5', color: '#d98a2b', circuitId: 'V2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'ceiling', x: 1, y: 1.5 }, { kind: 'device', deviceId: 'l' }] },
  );
  return P;
}

/** The flat with a second Рамка that no Cable reaches: one Грешка (Л15). */
function withError(): Project {
  const P = flat();
  P.devices.push({ id: 'k2', type: 'frame', name: 'К2', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  return P;
}

function input(S: Project, over: Partial<PackageInput> = {}): PackageInput {
  return { S, checks: checkReport(S), sections: defaultSections(checkReport(S)), version: 'Версия „за оферта“', date: '01.12.2026', unresolved: 0, ...over };
}
const titles = (inp: PackageInput) => packageSheets(inp).map((s) => s.title);

describe('Пакет за изпълнение: разделите', () => {
  it('lists the seven sections of §13 т. 2 in order', () => {
    expect(PACKAGE_SECTIONS.map((s) => s.title)).toEqual([
      'Заглавен лист', 'Общи планове', 'Табло', 'Листове по Стаи', 'Листове по Вериги', 'Количествена сметка',
      'Отклонения, нерешени грешки и стойности за уточняване',
    ]);
  });

  it('picks every section by default but the sheets per Верига, and the last one only when there is something in it', () => {
    expect([...defaultSections(checkReport(flat()))]).toEqual(['cover', 'plans', 'board', 'rooms', 'bom']);
    expect(defaultSections(checkReport(withError())).has('notes')).toBe(true);
  });

  it('prints the title sheet and the two general plans, in that order', () => {
    expect(titles(input(flat()))).toEqual(['Заглавен лист', 'План с трасетата', 'План с размери и височини']);
  });

  it('prints only the sections picked', () => {
    expect(titles(input(flat(), { sections: new Set<SectionId>(['plans']) }))).toEqual(['План с трасетата', 'План с размери и височини']);
    expect(titles(input(flat(), { sections: new Set<SectionId>(['cover']) }))).toEqual(['Заглавен лист']);
  });
});

describe('Пакет за изпълнение: листовете', () => {
  it('puts the drawings on A3 landscape and the title sheet on A4 portrait', () => {
    expect(packageSheets(input(flat())).map((s) => s.size)).toEqual(['A4', 'A3', 'A3']);
    const html = renderPackage(input(flat()));
    expect(html.match(/<section class="sheet a4/g)).toHaveLength(1);
    expect(html.match(/<section class="sheet a3/g)).toHaveLength(2);
  });

  it('has a title block on every sheet: Обект, Част, Чертеж, Мащаб, Лист N/M, Версия, Дата', () => {
    const blocks = renderPackage(input(flat())).split('<section').slice(1).map((s) => s.slice(s.indexOf('class="stamp"')));
    expect(blocks).toHaveLength(3);
    blocks.forEach((b, i) => {
      for (const t of ['Обект', 'Апартамент 48 м²', 'Част', 'Електро', 'Чертеж', 'Мащаб', 'Лист', `${i + 1}/3`, 'Версия', 'Версия „за оферта“', 'Дата', '01.12.2026']) expect(b).toContain(t);
    });
    expect(blocks[1]).toContain('План с трасетата');
    expect(blocks[1]).toContain('1:50');
  });

  it('draws a plan at М 1:50: 1 m is 20 mm on paper', () => {
    const [, routes] = packageSheets(input(flat()));
    expect(routes!.scale).toBe('1:50');
    // the drawing is the plan's extent plus 0,5 m around it: (4 + 1) × 20 mm by (3 + 1) × 20 mm
    expect(routes!.html).toMatch(/<svg[^>]* width="100mm" height="80mm"/);
  });

  it('goes to М 1:100 when the plan does not fit on A3 at 1:50, and the title block says so', () => {
    const P = flat();
    P.layout.walls.push({ id: 'w2', name: 'С2', x1: 0, y1: 0, x2: 17, y2: 0, th: 0.12, material: 'brick' });
    const [, routes] = packageSheets(input(P));
    expect(routes!.scale).toBe('1:100');
    expect(renderPackage(input(P))).toContain('<div class="v">1:100</div>');
  });

  it('draws the Cables in their colour, dashed on the ceiling and solid on the wall', () => {
    const [, routes] = packageSheets(input(flat()));
    const lines = [...routes!.html.matchAll(/<line\b([^>]*)\/>/g)].map((m) => m[1]!);
    expect(lines.some((l) => l.includes('stroke="#2f7fd9"') && !l.includes('stroke-dasharray'))).toBe(true);
    expect(lines.some((l) => l.includes('stroke="#d98a2b"') && l.includes('stroke-dasharray'))).toBe(true);
  });

  it('has a legend beside the plan with the line types and the Cables', () => {
    const [, routes] = packageSheets(input(flat()));
    for (const t of ['Кабел по стена', 'Кабел по таван', '3×2,5 мм²', '3×1,5 мм²', 'Табло', 'Рамка · гнездо', 'Лампа']) expect(routes!.html).toContain(t);
  });

  it('gives every kind of Рамка its own row in the legend, once', () => {
    const P = flat();
    P.devices.push(
      { id: 'k2', type: 'frame', name: 'К2', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) },
      { id: 's1', type: 'frame', name: 'Кл1', wallId: 'w1', t: 0.1, side: 1, z: 1, ...frameFromTemplate('switch2', null) },
    );
    const legend = packageSheets(input(P))[1]!.html.split('class="legend"')[1]!;
    expect(legend.match(/Рамка · [^<]*/g)).toEqual(['Рамка · гнездо', 'Рамка · ключ']);
  });

  it('dimensions the wall devices along their wall, from its start, and gives their heights', () => {
    const [, , dims] = packageSheets(input(flat()));
    const texts = [...dims!.html.matchAll(/<text\b[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
    // the panel at 1 m, the socket 2 m further, 1 m to the end of the 4 m wall
    expect(texts.filter((t) => t === '1,00')).toHaveLength(2);
    expect(texts).toContain('2,00');
    expect(texts).toContain('30 см');
    expect(texts).toContain('150 см');
  });
});

describe('Пакет за изпълнение: заглавният лист', () => {
  it('names the Project, the Версия and the date, and lists the sheets', () => {
    const [cover] = packageSheets(input(flat()));
    for (const t of ['Пакет за изпълнение', 'Апартамент 48 м²', 'Версия „за оферта“', '01.12.2026', 'План с трасетата', 'План с размери и височини']) expect(cover!.html).toContain(t);
  });

  it('names the Project a Вариант was made from', () => {
    const [cover] = packageSheets(input(flat(), { origin: 'Вариант на „Рила“ (Версия „за оферта“), 30.11.2026' }));
    expect(cover!.html).toContain('Вариант на „Рила“ (Версия „за оферта“), 30.11.2026');
    expect(packageSheets(input(flat()))[0]!.html).not.toContain('Вариант на');
  });

  it('gives the number of unresolved values, which are in yellow', () => {
    const html = packageSheets(input(flat(), { unresolved: 3 }))[0]!.html;
    expect(html).toMatch(/<span class="unresolved">3 стойности за уточняване<\/span>/);
    expect(packageSheets(input(flat(), { unresolved: 1 }))[0]!.html).toContain('1 стойност за уточняване');
    expect(packageSheets(input(flat()))[0]!.html).toContain('0 стойности за уточняване');
  });
});

describe('Пакет за изпълнение: Кабел в пода', () => {
  const routes = (S: Project) => packageSheets(input(S)).find((x) => x.title === 'План с трасетата')!.html;

  it('adds the dotted line „Кабел в пода“ to the legend and the note only when a Cable runs in the floor', () => {
    expect(routes(flat())).not.toContain('Кабел в пода');
    const S = flat();
    S.cables[0]!.points.splice(1, 2, { kind: 'wall', wallId: 'w1', t: 0.25, z: 0, side: 1 }, { kind: 'floor', x: 1, y: 0.21 }, { kind: 'floor', x: 3, y: 0.21 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0, side: 1 });
    const html = routes(S);
    expect(html).toContain('Кабел в пода');
    expect(html).toContain('stroke-dasharray="2 4"');
    expect(html).toContain('в пода с точки');
  });
});

describe('Пакет за изпълнение: чернова', () => {
  it('without unresolved Грешки is not a draft', () => {
    expect(renderPackage(input(flat()))).not.toContain('ЧЕРНОВА');
  });

  it('with an unresolved Грешка has the watermark and the banner on every sheet, and the section „Нерешени грешки“', () => {
    const inp = input(withError());
    const sheets = packageSheets(inp);
    expect(sheets.map((s) => s.title)).toEqual(['Заглавен лист', 'План с трасетата', 'План с размери и височини', 'Нерешени грешки']);
    expect(sheets.at(-1)!.size).toBe('A4');
    const html = renderPackage(inp);
    expect(html.match(/class="draft-mark">ЧЕРНОВА</g)).toHaveLength(4);
    expect(html.match(/class="draft-banner">ЧЕРНОВА: 1 нерешена грешка</g)).toHaveLength(4);
    const errors = sheets.at(-1)!.html;
    for (const t of ['Г1', 'Рамка К2', 'Л15', 'Устройство без Кабел', 'Логическа проверка']) expect(errors).toContain(t);
  });

  it('prints „Нерешени грешки“ even when the last section is not picked', () => {
    expect(titles(input(withError(), { sections: new Set<SectionId>(['cover']) }))).toEqual(['Заглавен лист', 'Нерешени грешки']);
  });

  it('counts the Грешки in the banner', () => {
    const P = withError();
    P.devices.push({ id: 'k3', type: 'frame', name: 'К3', wallId: 'w1', t: 0.6, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
    expect(renderPackage(input(P))).toContain('ЧЕРНОВА: 2 нерешени грешки');
  });

  it('an accepted Грешка does not make it a draft', () => {
    const P = withError();
    acceptDeviation(P, checkReport(P).errors[0]!, 'Ще се захрани по-късно.');
    expect(renderPackage(input(P))).not.toContain('ЧЕРНОВА');
    // the Приети отклонения are printed with the rest of the last section (#62); until then it is not picked for them
    expect(defaultSections(checkReport(P)).has('notes')).toBe(false);
  });

  it('marks the object of an unresolved Грешка on the plans', () => {
    const [, routes] = packageSheets(input(withError()));
    expect(routes!.html).toMatch(/<circle[^>]*stroke="#c62828"/);
  });
});

describe('Версията на заглавния лист', () => {
  const at = new Date(2026, 11, 1, 12, 5).toISOString();
  it('is named by its name', () => {
    expect(versionText({ id: 'v', kind: 'named', label: 'за оферта', rev: 3, createdAt: at })).toBe('Версия „за оферта“');
  });
  it('is „незапазено състояние от <дата час>“ when the system made it', () => {
    expect(versionText({ id: 'v', kind: 'auto', label: 'печат на Пакет за изпълнение', rev: 3, createdAt: at })).toBe('незапазено състояние от 01.12.2026 12:05');
  });
});
