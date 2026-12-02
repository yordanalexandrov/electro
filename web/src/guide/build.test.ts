import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECKS, type CheckDef } from '@electro/shared';
import { buildGuide, checkPlace, glossaryTerms, markdown, searchGuide, slug, UNRESOLVED_PLACE } from './build.ts';

describe('markdown', () => {
  it('gives headings an anchor from their text', () => {
    expect(markdown('## Дължина на Кабел')).toBe('<h2 id="дължина-на-кабел">Дължина на Кабел</h2>');
    expect(slug('Вид на Верига, „смесена“ (1P)')).toBe('вид-на-верига-смесена-1p');
  });

  it('makes paragraphs, lists and inline marks, and escapes HTML', () => {
    expect(markdown('Първи **ред**\nсъщият абзац с `код` и _курсив_ <b>\n\n- едно\n- две\n\n1. а\n2. б')).toBe(
      '<p>Първи <strong>ред</strong>\nсъщият абзац с <code>код</code> и <em>курсив</em> &lt;b&gt;</p>' +
      '<ul><li>едно</li><li>две</li></ul>' +
      '<ol><li>а</li><li>б</li></ol>',
    );
  });

  it('turns a link to another article into a link inside the Ръководство', () => {
    expect(markdown('Вижте [Кабел](rechnik.md#кабел) и [сайта](https://example.org).')).toBe(
      '<p>Вижте <a href="#" data-guide="rechnik#кабел">Кабел</a> и <a href="https://example.org" target="_blank" rel="noopener">сайта</a>.</p>',
    );
  });

  it('takes an anchor given at the end of a heading', () => {
    expect(markdown('## В2 · Защита {#В2}')).toBe('<h2 id="В2">В2 · Защита</h2>');
  });

  it('makes a table', () => {
    expect(markdown('| Клавиш | Какво |\n|---|---|\n| V | Избор |')).toBe(
      '<table><tr><th>Клавиш</th><th>Какво</th></tr><tr><td>V</td><td>Избор</td></tr></table>',
    );
  });
});

const GLOSSARY = `# Ремонт

Увод.

## Language

**Кабел**:
Едно парче кабел между две устройства.
Втори ред.
_Avoid_: проводник, жица

**Трасе**:
Пътят на Кабел.
_Avoid_: маршрут
`;

describe('Речник', () => {
  it('takes every term with its definition and leaves out _Avoid_', () => {
    expect(glossaryTerms(GLOSSARY)).toEqual([
      { term: 'Кабел', definition: 'Едно парче кабел между две устройства.\nВтори ред.' },
      { term: 'Трасе', definition: 'Пътят на Кабел.' },
    ]);
  });

  it('is the last article, with an anchor for each term', () => {
    const g = buildGuide([{ file: '01-parvi-stapki.md', md: '# Първи стъпки\n\nТекст.' }], GLOSSARY);
    const r = g.at(-1)!;
    expect([r.id, r.title]).toEqual(['rechnik', 'Речник']);
    expect(r.sections.map((s) => s.id)).toEqual(['кабел', 'трасе']);
    expect(r.html).not.toContain('Avoid');
    expect(r.html).not.toContain('проводник');
  });
});

describe('Ръководство', () => {
  const g = buildGuide([
    { file: '02-chertane.md', md: '# Чертане\n\nУвод.\n\n## Дължина на Кабел\n\nСбор от отсечките.\n\n## Запас\n\nДесет процента.' },
    { file: '01-parvi-stapki.md', md: '# Първи стъпки\n\nОтворете Проект.' },
  ], GLOSSARY);

  it('orders the articles by file name and names them by file and first heading', () => {
    expect(g.map((a) => [a.id, a.title])).toEqual([['parvi-stapki', 'Първи стъпки'], ['chertane', 'Чертане'], ['rechnik', 'Речник']]);
    expect(g[1]!.sections.map((s) => [s.id, s.title])).toEqual([['дължина-на-кабел', 'Дължина на Кабел'], ['запас', 'Запас']]);
  });

  it('finds the sections that have every word of the query, in any case', () => {
    expect(searchGuide(g, 'кабел сбор').map((h) => h.place)).toEqual(['chertane#дължина-на-кабел']);
    expect(searchGuide(g, 'ПРОЕКТ').map((h) => h.place)).toEqual(['parvi-stapki']);
    expect(searchGuide(g, 'пътят').map((h) => [h.place, h.title])).toEqual([['rechnik#трасе', 'Речник · Трасе']]);
    expect(searchGuide(g, '  ')).toEqual([]);
  });
});

describe('Страница „Проверки“', () => {
  const check: CheckDef = {
    id: 'Р1', title: 'Контакт извън 0,3–1,5 m', level: 'error', kind: 'normative',
    why: 'Контакт ниско или високо е неудобен.', fix: 'Преместете контакта.',
    source: { doc: 'Наредба № 3/2004', clause: 'чл. 1', quote: 'на височина от 0,3 до 1,5 m' },
  };
  const g = buildGuide([{ file: '01-parvi-stapki.md', md: '# Първи стъпки\n\nТекст.' }], GLOSSARY, [check, { ...check, id: 'Р2', title: 'Ключ над 1 m', level: 'warning', source: { doc: 'DIN 18015-3' } }]);
  const page = g.find((a) => a.id === 'proverki')!;

  it('is made from the catalog, before the Речник, with an anchor for every Проверка', () => {
    expect(g.map((a) => a.id)).toEqual(['parvi-stapki', 'proverki', 'rechnik']);
    expect(page.sections.map((s) => ['proverki#' + s.id, s.title])).toEqual([['proverki#Р1', 'Р1 · Контакт извън 0,3–1,5 m'], ['proverki#Р2', 'Р2 · Ключ над 1 m'], [UNRESOLVED_PLACE, 'Нерешени стойности']]);
    expect(checkPlace(check)).toBe('proverki#Р1');
    expect(page.html).toContain('<h2 id="Р1">Р1 · Контакт извън 0,3–1,5 m</h2>');
  });

  it('has the level, „защо“, the fix and the source of each Проверка', () => {
    expect(page.sections[0]!.text).toContain('Грешка');
    expect(page.sections[0]!.text).toContain('Контакт ниско или високо е неудобен.');
    expect(page.sections[0]!.text).toContain('Преместете контакта.');
    expect(page.sections[0]!.text).toContain('Наредба № 3/2004, чл. 1: „на височина от 0,3 до 1,5 m“');
    expect(page.sections[1]!.text).toContain('Предупреждение');
    expect(page.sections[1]!.text).toContain('DIN 18015-3');
  });
});

describe('the Ръководство in docs/guide', () => {
  const root = new URL('../../../', import.meta.url);
  const files = readdirSync(new URL('docs/guide/', root)).filter((f) => f.endsWith('.md'))
    .map((file) => ({ file, md: readFileSync(new URL('docs/guide/' + file, root), 'utf8') }));
  const g = buildGuide(files, readFileSync(new URL('GLOSSARY.md', root), 'utf8'), CHECKS);

  it('starts with „Първи стъпки“ and ends with the Речник from GLOSSARY.md', () => {
    expect(g[0]!.title).toBe('Първи стъпки');
    expect(g.at(-1)!.sections.map((s) => s.title)).toContain('Обяснение');
  });

  it('has every term of GLOSSARY.md in the Речник and none of the _Avoid_ lines', () => {
    const glossary = readFileSync(new URL('GLOSSARY.md', root), 'utf8');
    expect(g.at(-1)!.sections).toHaveLength(glossary.match(/^\*\*[^*\n]+\*\*:\s*$/gm)!.length);
    expect(g.at(-1)!.html).not.toMatch(/_Avoid_|Avoid/);
  });

  it('has a place on the page „Проверки“ for every Проверка of the catalog, and one for the Нерешени стойности', () => {
    const page = g.find((a) => a.id === 'proverki')!;
    expect(page.sections.map((s) => 'proverki#' + s.id)).toEqual([...CHECKS.map(checkPlace), UNRESOLVED_PLACE]);
  });

  it('has every link between its articles lead somewhere', () => {
    const places = new Set(g.flatMap((a) => [a.id, ...a.sections.map((s) => a.id + '#' + s.id)]));
    const links = g.flatMap((a) => [...a.html.matchAll(/data-guide="([^"]+)"/g)].map((m) => m[1]!));
    expect(links.filter((l) => !places.has(l))).toEqual([]);
  });
});
