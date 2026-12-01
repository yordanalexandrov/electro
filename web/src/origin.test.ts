import { describe, expect, it } from 'vitest';
import { originText } from './origin.ts';

const origin = { projectId: 'p1', name: 'Рила', at: '2026-11-30T12:00:00.000Z' };
const meta = (o: { id: string; name: string; deletedAt?: string | null }) => ({ deletedAt: null, ...o });

describe('originText', () => {
  it('names the source with its current name while it exists', () => {
    expect(originText(origin, [meta({ id: 'p1', name: 'Рила, вариант C' })])).toBe('Вариант на „Рила, вариант C“, 30.11.2026');
  });

  it('keeps the link as text once the source is deleted, softly or forever', () => {
    expect(originText(origin, [meta({ id: 'p1', name: 'Рила', deletedAt: '2026-12-01T10:00:00Z' })])).toBe('от изтрит Проект „Рила“, 30.11.2026');
    expect(originText(origin, [])).toBe('от изтрит Проект „Рила“, 30.11.2026');
  });

  it('names the Версия a Вариант was made from', () => {
    const fromVersion = { ...origin, versionId: 'v1', versionName: 'преди ремонта' };
    expect(originText(fromVersion, [meta({ id: 'p1', name: 'Рила' })])).toBe('Вариант на „Рила“ (Версия „преди ремонта“), 30.11.2026');
    expect(originText(fromVersion, [])).toBe('от изтрит Проект „Рила“ (Версия „преди ремонта“), 30.11.2026');
  });

  it('names the source by its stored name while the list is not known yet', () => {
    expect(originText(origin, null)).toBe('Вариант на „Рила“, 30.11.2026');
  });
});

