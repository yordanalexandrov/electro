// Каталог на Проверките (spec #27, §10 т. 8). The one source of a Проверка's
// title, level, „защо“, поправка and source: the panel „Проверки“, the
// Обяснение of a row and the page „Проверки“ in the Ръководство are all made
// from it. The rules that find the findings are in web/src/validate.ts.
//
// The level follows the rule of §10: a наредба requires it → Грешка; only a
// standard or good practice → Предупреждение; a logical impossibility → Грешка.
import { z } from 'zod';

export const CheckLevelSchema = z.enum(['error', 'warning']);
/** `error` is a Грешка, `warning` a Предупреждение. */
export type CheckLevel = z.infer<typeof CheckLevelSchema>;

const text = z.string().trim().min(1);

export const CheckSourceSchema = z.object({
  /** the document: „Наредба № 3/2004“, „HD 60364-7-701“, or „Логическа проверка“ */
  doc: text,
  /** the article or clause, when there is one */
  clause: text.optional(),
  /** the words of the document, when they are quoted */
  quote: text.optional(),
});
export type CheckSource = z.infer<typeof CheckSourceSchema>;

export const CheckDefSchema = z.object({
  /** the code from the catalog in the spec: „Л1“, „В4“ */
  id: text,
  title: text,
  level: CheckLevelSchema,
  /** normative (from a наредба or standard) or logical (e.g. a dangling Cable) */
  kind: z.enum(['normative', 'logical']),
  /** why the rule is there */
  why: text,
  /** how to put it right */
  fix: text,
  source: CheckSourceSchema,
});
export type CheckDef = z.infer<typeof CheckDefSchema>;

const LOGIC: CheckSource = { doc: 'Логическа проверка' };

/**
 * The Проверки the app runs today: the logical checks of the POC and Л7. Л13–Л17
 * are the POC's own; Л1 is the part of „Висящ Кабел“ that can be seen without Вериги.
 */
export const CHECKS: readonly CheckDef[] = [
  {
    id: 'Л1', title: 'Висящ Кабел', level: 'error', kind: 'logical', source: LOGIC,
    why: 'Кабел, чийто край не стига до устройство, не захранва нищо, а на обекта не е ясно къде свършва.',
    fix: 'Довлечете крайната точка на Кабела до устройство или изтрийте Кабела.',
  },
  {
    id: 'Л7', title: 'Стая без вид', level: 'warning', kind: 'logical', source: LOGIC,
    why: 'Видът на Стаята (баня, кухня, коридор, жилищна или друга) решава подразбиранията и нормативните Проверки за устройствата в нея. Стая без вид се смята за жилищна, а така може да се изпусне правило за баня или кухня.',
    fix: 'Изберете Стаята и задайте Вида ѝ в „Свойства“.',
  },
  {
    id: 'Л13', title: 'Няма Табло', level: 'error', kind: 'logical', source: LOGIC,
    why: 'Всяка Верига започва от Табло. Без Табло нищо в инсталацията не е захранено.',
    fix: 'Сложете Табло с инструмента „Табло“ върху стена.',
  },
  {
    id: 'Л14', title: 'Кабел без Табло или кутия в края', level: 'warning', kind: 'logical', source: LOGIC,
    why: 'Кабелите се разклоняват в Таблото или в разклонителна кутия. Кабел направо между два консуматора значи снаждане в кутията под самия контакт или ключ, което трудно се проверява и поправя.',
    fix: 'Сложете разклонителна кутия по трасето или доведете Кабела до Таблото.',
  },
  {
    id: 'Л15', title: 'Устройство без Кабел', level: 'error', kind: 'logical', source: LOGIC,
    why: 'Устройство, до което не стига Кабел, не е захранено и няма как да работи.',
    fix: 'Начертайте Кабел от устройството до кутия или до Таблото, или изтрийте устройството.',
  },
  {
    id: 'Л16', title: 'Кутия с един Кабел', level: 'warning', kind: 'logical', source: LOGIC,
    why: 'Разклонителна кутия с един Кабел не разклонява нищо: или липсва Кабел, или кутията е излишна.',
    fix: 'Свържете още Кабел към кутията или я изтрийте и съединете Кабела направо.',
  },
  {
    id: 'Л17', title: 'Табло без изходящи Кабели', level: 'warning', kind: 'logical', source: LOGIC,
    why: 'Има Кабели, но нито един не излиза от това Табло, така че то не захранва нищо.',
    fix: 'Начертайте Кабел от Таблото към кутия или към устройство.',
  },
];

/** How long after the last change the Проверки run (§10 т. 4), in ms. */
export const CHECK_DELAY_MS = 300;

export function checkById(id: string): CheckDef | undefined {
  return CHECKS.find((c) => c.id === id);
}

/** The level in words, as the panel and the Ръководство write it. */
export const LEVEL_BG: Record<CheckLevel, string> = { error: 'Грешка', warning: 'Предупреждение' };
