import { readFileSync, readdirSync } from 'node:fs';
import { amps, mm2, num, sampleProject, type Derived } from '@electro/shared';
import { describe, expect, it } from 'vitest';
import { explanationHtml } from './explanation.ts';
import { buildGuide } from './guide/build.ts';
import { cableShown, projectShown } from '@electro/shared/shown.ts';
import { circuitIB, circuitKind, circuitName, deviceCircuits, panelIB } from '@electro/shared/circuits.ts';
import { cableIZ, circuitIZ, minSection, protection } from '@electro/shared/rating.ts';
import { controlOf } from '@electro/shared/lighting.ts';
import { bom } from '@electro/shared/bom.ts';
import { placeStrip } from '@electro/shared/devices.ts';
import { stripExplained } from '@electro/shared/explained.ts';

const root = new URL('../../', import.meta.url);
const guide = buildGuide(
  readdirSync(new URL('docs/guide/', root)).filter((f) => f.endsWith('.md')).map((file) => ({ file, md: readFileSync(new URL('docs/guide/' + file, root), 'utf8') })),
  readFileSync(new URL('GLOSSARY.md', root), 'utf8'),
);
const places = new Set(guide.flatMap((a) => [a.id, ...a.sections.map((s) => a.id + '#' + s.id)]));

/** Every value in what the panel shows, however deep. Any that is not a Derived fails the test below. */
function leaves(x: unknown): unknown[] {
  if (typeof x === 'number' || (x && typeof x === 'object' && 'value' in x)) return [x];
  if (Array.isArray(x)) return x.flatMap(leaves);
  if (x && typeof x === 'object') return Object.values(x).flatMap(leaves);
  return [];
}

describe('the computed values the panel shows', () => {
  const P = sampleProject();
  const { cables, ...rest } = projectShown(P);
  const shown = [...leaves(rest), ...cables.flatMap(([c, v]) => [...leaves(v), ...leaves(cableShown(P, c))])];

  it('each have a derivation that ends in the shown number and leads into the Ръководство', () => {
    expect(shown.length).toBeGreaterThan(50);
    for (const s of shown) {
      expect(s, 'a shown value without a derivation').toHaveProperty('derivation');
      const { value, derivation: d } = s as Derived<number>;
      expect(d.what).not.toBe('');
      expect(d.formula).not.toBe('');
      expect(d.calc.endsWith('= ' + num(value) + ' м')).toBe(true);
      expect(d.inputs.length).toBeGreaterThan(0);
      for (const i of d.inputs) expect(i.source.label).not.toBe('');
      expect(places).toContain(d.guide);
    }
  });
});

describe('the quantities of the Количествена сметка', () => {
  it('each have a derivation that ends in the shown number and leads into the Ръководство', () => {
    const P = sampleProject();
    placeStrip(P, [[1, 1], [3, 1]]);
    const lines = (['room', 'circuit', 'total'] as const).flatMap((by) => bom(P, by).flatMap((g) => g.lines));
    expect(lines.length).toBeGreaterThan(20);
    for (const { qty: { value, derivation: d }, unit } of lines) {
      expect(d.what).not.toBe('');
      expect(d.formula).not.toBe('');
      expect(d.calc.endsWith(`= ${num(value, 0)} ${unit}`)).toBe(true);
      expect(d.inputs.length).toBeGreaterThan(0);
      for (const i of d.inputs) expect(i.source.label).not.toBe('');
      expect(places).toContain(d.guide);
    }
  });
});

describe('the computed values of a ЛЕД лента', () => {
  it('each have a derivation that ends in the shown text and leads into the Ръководство', () => {
    const P = sampleProject();
    for (const x of Object.values(stripExplained(P, placeStrip(P, [[1, 1], [3, 1]])!))) {
      expect(x.derivation.calc.endsWith(' ' + x.text), x.label).toBe(true);
      expect(x.derivation.inputs.length).toBeGreaterThan(0);
      expect(places).toContain(x.derivation.guide);
    }
  });
});

describe('the computed values of the Вериги', () => {
  const P = sampleProject();

  it('I_B, Вид на Верига, the name by default and Веригата на устройството each have a derivation that leads into the Ръководство', () => {
    expect(P.circuits.length).toBeGreaterThan(0);
    const all = [
      ...P.circuits.flatMap((c) => [circuitIB(P, c), circuitKind(P, c), circuitName(P, { ...c, name: '' })]),
      ...P.devices.map((d) => deviceCircuits(P, d)),
    ];
    for (const { derivation: d } of all) {
      expect(d.what).not.toBe('');
      expect(d.formula).not.toBe('');
      expect(d.calc).not.toBe('');
      expect(places).toContain(d.guide);
    }
    for (const c of P.circuits) {
      const ib = circuitIB(P, c);
      expect(ib.derivation.calc.endsWith('= ' + num(ib.value) + ' A')).toBe(true);
    }
  });
});

describe('the I_B of a подтабло', () => {
  it('has a derivation that ends in the shown number, names each of its Вериги and leads into the Ръководство', () => {
    const P = sampleProject();
    P.devices.push({ id: 't2', type: 'panel', name: 'Т2', wallId: null, x: 1, y: 1, z: null, feed: 'V2' });
    for (const ib of [panelIB(P, 'd1'), circuitIB(P, P.circuits.find((c) => c.id === 'V2')!)]) {
      expect(ib.derivation.calc.endsWith('= ' + num(ib.value) + ' A')).toBe(true);
      for (const i of ib.derivation.inputs) expect(i.source.label).not.toBe('');
      expect(places).toContain(ib.derivation.guide);
    }
    expect(panelIB(P, 'd1').derivation.inputs.map((i) => i.name)).toEqual(['Q1', 'Q2', 'Q3', 'Q4']);
  });
});

describe('I_Z and the минимално сечение', () => {
  const P = sampleProject();

  it('each have a derivation that ends in the shown number and leads into the Ръководство', () => {
    const all = [...P.cables.flatMap((c) => [cableIZ(c), minSection(P, c)]), ...P.circuits.flatMap((c) => circuitIZ(P, c) ?? [])];
    expect(all.length).toBeGreaterThan(P.cables.length * 2);
    for (const { value, derivation: d } of all) {
      expect(d.what).not.toBe('');
      expect(d.formula).not.toBe('');
      expect(d.inputs.length).toBeGreaterThan(0);
      for (const i of d.inputs) expect(i.source.label).not.toBe('');
      expect([amps(value), mm2(value)].some((v) => d.calc.endsWith(v))).toBe(true);
      expect(places).toContain(d.guide);
    }
  });
});

describe('I_B ≤ I_n ≤ I_Z', () => {
  it('has a derivation with the three currents and their sources that leads into the Ръководство', () => {
    const P = sampleProject();
    for (const c of P.circuits) {
      const d = protection(P, c).derivation;
      expect(d.inputs.map((i) => i.name)).toEqual(['I_B', 'I_n', 'I_Z', 'Условие']);
      expect(d.calc).toMatch(/→ изпълнено$/);
      expect(places).toContain(d.guide);
    }
  });
});

describe('the computed values of the Осветителни групи', () => {
  it('Вид на управлението has a derivation that leads into the Ръководство', () => {
    const P = sampleProject();
    expect(P.groups.map((g) => controlOf(P, g).value.label)).toEqual(['обикновен ключ', 'обикновен ключ', 'обикновен ключ', 'сериен ключ', 'сериен ключ']);
    for (const g of P.groups) {
      const { derivation: d } = controlOf(P, g);
      expect(d.calc.endsWith(controlOf(P, g).value.label)).toBe(true);
      expect(d.inputs.length).toBeGreaterThan(0);
      expect(places).toContain(d.guide);
    }
  });
});

describe('the panel', () => {
  it('takes its computed lengths only from shown.ts, so none is shown without a derivation', () => {
    const src = readFileSync(new URL('panel.ts', import.meta.url), 'utf8');
    const geometry = /import \{([^}]*)\} from '\.\/geometry\.ts'/.exec(src)?.[1] ?? '';
    expect(geometry).not.toMatch(/\b(cableLength|totalsByType|withReserve)\b/);
    // a Derived is shown through calcRow or calcCell, never by its bare value
    expect(src).not.toMatch(/\.(length|withReserve)\.value\b/);
  });
});

describe('Обяснение', () => {
  it('shows the formula, the current numbers, the source of each input and „Повече…“ into the Ръководство', () => {
    const html = explanationHtml({
      what: 'Дължина на Кабел', formula: 'L = Σ (хоризонтално + вертикално)', calc: 'L = 1,10 + 2,00 = 3,10 м',
      inputs: [{ name: 'Т1 → таван', value: '0,00 + 1,10 м', source: { kind: 'field', label: 'Трасето на Кабел <Каб1>' } }],
      guide: 'chertane#дължина-на-кабел',
    });
    expect(html).toContain('L = Σ (хоризонтално + вертикално)');
    expect(html).toContain('L = 1,10 + 2,00 = 3,10 м');
    expect(html).toContain('Т1 → таван');
    expect(html).toContain('поле: Трасето на Кабел &lt;Каб1&gt;');
    expect(html).toContain('data-guide="chertane#дължина-на-кабел">Повече…</a>');
  });
});
