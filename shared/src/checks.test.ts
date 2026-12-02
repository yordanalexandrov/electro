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

  it('has В10 as four Проверки, each accepted and turned off on its own', () => {
    expect(CHECKS.filter((c) => c.id.startsWith('В10')).map((c) => `${c.id} ${c.title}`)).toEqual([
      'В10а Групиране в общо трасе', 'В10б Селективност на ДТЗ', 'В10в Входно Табло без SPD', 'В10г Селективност на автомати',
    ]);
  });
});
