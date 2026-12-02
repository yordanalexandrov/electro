// The Ръководство is put together at build time (spec #27, §15 т. 5–6): the
// articles in docs/guide/*.md become HTML in the bundle, the page „Проверки“ is
// made from the catalog in shared/ (§10 т. 8) and the Речник from GLOSSARY.md
// without the _Avoid_ lines. Pure functions, no file access:
// the Vite plugin in vite.config.ts reads the files and hands them over.
//
// The Markdown is the small part the articles need: headings, paragraphs,
// lists, tables, **bold**, _italic_, `code` and links. A link to `other.md#x`
// becomes a link inside the Ръководство.
import { CHECK_DELAY_MS, LEVEL_BG, type CheckDef, type CheckSource } from '@electro/shared';
import { esc } from '../util.ts';

export interface GuideSection {
  /** anchor inside the article */
  id: string;
  title: string;
  /** plain text, for the search */
  text: string;
}
export interface GuideArticle {
  /** the file name without its order prefix and `.md`: `parvi-stapki` */
  id: string;
  title: string;
  html: string;
  /** the text before the first `##` */
  intro: string;
  /** one per `##` heading */
  sections: GuideSection[];
}
export interface GuideFile { file: string; md: string }

/** An anchor from heading text: lower case, words joined by `-`, letters and digits only. */
export function slug(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/[\s-]+/g, '-');
}


function inline(text: string): string {
  const codes: string[] = [];
  let s = esc(text).replace(/`([^`]+)`/g, (_, c: string) => `\u0000${codes.push(c) - 1}\u0000`);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
    const m = /^([\w-]+)\.md(?:#(.+))?$/.exec(href);
    if (m) return `<a href="#" data-guide="${articleId(m[1]!)}${m[2] ? '#' + m[2] : ''}">${label}</a>`;
    // only web links leave the Ръководство; anything else stays text
    return /^https?:\/\//.test(href) ? `<a href="${href}" target="_blank" rel="noopener">${label}</a>` : label;
  });
  s = s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(„])[_*](\S(?:.*?\S)?)[_*](?=$|[\s.,;:!?)“])/g, '$1<em>$2</em>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `<code>${codes[+i]}</code>`);
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/** A heading's text and anchor: the anchor is `slug(text)`, or given at the end as `{#anchor}`. */
function heading(text: string): { title: string; id: string } {
  const m = /^(.*?)\s*\{#([^}\s]+)\}\s*$/.exec(text);
  return m ? { title: m[1]!.trim(), id: m[2]! } : { title: text.trim(), id: slug(text) };
}

/** The Markdown of one article as HTML. */
export function markdown(md: string): string {
  const out: string[] = [];
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i++; continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { const n = h[1]!.length, { title: t, id } = heading(h[2]!); out.push(`<h${n} id="${esc(id)}">${inline(t)}</h${n}>`); i++; continue; }
    if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]!); i++) if (!/^\s*\|[\s|:-]+\|?\s*$/.test(lines[i]!)) rows.push(cells(lines[i]!));
      const [head = [], ...body] = rows;
      out.push('<table><tr>' + head.map((c) => `<th>${inline(c)}</th>`).join('') + '</tr>' + body.map((r) => '<tr>' + r.map((c) => `<td>${inline(c)}</td>`).join('') + '</tr>').join('') + '</table>');
      continue;
    }
    const list = /^\s*(?:[-*]|\d+\.)\s+/;
    if (list.test(line)) {
      const tag = /^\s*\d+\./.test(line) ? 'ol' : 'ul'; const items: string[] = [];
      for (; i < lines.length && lines[i]!.trim(); i++) {
        if (list.test(lines[i]!)) items.push(lines[i]!.replace(list, ''));
        else items[items.length - 1] += '\n' + lines[i]!.trim();
      }
      out.push(`<${tag}>` + items.map((t) => `<li>${inline(t)}</li>`).join('') + `</${tag}>`);
      continue;
    }
    const para: string[] = [];
    for (; i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|\s*\||\s*(?:[-*]|\d+\.)\s)/.test(lines[i]!); i++) para.push(lines[i]!);
    out.push(`<p>${inline(para.join('\n'))}</p>`);
  }
  return out.join('');
}

/** The text of Markdown without its marks, for the search. */
const plain = (md: string) => md.replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_#|]/g, ' ').replace(/\s+/g, ' ').trim();

const articleId = (file: string) => file.replace(/\.md$/, '').replace(/^\d+-/, '');

function article(id: string, md: string): GuideArticle {
  const title = /^#\s+(.+)$/m.exec(md)?.[1]?.trim() ?? id;
  const parts = md.replace(/^#\s+.+$/m, '').split(/^##\s+/m);
  const sections = parts.slice(1).map((p) => {
    const [head = '', ...rest] = p.split('\n');
    return { ...heading(head), text: plain(rest.join('\n')) };
  });
  return { id, title, html: markdown(md), intro: plain(parts[0] ?? ''), sections };
}

/** The terms of GLOSSARY.md with their definitions, without the _Avoid_ lines. */
export function glossaryTerms(md: string): { term: string; definition: string }[] {
  return md.replace(/\r\n?/g, '\n').split(/\n(?=\*\*[^*\n]+\*\*:\s*\n)/).flatMap((block) => {
    const m = /^\*\*([^*\n]+)\*\*:\s*\n([\s\S]*)$/.exec(block.trim());
    if (!m) return [];
    const definition = m[2]!.split('\n').filter((l) => l.trim() && !/^_Avoid_/.test(l.trim())).join('\n').trim();
    return [{ term: m[1]!.trim(), definition }];
  });
}

/** The place of a Проверка on the page „Проверки“: its id is the anchor, `proverki#Л1` (§15 т. 5). */
export function checkPlace(c: Pick<CheckDef, 'id'>): string {
  return 'proverki#' + c.id;
}

/** A source as one line: „Наредба № 3/2004, чл. 1: „цитат““. */
export function sourceText(s: CheckSource): string {
  return s.doc + (s.clause ? ', ' + s.clause : '') + (s.quote ? `: „${s.quote}“` : '');
}

/** The place of the Нерешени стойности on the page „Проверки“ (§11). */
export const UNRESOLVED_PLACE = 'proverki#нерешени-стойности';

/** The page „Проверки“: one section per Проверка of the catalog, in its order, then the Нерешени стойности (§11). */
function checksMd(checks: readonly CheckDef[]): string {
  return '# Проверки\n\n' +
    `Приложението проверява инсталацията около ${CHECK_DELAY_MS} ms след всяка промяна. ` +
    'Проверка, която не минава, дава **Грешка** или **Предупреждение** за конкретен обект. ' +
    'Грешка е нарушение на задължителна норма или логическа невъзможност, а Предупреждение е отклонение от стандарт или добра практика. Нищо от тях не спира редакцията.\n\n' +
    'Всяка Грешка или Предупреждение може да се приеме за обекта си от панела „Проверки“ с „Приеми…“. При Грешка причината е задължителна. Приемането изчезва само, щом Проверката мине. ' +
    'Предупреждение може и да се изключи за целия Проект от „Настройки“.\n\n' +
    checks.map((c) => `## ${c.id} · ${c.title} {#${c.id}}\n\n` +
      `**Ниво:** ${LEVEL_BG[c.level]} · ${c.kind === 'normative' ? 'нормативна' : 'логическа'} Проверка\n\n` +
      `**Защо.** ${c.why}\n\n**Как да се поправи.** ${c.fix}\n\n**Източник:** ${sourceText(c.source)}`).join('\n\n') +
    '\n\n## Нерешени стойности {#нерешени-стойности}\n\n' +
    'I_n, характеристиката и I_Δn на Апарат, сечението и броят Жила на Кабел и мощността на Уред могат да останат **нерешени**: ' +
    'с „⟳“ до полето в „Свойства“ се записват възможностите, например `B10 | B16`, и бележка защо стойността е нерешена. ' +
    'Полето става жълто, възможностите са бутони, а клик на бутон решава стойността. Обектът има жълта точка в 3D, в Плана и в Разгъвката.\n\n' +
    'Проверките минават през всички комбинации от възможности. Ако всички минават, всичко е наред. Ако никоя не минава, излиза обичайната Грешка или Предупреждение. ' +
    'Ако минават само някои, излиза Предупреждение с имената на неминаващите, например „B16 не минава“. То се вижда дори когато Предупрежденията са изключени и не се приема, защото изчезва, щом стойността се реши.\n\n' +
    'Без възможности Проверките, които четат полето, не се пускат за обектите, до които стойността стига, а в групата „Нерешени“ на панела „Проверки“ пише „не може да се провери: нерешено <поле>“. ' +
    'Нерешените стойности не правят Пакета за изпълнение чернова, но заглавният лист казва колко са.';
}

/** The Ръководство: the articles in the order of their file names, the page „Проверки“ from `checks`, then the Речник. */
export function buildGuide(files: GuideFile[], glossary: string, checks: readonly CheckDef[] = []): GuideArticle[] {
  const articles = [...files].sort((a, b) => a.file.localeCompare(b.file)).map((f) => article(articleId(f.file), f.md));
  const terms = glossaryTerms(glossary).sort((a, b) => a.term.localeCompare(b.term, 'bg'));
  const rechnik = '# Речник\n\nТермините, с които говорят приложението и Ръководството.\n\n' + terms.map((t) => `## ${t.term}\n\n${t.definition}`).join('\n\n');
  return [...articles, ...(checks.length ? [article('proverki', checksMd(checks))] : []), article('rechnik', rechnik)];
}

export interface GuideHit {
  /** `article` or `article#anchor` */
  place: string;
  title: string;
  snippet: string;
}

/** Sections (and article intros) that contain every word of `query`, ignoring case. */
export function searchGuide(guide: GuideArticle[], query: string): GuideHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const hits: GuideHit[] = [];
  const snippet = (text: string) => { const at = Math.max(0, text.toLowerCase().indexOf(words[0]!) - 40); return (at ? '…' : '') + text.slice(at, at + 140) + (text.length > at + 140 ? '…' : ''); };
  for (const a of guide) {
    const places = [{ place: a.id, title: a.title, hay: a.title + ' ' + a.intro, text: a.intro },
      ...a.sections.map((s) => ({ place: a.id + '#' + s.id, title: a.title + ' · ' + s.title, hay: s.title + ' ' + s.text, text: s.text }))];
    for (const p of places) {
      const hay = p.hay.toLowerCase();
      if (words.every((w) => hay.includes(w))) hits.push({ place: p.place, title: p.title, snippet: snippet(p.text) });
    }
  }
  return hits;
}
