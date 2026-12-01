import { describe, expect, it } from 'vitest';
import { CHECKS, CheckDefSchema, checkById } from './checks.ts';

describe('Каталог на Проверките', () => {
  it('has every field for every Проверка: заглавие, ниво, „защо“, поправка и източник', () => {
    for (const c of CHECKS) expect(CheckDefSchema.safeParse(c).error?.issues ?? [], c.id).toEqual([]);
  });

  it('fails a Проверка that lacks a field', () => {
    const { why: _, ...noWhy } = CHECKS[0]!;
    expect(CheckDefSchema.safeParse(noWhy).success).toBe(false);
    expect(CheckDefSchema.safeParse({ ...CHECKS[0]!, fix: '' }).success).toBe(false);
    expect(CheckDefSchema.safeParse({ ...CHECKS[0]!, source: { doc: '' } }).success).toBe(false);
  });

  it('has a different id for every Проверка', () => {
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length);
  });

  it('finds a Проверка by its id', () => {
    expect(checkById('Л1')).toMatchObject({ id: 'Л1', title: 'Висящ Кабел', level: 'error' });
    expect(checkById('Х99')).toBeUndefined();
  });
});
