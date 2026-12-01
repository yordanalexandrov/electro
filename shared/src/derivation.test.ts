import { describe, expect, it } from 'vitest';
import { num } from './derivation.ts';

describe('numbers in a derivation', () => {
  it('are written the Bulgarian way: decimal comma and a space between thousands', () => {
    expect(num(2000, 0)).toBe('2 000');
    expect(num(7.0434, 1)).toBe('7,0');
    expect(num(1234567.891)).toBe('1 234 567,89');
    expect(num(-1500.5, 1)).toBe('-1 500,5');
  });
});
