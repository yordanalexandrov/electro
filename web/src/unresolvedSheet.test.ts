import { describe, expect, it } from 'vitest';
import { emptyProject, type Project } from '@electro/shared';
import { setUnresolved, type UnresolvedRef } from '@electro/shared/unresolved.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { packageSheets } from './package.ts';

/**
 * Табло Т1 feeds the Лампа Л1 on V (Q1, B16) with Каб1, 3 × 1,5 mm², over an Окачен таван with
 * вата and without a тръба: in the изолация, A1, I_Z 14,5 A. A B10 passes, a B16 does not. The lamp is
 * in no Осветителна група, so Л5 is turned off.
 */
function lamp(): Project {
  const P = emptyProject();
  const at = { wallId: null, x: 0, y: 0, z: null };
  P.devices.push({ ...at, id: 't', name: 'Т1', type: 'panel' }, { ...at, id: 'l', name: 'Л1', type: 'light', kind: 'pendant', power: 15, ip: 'IP20', group: null });
  // Q1 first, as the tests read it; above it a ДТЗ 30 mA, and a SPD beside, so В5 and В10в pass
  const brk = { panelId: 't', curve: 'B' as const, idn: 30, rcdType: 'A' as const, poles: '1P+N' as const, width: 1 };
  P.breakers.push(
    { ...brk, id: 'Q1', parentId: 'F1', kind: 'mcb', name: 'Q1', In: 16 },
    { ...brk, id: 'Q0', parentId: null, kind: 'main', name: 'Q0', In: 40 }, { ...brk, id: 'F9', parentId: 'Q0', kind: 'spd', name: 'F9', In: 40 }, { ...brk, id: 'F1', parentId: 'Q0', kind: 'rcd', name: 'F1', In: 40 },
  );
  P.circuits.push({ id: 'V', breakerId: 'Q1', name: '', kc: null });
  P.ceilings.push({ id: 'ot', name: 'ОТ1', pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]], h: 2.4, insulation: true });
  P.cables.push({
    id: 'c1', name: 'Каб1', kind: 'СВТ', cores: 3, section: 1.5, segments: [{ place: 'insulation', conduit: false }], color: '', circuitId: 'V',
    points: [{ kind: 'device', deviceId: 't' }, { kind: 'device', deviceId: 'l' }],
  });
  P.settings.disabledWarnings = ['Л5'];
  return P;
}
const In: UnresolvedRef = { owner: 'breaker', id: 'Q1', field: 'In' };

describe('the possibilities in place of the last value (§11)', () => {
  it('the sheet of the Верига in the Пакет says what „Проверки“ says', () => {
    const P = lamp();
    setUnresolved(P, In, { options: [10, 16], note: '' });
    const checks = checkReport(P);
    const html = packageSheets({ S: P, checks, sections: new Set(['circuits']), version: 'Версия', date: '01.12.2026', unresolved: 1 }).map((s) => s.html).join('');
    expect(html).toContain('0,07 A ≤ 10 A | 16 A ≤ 14,5 A');
    expect(html).toContain('<span class="unresolved">⚠ B16 не минава: I_n 16 A &gt; I_Z 14,5 A</span>');
    expect(html).not.toContain('✗');
  });
});
