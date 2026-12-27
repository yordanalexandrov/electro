// Обяснение in an answer: the value as the app shows it, the formula, the numbers and where each comes from.
import { SOURCE_KINDS, type Derivation } from '@electro/shared';
import type { Explained } from '@electro/shared/explained.ts';

/** The derivation of a value, as the ⓘ next to it in the app unfolds it. */
export const derivationAnswer = (d: Derivation) => ({
  формула: d.formula,
  сметка: d.calc,
  числа: d.inputs.map((i) => ({ име: i.name, стойност: i.value, източник: `${SOURCE_KINDS[i.source.kind]}: ${i.source.label}` })),
  Ръководство: d.guide,
});

export const explanationAnswer = (x: Explained) => ({ стойност: x.label, резултат: x.text, ...derivationAnswer(x.derivation) });
