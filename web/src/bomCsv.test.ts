import { describe, expect, it } from 'vitest';
import { emptyProject, type Breaker, type Cable, type CablePoint, type Project } from '@electro/shared';
import { bom } from '@electro/shared/bom.ts';
import { changeDevice, placeStrip } from '@electro/shared/devices.ts';
import { bomCsv, bomFileName, CSV_COLUMNS } from './bomCsv.ts';

/**
 * Two Стаи side by side, „Хол“ from x 0 to 4 and „Кухня“ from 4 to 8, the brick wall С1 along y = 0, the
 * Табло Т1 on it at x 1 with Q1 (B16) on the Верига „Контакти“, and a Рамка with one шуко in each Стая.
 */
function flat(): Project {
  const P = emptyProject();
  P.layout.walls.push({ id: 'w1', name: 'С1', x1: 0, y1: 0, x2: 8, y2: 0, th: 0.12, material: 'brick' });
  P.layout.rooms.push(
    { id: 'r1', name: 'Хол', kind: 'living', bonding: false, pts: [[0, 0], [4, 0], [4, 3], [0, 3]] },
    { id: 'r2', name: 'Кухня', kind: 'kitchen', bonding: false, pts: [[4, 0], [8, 0], [8, 3], [4, 3]] },
  );
  P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: 'w1', t: 1 / 8, side: 1, z: 1.5 });
  for (const [id, x] of [['К1', 3], ['К2', 6]] as const) {
    P.devices.push({ id, type: 'frame', name: id, wallId: 'w1', t: x / 8, side: 1, z: 0.3, slots: 1, ip: 'IP20', orient: 'h', modules: [{ kind: 'socket', size: 1, socket: 'schuko' }] });
  }
  const q: Breaker = { id: 'Q1', panelId: 'T', parentId: null, kind: 'mcb', name: 'Q1', In: 16, curve: 'B', idn: 30, rcdType: 'A', poles: '1P+N', width: 1 };
  P.breakers.push(q);
  P.circuits.push({ id: 'V1', breakerId: 'Q1', name: 'Контакти', kc: null });
  return P;
}
const at = (id: string): CablePoint => ({ kind: 'device', deviceId: id });
/** A Кабел СВТ 3×2,5 from the Табло to `to`, on the Верига „Контакти“, with no тръба. */
function cable(P: Project, id: string, to: string, extra: Partial<Cable> = {}): void {
  P.cables.push({ id, name: id, kind: 'СВТ', cores: 3, section: 2.5, segments: [{ place: 'plaster', conduit: false }], color: '#000', circuitId: 'V1', points: [at('T'), at(to)], ...extra });
}

/** The CSV as rows of fields, read back the way a spreadsheet reads it: `;` between fields, `"` around a field that has one. */
function parse(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], f = '', q = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i]!;
    if (q) { if (ch === '"' && csv[i + 1] === '"') { f += '"'; i++; } else if (ch === '"') q = false; else f += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === ';') { row.push(f); f = ''; }
    else if (ch === '\r') continue;
    else if (ch === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const records = (P: Project) => { const [head, ...rows] = parse(bomCsv(P).slice(1)); return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i]!]))); };
const decimal = (s: string) => Number(s.replace(',', '.'));

describe('the CSV of the сметка', () => {
  it('is UTF-8 with a BOM, `;` between the fields, and has the columns of §12 т. 10', () => {
    const csv = bomCsv(flat());
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n')[0]).toBe('ключ;позиция;мярка;количество;стая;верига;нерешено;откъде');
    expect(CSV_COLUMNS.join(';')).toBe('ключ;позиция;мярка;количество;стая;верига;нерешено;откъде');
  });

  it('has a row for each Позиция × Стая × Верига, the quantity not rounded and with a decimal comma', () => {
    const P = flat();
    cable(P, 'Каб1', 'К1');
    cable(P, 'Каб2', 'К1');
    cable(P, 'Каб3', 'К2');
    const cables = records(P).filter((r) => r['ключ'] === 'cable:СВТ:3x2.5');
    // Каб1 and Каб2 are in the Хол and on „Контакти“: one row, (2 + 1,2 + 0,5 + 0,3) × 1,1 = 4,4 m each, 8,8 m and not 9
    expect(cables.map((r) => [r['стая'], r['верига'], r['количество'], r['мярка'], r['позиция']])).toEqual([
      ['Хол', 'Q1 Контакти', '8,8', 'м', 'Кабел СВТ 3×2,5 mm²'],
      ['Кухня', 'Q1 Контакти', '7,7', 'м', 'Кабел СВТ 3×2,5 mm²'],
    ]);
    expect(cables[0]!['откъде']).toMatch(/^Каб1: L = .* \| Каб2: L = /);
  });

  it('has the ЛЕД лента, its Профил and its Драйвер, with „Място на драйвера“ in „откъде“ and not in the name', () => {
    const P = flat();
    changeDevice(placeStrip(P, [[1, 1], [3.04, 1]])!, { driverPlace: 'в шкафа' });
    const rows = records(P).filter((r) => /^(strip|profile|driver):/.test(r['ключ']!));
    expect(rows.map((r) => [r['ключ'], r['позиция'], r['количество'], r['мярка'], r['стая']])).toEqual([
      ['strip:24V:10', 'ЛЕД лента 24 V, 10 W/m', '2,1', 'м', 'Хол'],
      ['profile:surface', 'Профил за ЛЕД лента, открит', '2,1', 'м', 'Хол'],
      ['driver:24V:30', 'Драйвер 24 V, 30 W', '1', 'бр.', 'Хол'],
    ]);
    expect(rows[2]!['откъде']).toMatch(/^ЛЕД1: P × 1,2 = .* → 30 W; място: в шкафа$/);
  });

  it('has the Апарати and the Табло with no Стая, and what of a Табло has no Верига under „Табло <name>“, as the panel по Вериги', () => {
    const P = flat();
    P.devices.push({ id: 'T2', type: 'panel', name: 'Т2', wallId: 'w1', t: 7 / 8, side: 1, z: 1.5 });
    P.breakers.push({ id: 'Q0', panelId: 'T', parentId: null, kind: 'main', name: 'Q0', In: 40, curve: 'B', idn: 30, rcdType: 'A', poles: '2P', width: 2 });
    const rows = records(P).filter((r) => r['ключ'].startsWith('breaker:') || r['ключ'].startsWith('enclosure:') || r['ключ'].startsWith('kit:'));
    expect(rows.map((r) => [r['ключ'], r['стая'], r['верига'], r['количество']])).toEqual([
      ['breaker:main:40:2P', '', 'Табло Т1', '1'],
      ['breaker:mcb:B16:1P+N', '', 'Q1 Контакти', '1'],
      ['enclosure:flush:1x4', '', 'Табло Т1', '1'],
      ['enclosure:flush:1x4', '', 'Табло Т2', '1'],
      ['kit:4', '', 'Табло Т1', '1'],
      ['kit:4', '', 'Табло Т2', '1'],
    ]);
  });

  it('sums by `ключ` to the quantities of the panel „Сметка“ (обща): the same бройки, and the metres before they go up to a whole metre', () => {
    const P = flat();
    cable(P, 'Каб1', 'К1');
    cable(P, 'Каб2', 'К2', { segments: [] });
    cable(P, 'Каб3', 'К2', { section: 1.5 });
    const pivot = new Map<string, number>();
    for (const r of records(P)) pivot.set(r['ключ'], (pivot.get(r['ключ']) ?? 0) + decimal(r['количество']));
    for (const l of bom(P, 'total')[0]!.lines) {
      const sum = pivot.get(l.key)!;
      expect(l.unit === 'м' ? Math.ceil(sum - 1e-6) : sum, l.key).toBe(l.qty.value);
    }
    expect([...pivot.keys()].sort()).toEqual(bom(P, 'total')[0]!.lines.map((l) => l.key).sort());
  });

  it('marks a row that hangs on a Нерешена стойност in the column „нерешено“, and quotes a field with `;` or `"` in it', () => {
    const P = flat();
    cable(P, 'Каб1', 'К1', { unresolved: { section: { options: [2.5, 4], note: 'според „машината“; виж "бележката"' } } });
    const csv = bomCsv(P);
    expect(csv).toContain('"Кабел Каб1: сечение 2,5 mm² | 4 mm² (според „машината“; виж ""бележката"")"');
    const open = records(P).find((r) => r['ключ'] === 'cable:СВТ:3x2.5/3x4:нерешено')!;
    expect(open['позиция']).toBe('Кабел СВТ 3×2,5 / 3×4 mm²');
    expect(open['нерешено']).toBe('Кабел Каб1: сечение 2,5 mm² | 4 mm² (според „машината“; виж "бележката")');
    expect(records(P).filter((r) => r['нерешено']).map((r) => r['ключ'])).toEqual(['cable:СВТ:3x2.5/3x4:нерешено']);
  });
});

describe('the name of the CSV file', () => {
  it('is „<Проект> – <Версия>-сметка.csv“', () => {
    expect(bomFileName('Рила', { id: 'v', kind: 'named', label: 'за оферта', rev: 3, createdAt: '2026-12-02T12:30:00Z' })).toBe('Рила – за оферта-сметка.csv');
  });

  it('names an Автоматична Версия as the Пакет does, „незапазено състояние от <дата час>“, and leaves out what a file name cannot have', () => {
    const at = new Date(2026, 11, 2, 14, 5).toISOString();
    expect(bomFileName('Рила', { id: 'v', kind: 'auto', label: 'изтегляне на Количествена сметка', rev: 3, createdAt: at })).toBe('Рила – незапазено състояние от 02.12.2026 14.05-сметка.csv');
    expect(bomFileName('А/Б: "В"?', { id: 'v', kind: 'named', label: 'v1*', rev: 3, createdAt: at })).toBe('АБ В – v1-сметка.csv');
  });
});
