// The CSV of the Количествена сметка (spec #27, §12 т. 10): one long file, a row for each Позиция × Стая × Верига,
// for prices to be added to later by the `ключ`. UTF-8 with a BOM, `;` between the fields and a decimal comma, so
// that Excel and LibreOffice open it with the Cyrillic right. The rows are not rounded: only the sum of a Позиция is.
import type { Project } from '@electro/shared';
import type { VersionMeta } from './api.ts';
import { bomItems, byPosition, panelTitle, unresolvedWordsIn, type BomItem } from '@electro/shared/bom.ts';
import { circuitById, circuitLabel } from '@electro/shared/circuits.ts';
import { roomName } from '@electro/shared/geometry.ts';
import { fmtDate } from './origin.ts';

export const CSV_COLUMNS = ['ключ', 'позиция', 'мярка', 'количество', 'стая', 'верига', 'нерешено', 'откъде'] as const;

/** A field as Excel and LibreOffice read it: in `"`, with each `"` doubled, when it has `;`, `"` or a line break. */
const field = (s: string) => (/[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
/** A quantity with a decimal comma and no space between thousands, so that a spreadsheet reads it as a number. */
const decimal = (v: number) => String(Math.round(v * 1000) / 1000).replace('.', ',');

/**
 * The сметка as CSV (§12 т. 10). A row is the pieces of one Позиция in one Стая and one Верига, summed and not
 * rounded, so that a pivot by `ключ` gives the Позиции of the panel „Сметка“ before the metres go up to a whole
 * metre. The Апарати and the Табло have no Стая. The главен прекъсвач, a ДТЗ above the Вериги, the Корпус and the
 * комплект have no Верига: their „верига“ is „Табло Т1“, as the group of the panel по Вериги. A row that hangs on a
 * Нерешена стойност is a Позиция of its own (`…:нерешено`), and „нерешено“ says which values and their possibilities.
 */
export function bomCsv(P: Project): string {
  const rows = new Map<string, BomItem[]>();
  for (const i of bomItems(P)) {
    const k = [i.key, i.room ?? '', i.circuit ?? '', i.circuit ? '' : i.panel ?? ''].join('\n');
    rows.set(k, [...(rows.get(k) ?? []), i]);
  }
  // in the order of the сметка, then of the Стаи in the layout, of the Вериги and of the Табла, „без“ last
  const place = (list: { id: string }[], id: string | null | undefined) => { const n = list.findIndex((x) => x.id === id); return n < 0 ? list.length : n; };
  const panels = P.devices.filter((d) => d.type === 'panel');
  const groups = [...rows.values()].sort(([a], [b]) => byPosition(a!, b!) || place(P.layout.rooms, a!.room) - place(P.layout.rooms, b!.room)
    || place(P.circuits, a!.circuit) - place(P.circuits, b!.circuit) || place(panels, a!.panel) - place(panels, b!.panel));
  const lines = groups.map((items) => {
    const i = items[0]!, room = P.layout.rooms.find((r) => r.id === i.room), circuit = circuitById(P, i.circuit);
    return [
      i.key, i.name, i.unit, decimal(items.reduce((n, x) => n + x.qty, 0)),
      room ? roomName(P, room) : '', circuit ? circuitLabel(P, circuit) : i.panel ? panelTitle(P, i.panel) : '',
      unresolvedWordsIn(items),
      items.map((x) => `${x.input.name}: ${x.input.source.label}`).join(' | '),
    ].map(field).join(';');
  });
  return '﻿' + [CSV_COLUMNS.join(';'), ...lines].join('\r\n') + '\r\n';
}

/**
 * The name of the CSV file (§12 т. 10): „<Проект> – <Версия>-сметка.csv“. An Именувана Версия is named by its
 * name, an Автоматична as the Пакет names it, „незапазено състояние от 02.12.2026 14.05“ (§13 т. 6), with „.“ for „:“. What a file name cannot have on Windows is left out.
 */
export function bomFileName(project: string, v: VersionMeta): string {
  const at = new Date(v.createdAt), p = (n: number) => String(n).padStart(2, '0');
  const version = v.kind === 'named' && v.label ? v.label : `незапазено състояние от ${fmtDate(v.createdAt)} ${p(at.getHours())}.${p(at.getMinutes())}`;
  const clean = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
  return `${clean(project) || 'Проект'} – ${clean(version)}-сметка.csv`;
}
