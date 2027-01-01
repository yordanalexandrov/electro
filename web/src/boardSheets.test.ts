import { describe, expect, it } from 'vitest';
import { emptyProject, type Breaker, type Project } from '@electro/shared';
import { checkReport } from '@electro/shared/validate.ts';
import { packageSheets, renderPackage, type PackageInput, type SectionId, type Sheet } from './package.ts';

type Kind = Breaker['kind'];
const ap = (id: string, kind: Kind, parentId: string | null, panelId = 't', over: Partial<Breaker> = {}): Breaker => ({
  id, panelId, parentId, kind, name: id, In: kind === 'mcb' || kind === 'rcbo' ? 16 : 40, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N',
  width: kind === 'rcd' || kind === 'main' ? 2 : 1, ...over,
});

/**
 * A Табло Т1 on a 4 m wall: главен прекъсвач Q0 with a SPD F9, a ДТЗ F1 with the автомати Q1 (Контакти) and
 * Q2 (Осветление) under it, and an RCBO Q3 (Бойлер) on its own. Q1 and Q2 have a Cable each.
 */
function board(): Project {
  const P = emptyProject();
  P.name = 'Апартамент';
  P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 4, y2: 0, th: 0.12, material: 'brick' });
  P.devices.push(
    { id: 't', type: 'panel', name: 'Т1', wallId: 'w1', t: 0.25, side: 1, z: 1.5 },
    { id: 'l', type: 'light', kind: 'pendant', name: 'Л1', wallId: null, x: 2, y: 1.5, z: null, power: 15, ip: 'IP20', group: null },
  );
  P.breakers.push(ap('Q0', 'main', null), ap('F9', 'spd', 'Q0'), ap('F1', 'rcd', 'Q0'), ap('Q1', 'mcb', 'F1'), ap('Q2', 'mcb', 'F1', 't', { In: 10 }), ap('Q3', 'rcbo', 'Q0', 't', { In: 20, curve: 'C' }));
  P.circuits.push(
    { id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null, color: '#3cb44b' },
    { id: 'V2', breakerId: 'Q2', name: 'Осветление', kc: null, color: '#4363d8' },
    { id: 'V3', breakerId: 'Q3', name: 'Бойлер', kc: null, color: '#f58231' },
  );
  P.cables.push(
    { id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 2.5, segments: [], color: '#000', circuitId: 'V1', points: [{ kind: 'device', deviceId: 't' }, { kind: 'wall', wallId: 'w1', t: 0.9, z: 0.3, side: 1 }] },
    { id: 'c2', name: 'Каб2', kind: 'СВТ', cores: 3, section: 1.5, segments: [], color: '#000', circuitId: 'V2', points: [{ kind: 'device', deviceId: 't' }, { kind: 'ceiling', x: 1, y: 1.5 }, { kind: 'device', deviceId: 'l' }] },
  );
  return P;
}

/** A Табло with `groups` ДТЗ, each with `per` автомати and a Верига on each: F1 with Q1_1…, F2 with Q2_1… */
function big(groups: number, per: number): Project {
  const P = board();
  P.breakers = [ap('Q0', 'main', null)];
  P.circuits = [];
  P.cables = [];
  for (let g = 1; g <= groups; g++) {
    P.breakers.push(ap(`F${g}`, 'rcd', 'Q0'));
    for (let i = 1; i <= per; i++) {
      P.breakers.push(ap(`Q${g}_${i}`, 'mcb', `F${g}`));
      P.circuits.push({ id: `V${g}_${i}`, breakerId: `Q${g}_${i}`, name: `Верига ${g}.${i}`, kc: null });
    }
  }
  // the Корпус large enough, so the Изглед отпред has no Л8
  const t = P.devices.find((d) => d.id === 't')!;
  if (t.type === 'panel') t.enclosure = { count: 2, rows: 4, modules: 18 };
  return P;
}

const BOARD = new Set<SectionId>(['board']);
function input(S: Project, over: Partial<PackageInput> = {}): PackageInput {
  return { S, checks: checkReport(S), sections: BOARD, version: 'Версия „1“', date: '01.12.2026', unresolved: 0, ...over };
}
/** The sheets of the section, without „Нерешени грешки“ the Проверки of these Табла add. */
const sheets = (S: Project, over: Partial<PackageInput> = {}) => packageSheets(input(S, over)).filter((s) => s.title !== 'Нерешени грешки');

describe('Пакет за изпълнение: раздел „Табло“', () => {
  it('prints for a Табло its еднолинейна схема, the Изглед отпред on A3 at М 1:2 and its legend on A4', () => {
    expect(sheets(board()).map((s) => [s.title, s.size, s.scale])).toEqual([
      ['Еднолинейна схема Т1', 'A3', undefined],
      ['Изглед отпред Т1', 'A3', '1:2'],
      ['Легенда Т1', 'A4', undefined],
    ]);
  });
});

/** The text of an SVG or HTML string, tags left out. */
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
/** The distinct matches of `re` in the text of `html`, in order. */
const onSheet = (html: string, re: RegExp) => [...new Set(plain(html).match(re) ?? [])];
/** The ДТЗ groups whose Вериги (Q<group>_<n>) are on a sheet. */
const groupsOn = (html: string) => [...new Set(onSheet(html, /Q\d+_\d+/g).map((q) => q.slice(1, q.indexOf('_'))))];
const schemes = (s: Sheet[]) => s.filter((x) => x.title.startsWith('Еднолинейна схема'));

describe('Еднолинейна схема E · Колони', () => {
  it('draws a column per Верига with the short values under it and the names in a table of their own', () => {
    const [sld] = sheets(board());
    const svg = plain(sld!.html.slice(sld!.html.indexOf('<svg'), sld!.html.indexOf('</svg>')));
    for (const t of ['Q1', 'Q2', 'Q3', 'B16', 'B10', 'C20', 'СВТ 3×2,5', 'СВТ 3×1,5', 'F1', 'Q0', 'F9']) expect(svg).toContain(t);
    expect(svg).not.toContain('Контакти');
    const names = plain(sld!.html.split('class="sld-names-grid"')[1]!);
    for (const t of ['Q1 Контакти', 'Q2 Осветление', 'Q3 Бойлер']) expect(names).toContain(t);
  });

  it('is the подредба when none is picked', () => {
    expect(sheets(board())[0]!.html).toEqual(sheets(board(), { sld: 'E' })[0]!.html);
  });

  it('goes on to the next sheet without splitting the group of a ДТЗ', () => {
    // 5 ДТЗ × 5 Вериги: 25 columns do not fit on one A3, four groups do
    const s = schemes(sheets(big(5, 5)));
    expect(s.map((x) => x.title)).toEqual(['Еднолинейна схема Т1 (1/2)', 'Еднолинейна схема Т1 (2/2)']);
    expect(groupsOn(s[0]!.html)).toEqual(['1', '2', '3', '4']);
    expect(groupsOn(s[1]!.html)).toEqual(['5']);
    expect(plain(s[1]!.html)).toContain('продължение от предходния лист');
  });
});

describe('Еднолинейна схема D · Обзор + дърво', () => {
  it('has an overview with a box per ДТЗ, then the tree with a row per Верига and all its values', () => {
    const s = sheets(board(), { sld: 'D' });
    expect(s.map((x) => x.title)).toEqual(['Обзор на Табло Т1', 'Еднолинейна схема Т1', 'Изглед отпред Т1', 'Легенда Т1']);
    expect(plain(s[0]!.html)).toContain('F1 · ДТЗ 40 A / 30 mA A');
    const tree = plain(s[1]!.html);
    for (const t of ['Q1', 'Контакти', 'B16', 'СВТ 3×2,5', 'Q3', 'Бойлер', 'C20']) expect(tree).toContain(t);
  });

  it('goes on to the next sheet without splitting the group of a ДТЗ', () => {
    // 4 ДТЗ × 8 Вериги: three groups fit on a sheet of the tree, not four
    const s = schemes(sheets(big(4, 8), { sld: 'D' }));
    expect(s.map((x) => x.title)).toEqual(['Еднолинейна схема Т1 (1/2)', 'Еднолинейна схема Т1 (2/2)']);
    expect(groupsOn(s[0]!.html)).toEqual(['1', '2', '3']);
    expect(groupsOn(s[1]!.html)).toEqual(['4']);
  });

  it('splits a group only when it alone does not fit on a sheet', () => {
    const s = schemes(sheets(big(1, 40), { sld: 'D' }));
    expect(s).toHaveLength(2);
    expect(plain(s[1]!.html)).toContain('F1 (продълж.)');
    expect(onSheet(s[0]!.html, /Q1_\d+/g).length + onSheet(s[1]!.html, /Q1_\d+/g).length).toBe(40);
  });
});

describe('Изглед отпред и легенда на Таблото', () => {
  it('draws the Изглед отпред of the Табло as the view does, the Апарати in the colour of their Верига, 1 DIN модул 9 mm at М 1:2', () => {
    const front = sheets(board())[1]!.html;
    for (const id of ['Q0', 'F9', 'F1', 'Q1', 'Q2', 'Q3']) expect(front).toContain(`data-breaker="${id}"`);
    for (const colour of ['#3cb44b', '#4363d8', '#f58231']) expect(front).toContain(`fill="${colour}"`);
    // the scene of one Табло in a Корпус 1×12 is 14 DIN модули wide: 14 × 18 mm / 2
    expect(front).toMatch(/<svg[^>]*width="126mm"/);
    expect(front).toContain('class="bus');
  });

  it('goes to a smaller scale when the Табло does not fit on A3 at М 1:2, and the title block says so', () => {
    const P = big(4, 8);
    const t = P.devices.find((d) => d.id === 't')!;
    if (t.type === 'panel') t.enclosure = { count: 2, rows: 4, modules: 24 };
    const front = sheets(P).find((s) => s.title === 'Изглед отпред Т1')!;
    expect(front.scale).toBe('1:3');
    expect(renderPackage(input(P)).split('<section').find((s) => s.includes('Изглед отпред Т1'))).toContain('<div class="v">1:3</div>');
  });

  it('draws a very large Табло at М 1:10 rather than cut it off at the edge of the sheet', () => {
    const P = big(6, 12);
    const t = P.devices.find((d) => d.id === 't')!;
    if (t.type === 'panel') t.enclosure = { count: 6, rows: 8, modules: 24 };
    expect(sheets(P).find((s) => s.title === 'Изглед отпред Т1')!.scale).toBe('1:10');
  });

  it('lists every Апарат in the legend with its row and DIN модули, its Верига and its ДТЗ', () => {
    const legend = plain(sheets(board())[2]!.html);
    expect(legend).toContain('Корпус 1×12');
    expect(legend).toContain('Входно Табло');
    expect(legend).toMatch(/1 6 Q1 · автомат B16 Q1 Контакти F1/);
    expect(legend).toMatch(/Q3 · RCBO C20 Q3 Бойлер —/);
    expect(legend).toContain('1 1–2 Q0 · главен прекъсвач 40 A');
    expect(legend).toContain('гребенната шина');
    // the Изглед отпред is in scale across only: its heights are in DIN модули
    expect(legend).toContain('Ширините са в мащаб, височините са условни.');
  });

  it('goes on to the next A4 sheet when the Апарати are many', () => {
    // 5 ДТЗ and 40 автомати, with the главен прекъсвач 46 Апарати
    expect(sheets(big(5, 8)).filter((s) => s.title.startsWith('Легенда')).map((s) => [s.title, s.size])).toEqual([['Легенда Т1 (1/2)', 'A4'], ['Легенда Т1 (2/2)', 'A4']]);
  });

  it('puts the yellow dot on an Апарат with a Нерешена стойност in the Изглед отпред', () => {
    const P = board();
    P.breakers.find((b) => b.id === 'Q1')!.unresolved = { In: { options: [10, 16], note: '' } };
    const q1 = sheets(P)[1]!.html.split('data-breaker="Q1"')[1]!.split('</g>')[0]!;
    expect(q1).toContain('<circle');
  });
});

describe('Раздел „Табло“ за няколко Табла', () => {
  /** Т1 with a подтабло Т2 on the Верига Q3, and an автомат Q4 in Т2 with its Верига. */
  function withSub(): Project {
    const P = board();
    P.devices.push({ id: 't2', type: 'panel', name: 'Т2', wallId: 'w1', t: 0.6, side: 1, z: 1.5, feed: 'V3' });
    P.breakers.push(ap('Q4', 'mcb', null, 't2'));
    P.circuits.push({ id: 'V4', breakerId: 'Q4', name: 'Кухня', kc: null });
    return P;
  }

  it('prints the схема, the Изглед отпред and the legend of every Табло, one Табло after the other', () => {
    expect(sheets(withSub()).map((s) => s.title)).toEqual([
      'Еднолинейна схема Т1', 'Изглед отпред Т1', 'Легенда Т1', 'Еднолинейна схема Т2', 'Изглед отпред Т2', 'Легенда Т2',
    ]);
  });

  it('names the захранваща Верига of a подтабло, and the подтабло on the Верига that feeds it', () => {
    const s = sheets(withSub());
    expect(plain(s[3]!.html)).toContain('от Верига Q3 Бойлер');
    expect(plain(s[5]!.html)).toContain('от Верига Q3 Бойлер');
    expect(plain(s[0]!.html.split('class="sld-names-grid"')[1]!)).toContain('захранва Табло Т2');
  });

  it('prints nothing without a Табло, or when the section is not picked', () => {
    const P = board();
    P.devices = P.devices.filter((d) => d.type !== 'panel');
    expect(sheets(P)).toEqual([]);
    expect(sheets(board(), { sections: new Set<SectionId>(['plans']) }).map((s) => s.title)).not.toContain('Легенда Т1');
  });
});

describe('Раздел „Табло“: стойности за уточняване и проверката', () => {
  it('prints a Нерешена стойност as its possibilities, in yellow', () => {
    const P = board();
    P.breakers.find((b) => b.id === 'Q1')!.unresolved = { In: { options: [10, 16], note: '' } };
    for (const sld of ['E', 'D'] as const) {
      const html = schemes(sheets(P, { sld }))[0]!.html;
      expect(html).toMatch(/<rect[^>]*fill="#ffd21f"\/><text[^>]*>B10 \| B16</);
    }
    expect(sheets(P)[2]!.html).toContain('<span class="unresolved">Q1 · автомат B10 | B16</span>');
  });

  it('marks I_B ≤ I_n ≤ I_Z: ✓ when it holds, ✗ when it does not', () => {
    const P = board();
    P.breakers.find((b) => b.id === 'Q1')!.In = 32; // over I_Z of 3×2,5
    const svg = sheets(P)[0]!.html;
    expect(svg).toMatch(/fill="#c62828"[^>]*>✗</);
    expect(svg).toMatch(/fill="#2e7d32"[^>]*>✓</);
  });
});
