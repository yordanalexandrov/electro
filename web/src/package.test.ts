import { describe, expect, it } from 'vitest';
import { emptyProject, type Circuit, type Project } from '@electro/shared';
import { circuitColour } from '@electro/shared/circuits.ts';
import { changeDevice, placeStrip } from '@electro/shared/devices.ts';
import { renderPlan } from '@electro/shared/planSvg.ts';
import { C } from './theme.ts';
import { frameFromTemplate } from '@electro/shared/frames.ts';
import { acceptDeviation, checkReport } from '@electro/shared/validate.ts';
import { defaultSections, packageSheets, PACKAGE_SECTIONS, renderPackage, versionText, printCircuits, type PackageInput, type SectionId } from './package.ts';

/**
 * A 4 m wall along the x axis with a panel (1 m) and a Рамка with a гнездо (3 m, 30 cm)
 * on it, a lamp on the ceiling, a wall Cable panel → Рамка in the belt over the floor and a ceiling Cable
 * panel → lamp, each on its Верига. The Стая is 4 m² by the layout, so its one гнездо is enough (Р4). Every Проверка passes.
 */
function flat(): Project {
  const P = emptyProject();
  P.name = 'Апартамент 48 м²';
  P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  P.layout.rooms.push({ id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0], [4, 0], [4, 3], [0, 3]], area: 4 });
  P.devices.push(
    { id: 't', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
    { id: 'k', type: 'frame', name: 'К1', wallId: 'w1', t: 0.75, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) },
    { id: 'l', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: null },
  );
  // главен прекъсвач Q0 with a SPD and a ДТЗ 30 mA, the автомати under it (В4, В5, В10)
  const at = (id: string, kind: 'main' | 'spd' | 'rcd' | 'mcb', parentId: string | null) => ({ id, panelId: 't', parentId, kind, name: id, In: kind === 'mcb' ? 16 : 40, curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 });
  P.breakers.push(at('Q0', 'main', null), at('F9', 'spd', 'Q0'), at('F1', 'rcd', 'Q0'), at('Q1', 'mcb', 'F1'), at('Q2', 'mcb', 'F1'));
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null }, { id: 'V2', breakerId: 'Q2', name: 'Осветление', kc: null });
  P.cables.push(
    // down from the panel, along the belt over the floor and up to the Рамка (Т1, Т2)
    { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#2f7fd9', circuitId: 'V1', points: [{ kind: 'device', deviceId: 't' }, { kind: 'wall', wallId: 'w1', t: 0.25, z: 0.2, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.2, side: 1 }, { kind: 'device', deviceId: 'k' }] },
    { id: 'c2', name: 'Каб2', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#d98a2b', circuitId: 'V2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'ceiling', x: 1, y: 1.5 }, { kind: 'device', deviceId: 'l' }] },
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
  return { S, checks: checkReport(S), sections: defaultSections(S, checkReport(S)), version: 'Версия „за оферта“', date: '01.12.2026', unresolved: 0, ...over };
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
    expect([...defaultSections(flat(), checkReport(flat()))]).toEqual(['cover', 'plans', 'board', 'rooms', 'bom']);
    expect(defaultSections(withError(), checkReport(withError())).has('notes')).toBe(true);
  });

  it('prints the title sheet, the two general plans, the section „Табло“, a sheet per Стая and the сметка, in that order', () => {
    expect(titles(input(flat()))).toEqual(['Заглавен лист', 'План с трасетата', 'План с размери и височини', 'Еднолинейна схема Т1', 'Изглед отпред Т1', 'Легенда Т1', 'Стая Хол', 'Количествена сметка']);
  });

  it('prints only the sections picked', () => {
    expect(titles(input(flat(), { sections: new Set<SectionId>(['plans']) }))).toEqual(['План с трасетата', 'План с размери и височини']);
    expect(titles(input(flat(), { sections: new Set<SectionId>(['cover']) }))).toEqual(['Заглавен лист']);
  });
});

describe('Пакет за изпълнение: листовете', () => {
  it('puts the drawings on A3 landscape and the title sheet on A4 portrait', () => {
    // the legend of the Табло is a table: A4
    expect(packageSheets(input(flat())).map((s) => s.size)).toEqual(['A4', 'A3', 'A3', 'A3', 'A3', 'A4', 'A3', 'A4']);
    const html = renderPackage(input(flat()));
    expect(html.match(/<section class="sheet a4/g)).toHaveLength(3);
    expect(html.match(/<section class="sheet a3/g)).toHaveLength(5);
  });

  it('has a title block on every sheet: Обект, Част, Чертеж, Мащаб, Лист N/M, Версия, Дата', () => {
    const blocks = renderPackage(input(flat())).split('<section').slice(1).map((s) => s.slice(s.indexOf('class="stamp"')));
    expect(blocks).toHaveLength(8);
    blocks.forEach((b, i) => {
      for (const t of ['Обект', 'Апартамент 48 м²', 'Част', 'Електро', 'Чертеж', 'Мащаб', 'Лист', `${i + 1}/8`, 'Версия', 'Версия „за оферта“', 'Дата', '01.12.2026']) expect(b).toContain(t);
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

  it('without Вериги draws the Cables in their colour, dashed on the ceiling and solid on the wall', () => {
    const [, routes] = packageSheets(input(unwired(flat())));
    const lines = [...routes!.html.matchAll(/<line\b([^>]*)\/>/g)].map((m) => m[1]!);
    expect(lines.some((l) => l.includes('stroke="#2f7fd9"') && !l.includes('stroke-dasharray'))).toBe(true);
    expect(lines.some((l) => l.includes('stroke="#d98a2b"') && l.includes('stroke-dasharray'))).toBe(true);
  });

  it('has a legend beside the plan with the line types and the Cables', () => {
    const [, routes] = packageSheets(input(flat()));
    for (const t of ['Кабел по стена', 'Кабел по таван', '3×2,5 mm²', '3×1,5 mm²', 'Табло', 'Рамка · гнездо', 'Пендел']) expect(routes!.html).toContain(t);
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

  it('names the LAN of a Рамка in the legend', () => {
    const P = flat();
    P.devices.push({ id: 'k2', type: 'frame', name: 'К2', wallId: 'w1', t: 0.5, side: 1, z: 0.3, ...frameFromTemplate('socket2', null), slots: 3 });
    const d = P.devices.at(-1)!; if (d.type === 'frame') d.modules.push({ kind: 'lan', size: 1 });
    expect(packageSheets(input(P))[1]!.html.split('class="legend"')[1]).toContain('Рамка · 2 гнезда + LAN');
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
    expect(sheets.map((s) => s.title)).toEqual(['Заглавен лист', 'План с трасетата', 'План с размери и височини', 'Еднолинейна схема Т1', 'Изглед отпред Т1', 'Легенда Т1', 'Стая Хол', 'Количествена сметка', 'Нерешени грешки']);
    expect(sheets.at(-1)!.size).toBe('A4');
    const html = renderPackage(inp);
    expect(html.match(/class="draft-mark">ЧЕРНОВА</g)).toHaveLength(9);
    expect(html.match(/class="draft-banner">ЧЕРНОВА: 1 нерешена грешка</g)).toHaveLength(9);
    const errors = sheets.at(-1)!.html;
    for (const t of ['Е1', 'Рамка К2', 'Л15', 'Устройство без Кабел', 'Логическа проверка']) expect(errors).toContain(t);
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
    // it is printed in the last section, among the Приети отклонения
    expect(defaultSections(P, checkReport(P)).has('notes')).toBe(true);
  });

  it('marks the object of an unresolved Грешка on the plans', () => {
    const [, routes] = packageSheets(input(withError()));
    expect(routes!.html).toMatch(/<circle[^>]*stroke="#c62828"/);
  });
});

/** The flat closed into a 4 × 3 m Стая „Хол“ by three more walls. */
function closed(): Project {
  const P = flat();
  P.layout.walls.push(
    { id: 'w2', name: 'С2', x1: 4, y1: 0, x2: 4, y2: 3, th: 0.12, material: 'brick' },
    { id: 'w3', name: 'С3', x1: 4, y1: 3, x2: 0, y2: 3, th: 0.12, material: 'brick' },
    { id: 'w4', name: 'С4', x1: 0, y1: 3, x2: 0, y2: 0, th: 0.12, material: 'brick' },
  );
  return P;
}
const only = (...ids: SectionId[]) => new Set<SectionId>(ids);
/** The unfolded walls on a sheet per Стая, each from its caption on. */
const elevations = (html: string) => html.split('class="elev"').slice(1);

describe('Пакет за изпълнение: листове по Стаи', () => {
  it('prints one A3 sheet per Стая, after the general plans', () => {
    const P = closed();
    // a Стая „друга“ asks no гнезда (Р4)
    P.layout.rooms.push({ id: 'r2', name: '', kind: 'other', bonding: false, pts: [[0, 3], [4, 3], [4, 5], [0, 5]] });
    const sheets = packageSheets(input(P, { sections: only('plans', 'rooms') }));
    expect(sheets.map((s) => s.title)).toEqual(['План с трасетата', 'План с размери и височини', 'Стая Хол', 'Стая 2']);
    expect(sheets.slice(2).map((s) => s.size)).toEqual(['A3', 'A3']);
  });

  it('draws the plan of the Стая and its four walls unfolded at М 1:50, with the belts', () => {
    const [sheet] = packageSheets(input(closed(), { sections: only('rooms') }));
    expect(sheet!.scale).toBe('1:50');
    expect(sheet!.html).toContain('class="room-plan"');
    const elevs = elevations(sheet!.html);
    expect(elevs.map((e) => e.match(/<b>([^<]*)<\/b>/)![1])).toEqual(['С1 · 4,00 м', 'С2 · 3,00 м', 'С3 · 4,00 м', 'С4 · 3,00 м']);
    // 4 m long and 2,6 m high at 1:50: 80 by 52 mm on paper, and 4 mm under the floor for the labels
    expect(elevs[0]).toMatch(/<svg[^>]* width="80mm" height="56mm"/);
    expect(elevs[0]).toContain('class="belt"');
    // the Рамка on С1 at 30 cm, the panel at 150 cm; nothing on С2
    for (const t of ['К1', '30 см', 'Т1', '150 см']) expect(elevs[0]).toContain(t);
    expect(elevs[1]).not.toContain('К1');
  });

  it('shows on the unfolded walls the Колони and Греди that stand at them, with their Отвори', () => {
    const P = closed();
    // a Колона close up to С1 inside the Стая, a Греда along С3 with an Отвор
    P.columns.push({ id: 'k9', name: 'КЛ1', x: 2, y: 0.21, w: 0.3, d: 0.3, a: 0 });
    P.beams.push({ id: 'b9', name: 'Г1', x1: 0, y1: 2.815, x2: 4, y2: 2.815, w: 0.25, off: 0, depth: 0.35 });
    P.holes.push({ id: 'o9', name: 'О1', host: 'beam', hostId: 'b9', t: 0.5, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    const elevs = elevations(packageSheets(input(P, { sections: only('rooms') }))[0]!.html);
    expect(elevs[0]).toContain('data-k="k9"');
    expect(elevs[2]).toContain('data-k="b9"');
    expect(elevs[2]).toContain('О1');
    // the Греда ends in С2: its section shows at the corner, the Колона does not
    expect(elevs[1]).toContain('data-k="b9"');
    expect(elevs[1]).not.toContain('data-k="k9"');
  });

  it('unfolds only the stretch of a long wall along the Стая', () => {
    const P = closed();
    // С1 goes on past the Стая to 8 m
    P.layout.walls[0]!.x2 = 8;
    for (const d of P.devices) if (d.wallId === 'w1') d.t = d.t! / 2;
    for (const c of P.cables) for (const p of c.points) if (p.kind === 'wall') p.t /= 2;
    const [sheet] = packageSheets(input(P, { sections: only('rooms') }));
    const c1 = elevations(sheet!.html)[0]!;
    expect(c1).toContain('С1 · 4,00 м');
    expect(c1).toMatch(/<svg[^>]* width="80mm" height="56mm"/);
  });

  it('shows a wall from inside the Стая, whichever way it was drawn', () => {
    const P = closed();
    // С1 drawn from right to left: its devices now face away from the Стая unless turned
    const w = P.layout.walls[0]!;
    Object.assign(w, { x1: 4, x2: 0 });
    for (const d of P.devices) if (d.wallId === 'w1') { d.t = 1 - d.t!; d.side = -1; }
    for (const c of P.cables) for (const p of c.points) if (p.kind === 'wall') { p.t = 1 - p.t; p.side = -1; }
    const c1 = elevations(packageSheets(input(P, { sections: only('rooms') }))[0]!.html)[0]!;
    // seen through the wall, a device is faint
    expect(c1).toContain('К1');
    expect(c1).not.toContain('opacity="0.4"');
  });

  it('gives a Пендел and a Луна a row each in the legend, with another symbol, and names them in the tables', () => {
    const P = closed();
    P.devices.push({ id: 'l2', type: 'light', kind: 'downlight', name: 'Л2', wallId: null, x: 3, y: 1.5, z: null, power: 7, ip: 'IP20', group: null });
    P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], h: 2.4, insulation: false });
    const html = packageSheets(input(P, { sections: only('plans') })).map((s) => s.html).find((h) => h.includes('class="legend"'))!;
    const symbol = (label: string) => new RegExp(`<div class="legend-row">(<svg.*?</svg>)<span>${label}</span>`, 's').exec(html)?.[1];
    expect(symbol('Пендел')).toBeTruthy();
    expect(symbol('Луна')).toBeTruthy();
    expect(symbol('Луна')).not.toBe(symbol('Пендел'));
    const table = packageSheets(input(P, { sections: only('rooms') }))[0]!.html.split('class="devices"')[1]!.split('</table>')[0]!;
    expect(table).toMatch(/Л2<\/td><td>Луна<\/td><td>таван<\/td>/);
    expect(table).not.toContain('<td>под</td>');
  });

  it('lists the devices of the Стая with their place, height and Cables', () => {
    const P = closed();
    P.layout.rooms.push({ id: 'r2', name: 'Баня', kind: 'bathroom', bonding: false, pts: [[0, 3], [4, 3], [4, 5], [0, 5]] });
    P.devices.push({ id: 'l2', type: 'light', kind: 'pendant', name: 'Л2', wallId: null, x: 2, y: 4, z: null, power: 15, ip: 'IP20', group: null });
    const [hol, banya] = packageSheets(input(P, { sections: only('rooms') }));
    const table = hol!.html.split('class="devices"')[1]!;
    for (const t of ['Т1', 'Табло', 'К1', 'Рамка · гнездо', 'Л1', 'Пендел', 'стена С1', 'таван', '30 см', '150 см', 'Каб1', 'Каб2']) expect(table).toContain(t);
    expect(table).not.toContain('Л2');
    expect(banya!.title).toBe('Стая Баня');
    expect(banya!.html.split('class="devices"')[1]).toContain('Л2');
  });

  it('lists a device under an Окачен таван as on the ceiling, not on the floor', () => {
    const P = closed();
    P.ceilings.push({ id: 'ot1', name: 'ОТ1', pts: [[0, 0], [4, 0], [4, 3], [0, 3]], h: 2.5, insulation: false });
    const table = packageSheets(input(P, { sections: only('rooms') }))[0]!.html.split('class="devices"')[1]!;
    expect(table).toContain('<td>Л1</td><td>Пендел</td><td>таван</td><td>таван</td>');
    expect(table).not.toContain('<td>под</td>');
  });

  it('keeps the walls at М 1:50 when only the plan of a large Стая has to go to 1:100', () => {
    const P = closed();
    // 7 × 3 m: the plan with its margin is 160 mm wide at 1:50, more than its space
    for (const w of P.layout.walls) for (const k of ['x1', 'x2'] as const) if (w[k] === 4) w[k] = 7;
    P.layout.rooms[0]!.pts = [[0, 0], [7, 0], [7, 3], [0, 3]];
    const [sheet] = packageSheets(input(P, { sections: only('rooms') }));
    expect(sheet!.scale).toBe('1:50, план 1:100');
    expect(elevations(sheet!.html)[0]).toMatch(/<svg[^>]* width="140mm" height="56mm"/);
  });

  it('prints no sheets per Стая when the section is not picked', () => {
    expect(titles(input(closed(), { sections: only('plans') }))).not.toContain('Стая Хол');
  });
});

/**
 * The Вериги of `P` (the flat or the closed one) made plain to check: Q1 (B16) under a ДТЗ 40 A / 30 mA
 * in green with Kс 1, so I_B of the гнездо is 300 W / 230 V = 1,3 A; Q2 (B10) without a ДТЗ in purple
 * with Kс 1, so I_B of the lamp is 15 W / 230 V = 0,07 A.
 */
function wired(P: Project): Project {
  const q1 = P.breakers.find((b) => b.id === 'Q1')!, q2 = P.breakers.find((b) => b.id === 'Q2')!;
  // the flat has the ДТЗ F1 40 A / 30 mA over both автомати already
  q1.parentId = 'F1';
  q2.parentId = 'Q0'; q2.In = 10;
  const [v1, v2] = P.circuits as [Circuit, Circuit];
  Object.assign(v1, { kc: 1, color: '#00aa00' });
  Object.assign(v2, { kc: 1, color: '#aa00aa' });
  return P;
}
/** The stroke colours of the lines and polylines in `html`. */
const strokes = (html: string) => new Set([...html.matchAll(/<(?:line|polyline)\b[^>]*stroke="(#[0-9a-f]{6})"/g)].map((m) => m[1]));
/** `P` without Вериги: its Cables on none. */
function unwired(P: Project): Project {
  P.circuits = []; P.breakers = [];
  for (const c of P.cables) c.circuitId = null;
  return P;
}

describe('Пакет за изпълнение: Веригите от модела', () => {
  it('reads each Верига with its номер and name, colour, Апарат, ДТЗ, I_B, I_n and Cables', () => {
    const P = wired(flat());
    expect(printCircuits(P, checkReport(P))).toEqual([
      { id: 'V1', name: 'Q1 Контакти', colour: '#00aa00', breaker: 'Q1 · автомат B16', rcd: 'F1 · ДТЗ 40 A / 30 mA A', protection: expect.objectContaining({ text: '1,3 A ≤ 16 A ≤ 23 A', verdict: 'ok' }), noCables: false, cableIds: ['c1'] },
      { id: 'V2', name: 'Q2 Осветление', colour: '#aa00aa', breaker: 'Q2 · автомат B10', rcd: null, protection: expect.objectContaining({ text: '0,07 A ≤ 10 A ≤ 16,5 A', verdict: 'ok' }), noCables: false, cableIds: ['c2'] },
    ]);
  });

  it('names the Табло of a ДТЗ in another one, above a подтабло', () => {
    const P = wired(flat());
    P.devices.push({ id: 't2', type: 'panel', name: 'Т2', wallId: null, x: 1, y: 1, z: null, feed: 'V1' });
    P.breakers.push({ id: 'Q7', panelId: 't2', parentId: null, kind: 'mcb', name: 'Q7', In: 10, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 });
    P.circuits.push({ id: 'V7', breakerId: 'Q7', name: 'Склад', kc: null });
    expect(printCircuits(P, checkReport(P)).find((v) => v.id === 'V7')!.rcd).toBe('F1 · ДТЗ 40 A / 30 mA A, в Табло Т1');
    expect(printCircuits(P, checkReport(P)).find((v) => v.id === 'V1')!.rcd).toBe('F1 · ДТЗ 40 A / 30 mA A');
  });

  it('gives a Верига without a kept colour the same one as the Plan does', () => {
    const P = flat();
    const [v1] = printCircuits(P, checkReport(P));
    expect(v1!.colour).toBe(circuitColour(P, P.circuits[0]!));
  });

  it('has none without Вериги', () => {
    const P = unwired(flat());
    expect(printCircuits(P, checkReport(P))).toEqual([]);
  });
});

describe('Пакет за изпълнение: листове по Вериги', () => {
  it('is in the dialog, not picked by default, and prints one A3 sheet per Верига after the sheets per Стая', () => {
    expect(PACKAGE_SECTIONS.find((s) => s.id === 'circuits')!.ready).toBe(true);
    expect(defaultSections(flat(), checkReport(flat())).has('circuits')).toBe(false);
    const sheets = packageSheets(input(wired(flat()), { sections: only('rooms', 'circuits') }));
    expect(sheets.map((s) => s.title)).toEqual(['Стая Хол', 'Верига Q1 Контакти', 'Верига Q2 Осветление']);
    expect(sheets.map((s) => s.size)).toEqual(['A3', 'A3', 'A3']);
    expect(sheets[1]!.scale).toBe('1:50');
  });

  it('prints nothing while the Project has no Вериги', () => {
    // a Cable on no Верига is a Грешка: only „Нерешени грешки“ is printed
    expect(titles(input(unwired(flat()), { sections: only('circuits') }))).toEqual(['Нерешени грешки']);
  });

  it('draws the plan with only its Верига', () => {
    const [v1, v2] = packageSheets(input(wired(flat()), { sections: only('circuits') }));
    expect(strokes(v1!.html).has('#00aa00')).toBe(true);
    expect(strokes(v1!.html).has('#aa00aa')).toBe(false);
    expect(v1!.html).toContain('>К1<');
    expect(v1!.html).not.toContain('>Л1<');
    expect(strokes(v2!.html).has('#00aa00')).toBe(false);
  });

  it('gives the Апарат, the ДТЗ and I_B ≤ I_n ≤ I_Z, with I_Z by the worst Участък', () => {
    const [v1, v2] = packageSheets(input(wired(flat()), { sections: only('circuits') }));
    for (const t of ['Q1 · автомат B16', 'F1 · ДТЗ 40 A / 30 mA', '1,3 A ≤ 16 A ≤ 23 A', '✓']) expect(v1!.html).toContain(t);
    expect(v2!.html).toContain('<dt>ДТЗ</dt><dd>няма</dd>');
    expect(v2!.html).toContain('0,07 A ≤ 10 A');
  });

  it('marks I_B ≤ I_n when it does not hold', () => {
    const P = wired(flat());
    P.breakers.find((b) => b.id === 'Q1')!.In = 1;
    const [v1] = packageSheets(input(P, { sections: only('circuits') }));
    expect(v1!.html).toContain('1,3 A ≤ 1 A');
    expect(v1!.html).toContain('class="bad"');
  });

  it('lists its devices and its Cables with their lengths', () => {
    const [v1] = packageSheets(input(wired(flat()), { sections: only('circuits') }));
    // Каб1: 1,30 m down from the panel, 2,00 m along the belt, 0,10 m up to the Рамка
    for (const t of ['Т1', 'К1', 'Каб1', '3×2,5 mm²', '3,40 м']) expect(v1!.html).toContain(t);
    expect(v1!.html).not.toContain('Каб2');
  });
});

describe('Пакет за изпълнение: цветът на Веригата', () => {
  it('is the same on the general plans, the sheets per Стая and the sheets per Верига', () => {
    const sheets = packageSheets(input(wired(closed()), { sections: only('plans', 'rooms', 'circuits') }));
    expect(sheets.map((s) => s.title)).toEqual(['План с трасетата', 'План с размери и височини', 'Стая Хол', 'Верига Q1 Контакти', 'Верига Q2 Осветление']);
    for (const s of sheets.filter((x) => x.title !== 'Верига Q2 Осветление')) {
      expect(strokes(s.html).has('#00aa00')).toBe(true);
      // the colour of the Cable gives way to that of its Верига
      expect(strokes(s.html).has('#2f7fd9')).toBe(false);
    }
  });

  it('is the one the Plan on the screen draws „по Верига“', () => {
    const P = wired(closed());
    const screen = renderPlan({ S: P, view: { s: 50, ox: 0, oy: 0 }, W: 400, H: 300, colors: C, sel: null, draft: null, snap: null, showGrid: false, showLabels: false, byFinger: true, draftColor: '', colorBy: 'circuit' });
    const [routes] = packageSheets(input(P, { sections: only('plans') }));
    expect(strokes(screen)).toEqual(new Set(['#00aa00', '#aa00aa']));
    expect(strokes(routes!.html).has('#aa00aa')).toBe(true);
  });

  it('names the Вериги by colour in the legend and the Верига of each device on the sheet per Стая', () => {
    const [routes, , hol] = packageSheets(input(wired(closed()), { sections: only('plans', 'rooms') }));
    expect(routes!.html).toContain('Цветът е на Веригата');
    for (const t of ['Q1 Контакти', 'Q2 Осветление']) expect(routes!.html.split('class="legend"')[1]).toContain(t);
    const table = hol!.html.split('class="devices"')[1]!;
    expect(table).toContain('<th>Верига</th>');
    expect(table).toContain('Q1 Контакти');
  });

  it('is the colour of the Cable while there are no Вериги', () => {
    const [routes, , hol] = packageSheets(input(unwired(closed()), { sections: only('plans', 'rooms') }));
    expect(routes!.html).toContain('Цветът е на Кабела');
    expect(strokes(hol!.html).has('#2f7fd9')).toBe(true);
    expect(hol!.html).not.toContain('<th>Верига</th>');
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

/** The flat with С1 on to 8 m and a second Стая „Кухня“ beside the Хол, with a Рамка К5 in it on a Кабел from the panel on Q1. */
function twoRooms(): Project {
  const P = flat();
  P.layout.walls[0]!.x2 = 8;
  for (const d of P.devices) if (d.wallId === 'w1') d.t = d.t! / 2;
  for (const c of P.cables) for (const p of c.points) if (p.kind === 'wall') p.t /= 2;
  P.layout.rooms.push({ id: 'r2', name: 'Кухня', kind: 'kitchen', bonding: false, pts: [[4, 0], [8, 0], [8, 3], [4, 3]], area: 4 });
  P.devices.push({ id: 'k5', type: 'frame', name: 'К5', wallId: 'w1', t: 6 / 8, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
  P.cables.push({ id: 'c5', name: 'Каб5', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#2f7fd9', circuitId: 'V1', points: [{ kind: 'device', deviceId: 't' }, { kind: 'wall', wallId: 'w1', t: 0.125, z: 0.2, side: 1 }, { kind: 'wall', wallId: 'w1', t: 0.75, z: 0.2, side: 1 }, { kind: 'device', deviceId: 'k5' }] });
  return P;
}
/** The rows of the tables in `html`, each as the text of its cells. */
const tableRows = (html: string) => [...html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gs)]
  .map((m) => [...m[1]!.matchAll(/<t[dh]\b[^>]*>(.*?)<\/t[dh]>/gs)].map((c) => c[1]!.replace(/<[^>]*>/g, '').trim()));

describe('Пакет за изпълнение: Количествена сметка', () => {
  it('is in the dialog, picked by default, and prints on A4 after the sheets per Верига', () => {
    expect(PACKAGE_SECTIONS.find((s) => s.id === 'bom')!.ready).toBe(true);
    const sheets = packageSheets(input(wired(flat()), { sections: only('circuits', 'bom') }));
    expect(sheets.map((s) => s.title)).toEqual(['Верига Q1 Контакти', 'Верига Q2 Осветление', 'Количествена сметка']);
    expect(sheets.at(-1)!.size).toBe('A4');
  });

  it('по Стаи is a matrix: a row per Позиция, a column per Стая and Общо, and where the quantity comes from', () => {
    const [sheet] = packageSheets(input(twoRooms(), { sections: only('bom') }));
    const rows = tableRows(sheet!.html);
    expect(rows[0]).toEqual(['Позиция', 'Мярка', 'Хол', 'Кухня', 'Без Стая', 'Общо', 'Откъде идва количеството']);
    const cable = rows.find((r) => r[0] === 'Кабел СВТ 3×2,5 mm²')!;
    // Каб1 to К1 in the Хол: (1,3 + 2 + 0,1 + 0,5 + 0,3) × 1,1 = 4,62 → 4,7 m; Каб5 to К5 in the Кухня: (1,3 + 5 + 0,1 + 0,8) × 1,1 = 7,92 → 8 m;
    // по Стаи the parts to 0,1 m, the Позиция up to a whole metre: 12,7 → 13 m
    expect(cable.slice(1, 6)).toEqual(['м', '4,7', '8', '—', '13']);
    expect(cable[6]).toContain('Каб1');
    // the Апарати and the Табло have no Стая
    const mcb = rows.find((r) => r[0]!.startsWith('Автомат'))!;
    expect(mcb.slice(1, 6)).toEqual(['бр.', '—', '—', '2', '2']);
  });

  it('по Вериги and обща are tables per group, as the panel „Сметка“ has them, picked at the print', () => {
    const [byCircuit] = packageSheets(input(twoRooms(), { sections: only('bom'), bom: 'circuit' }));
    expect(byCircuit!.html).toContain('Q1 Контакти');
    expect(byCircuit!.html).toContain('Табло Т1');
    const [total] = packageSheets(input(twoRooms(), { sections: only('bom'), bom: 'total' }));
    const rows = tableRows(total!.html);
    expect(rows[0]).toEqual(['Позиция', 'Количество', 'Мярка', 'Откъде идва количеството']);
    expect(rows.find((r) => r[0] === 'Кабел СВТ 3×2,5 mm²')!.slice(1, 3)).toEqual(['13', 'м']);
  });

  it('has the ЛЕД лента, its Профил and its Драйвер, with „Място на драйвера“ where the quantity comes from', () => {
    const P = flat();
    changeDevice(placeStrip(P, [[1, 1], [3, 1]])!, { driverPlace: 'в шкафа' });
    for (const by of ['room', 'circuit', 'total'] as const) {
      const rows = packageSheets(input(P, { sections: only('bom'), bom: by })).flatMap((s) => tableRows(s.html)), row = (name: string) => rows.find((r) => r[0] === name)!;
      expect(row('ЛЕД лента 24 V, 10 W/m')).toContain('2');
      expect(row('Профил за ЛЕД лента, открит')).toContain('2');
      expect(row('Драйвер 24 V, 30 W').at(-1)).toContain('ЛЕД1 1 бр., място: в шкафа');
    }
  });

  it('ends with the list „Консуматори“, for information', () => {
    const [sheet] = packageSheets(input(flat(), { sections: only('bom') }));
    expect(sheet!.html).toContain('Консуматори');
    expect(sheet!.html).toContain('Пендел Л1');
  });

  it('goes on to the next sheet when it does not fit on one, with the head of the table on each', () => {
    const P = twoRooms();
    for (let i = 0; i < 60; i++) P.cables.push({ ...P.cables[0]!, id: `x${i}`, name: `Х${i}`, cores: 3 + (i % 3), section: [1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240, 300, 400, 500, 630, 800][i % 20]! });
    const sheets = packageSheets(input(P, { sections: only('bom'), bom: 'total' })).filter((s) => s.title.startsWith('Количествена сметка'));
    expect(sheets.length).toBeGreaterThan(1);
    expect(sheets[1]!.title).toBe(`Количествена сметка (2/${sheets.length})`);
    for (const s of sheets.slice(0, -1)) expect(s.html).toContain('<th>Откъде идва количеството</th>');
  });

  it('a Позиция that hangs on a Нерешена стойност is a yellow row „за уточняване“', () => {
    const P = twoRooms();
    P.cables[0]!.unresolved = { section: { options: [2.5, 4], note: '' } };
    const [sheet] = packageSheets(input(P, { sections: only('bom'), bom: 'total' }));
    expect(sheet!.html).toMatch(/<tr class="ures-line"><td>Кабел СВТ 3×2,5 \/ 3×4 mm²<div class="small">за уточняване/);
  });
});

/** The flat with a Греда Г1 across the Хол and in it a разрешен Отвор О9, agreed with the конструктор. */
function withPermittedHole(): Project {
  const P = flat();
  P.beams.push({ id: 'b9', name: 'Г1', x1: 2, y1: 0, x2: 2, y2: 3, w: 0.25, off: 0, depth: 0.35 });
  P.holes.push({ id: 'o9', name: 'О9', host: 'beam', hostId: 'b9', t: 0.5, z: 2.4, dia: 0.05, status: 'permitted', reason: 'Съгласувано с конструктора.' });
  return P;
}
/** The texts of the badges of the marks on a drawing: „Е1“, „Н1“. */
const badges = (html: string) => [...html.matchAll(/<g data-badge="[^"]*">.*?<text[^>]*>([^<]*)<\/text><\/g>/g)].map((m) => m[1]);
const notesSheet = (S: Project, over: Partial<PackageInput> = {}) => packageSheets(input(S, { sections: only('notes'), ...over }));

describe('Пакет за изпълнение: отклонения, нерешени грешки и стойности за уточняване', () => {
  it('lists each Прието отклонение with its number, object, rule, source and reason', () => {
    const P = withError();
    acceptDeviation(P, checkReport(P).errors[0]!, 'Ще се захрани по-късно.');
    const [sheet] = notesSheet(P);
    expect(sheet!.title).toBe('Отклонения от нормите');
    expect(sheet!.size).toBe('A4');
    const row = tableRows(sheet!.html).find((r) => r[0] === 'Н1')!;
    expect(row).toEqual(['Н1', 'Рамка К2', 'Л15 · Устройство без Кабел', 'Логическа проверка', 'Ще се захрани по-късно.']);
  });

  it('lists an accepted Предупреждение too, with or without a reason', () => {
    const P = flat();
    const w = checkReport(P).warnings[0]!;
    acceptDeviation(P, w, '');
    const rows = tableRows(notesSheet(P)[0]!.html);
    expect(rows.find((r) => r[0] === 'Н1')!.slice(1, 3)).toEqual([w.name, `${w.check.id} · ${w.check.title}`]);
  });

  it('lists a разрешен Отвор once, as an agreed Пробив, and not an existing one', () => {
    const P = withPermittedHole();
    P.holes.push({ id: 'o8', name: 'О8', host: 'beam', hostId: 'b9', t: 0.2, z: 2.4, dia: 0.05, status: 'existing', reason: '' });
    const rows = tableRows(notesSheet(P)[0]!.html).filter((r) => /^Н\d/.test(r[0]!));
    expect(rows).toHaveLength(1);
    expect(rows[0]![1]).toBe('Разрешен Отвор О9 Ø50 mm в Греда Г1');
    expect(rows[0]![2]).toBe('К1 · Пробив през Греда или Колона извън Отвор');
    expect(rows[0]![4]).toBe('Съгласувано с конструктора.');
  });

  it('lists the Нерешени стойности with their possibilities and note', () => {
    const P = flat();
    P.breakers.find((b) => b.id === 'Q1')!.unresolved = { In: { options: [10, 16], note: 'според фурната' } };
    const [sheet] = notesSheet(P);
    expect(sheet!.title).toBe('Стойности за уточняване');
    const row = tableRows(sheet!.html)[1]!;
    expect(row[0]).toBe('Апарат Q1');
    expect(row.join(' ')).toContain('B10');
    expect(row.join(' ')).toContain('според фурната');
  });

  it('puts the Отклонения, the нерешени Грешки and the стойности за уточняване under the name of the section', () => {
    const P = withError();
    acceptDeviation(P, checkReport(P).warnings[0]!, '');
    P.breakers.find((b) => b.id === 'Q1')!.unresolved = { In: { options: [10, 16], note: '' } };
    const [sheet] = notesSheet(P);
    expect(sheet!.title).toBe('Отклонения, нерешени грешки и стойности за уточняване');
    const caps = [...sheet!.html.matchAll(/<h3>([^<]*)<\/h3>/g)].map((m) => m[1]);
    expect(caps).toEqual(['Отклонения от нормите', 'Нерешени грешки', 'Стойности за уточняване']);
  });

  it('is printed only when there is something in it, and picked by default only then', () => {
    expect(notesSheet(flat())).toEqual([]);
    expect(defaultSections(flat(), checkReport(flat())).has('notes')).toBe(false);
    const P = withPermittedHole();
    expect(defaultSections(P, checkReport(P)).has('notes')).toBe(true);
  });

  it('numbers the marks on the drawings as in its tables: Н1 for a Прието отклонение, Е1 for a нерешена Грешка', () => {
    const P = withError();
    P.devices.push({ id: 'k3', type: 'frame', name: 'К3', wallId: 'w1', t: 0.6, side: 1, z: 0.3, ...frameFromTemplate('socket1', null) });
    acceptDeviation(P, checkReport(P).errors[0]!, 'По-късно.');
    const [routes] = packageSheets(input(P, { sections: only('plans', 'notes') }));
    expect(badges(routes!.html).sort()).toEqual(['Е1', 'Н1']);
    expect(routes!.html).toContain('Прието отклонение');
    const [hol] = packageSheets(input(P, { sections: only('rooms', 'notes') }));
    expect(badges(hol!.html)).toContain('Н1');
  });

  it('writes the numbers on the Изглед отпред too, by the Апарат', () => {
    const P = flat();
    // a ДТЗ тип AC (В6), accepted
    P.breakers.find((b) => b.id === 'F1')!.rcdType = 'AC';
    const r = checkReport(P), row = [...r.errors, ...r.warnings].find((x) => x.check.id === 'В6')!;
    acceptDeviation(P, row, 'Сменя се при доставка.');
    const front = (sections: SectionId[]) => packageSheets(input(P, { sections: only(...sections) })).find((s) => s.title === 'Изглед отпред Т1')!.html;
    expect([...front(['board', 'notes']).matchAll(/data-mark-no="">\s*([^<]*)</g)].map((m) => m[1])).toEqual(['Н1']);
    expect(front(['board'])).not.toContain('data-mark-no');
  });

  it('marks a разрешен Отвор on the plans with its number', () => {
    const [routes] = packageSheets(input(withPermittedHole(), { sections: only('plans', 'notes') }));
    expect(badges(routes!.html)).toEqual(['Н1']);
  });

  it('leaves the Приети отклонения off the drawings when the section is not printed', () => {
    const P = withError();
    acceptDeviation(P, checkReport(P).errors[0]!, 'По-късно.');
    const [routes] = packageSheets(input(P, { sections: only('plans') }));
    expect(badges(routes!.html)).toEqual([]);
  });
});
