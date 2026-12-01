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
const N3 = 'Наредба № 3/2004';
const DIN = 'DIN 18015-3:2016-09';

/**
 * The Проверки the app runs today: the logical checks of the POC, Л1, Л2 and Л7 and the
 * Проверки of the Трасе (Т1–Т4). Л13–Л17 are the POC's own.
 */
export const CHECKS: readonly CheckDef[] = [
  {
    id: 'Л1', title: 'Висящ Кабел', level: 'error', kind: 'logical', source: LOGIC,
    why: 'Кабелът е захранен само ако от Таблото на Веригата му до него има път по Кабели на същата Верига. Кабел без Верига, с отворен край или откъснат от Таблото не захранва нищо, а на обекта не е ясно какво носи.',
    fix: 'Изберете Веригата на Кабела в „Свойства“ и проверете, че Кабелите от Таблото до него са на същата Верига. Кабел с отворен край довлечете до устройство или изтрийте.',
  },
  {
    id: 'Л2', title: 'Консуматор на две Вериги', level: 'error', kind: 'logical', source: LOGIC,
    why: 'Лампа или гнездо, до което стигат Кабели от две Вериги, събира две фази или два защитни апарата в една кутия: при изключване на единия автомат консуматорът остава под напрежение. Ключът е изключение, защото може да управлява групи от различни Вериги.',
    fix: 'Сменете Веригата на един от Кабелите в „Свойства“, така че всички Кабели до консуматора да са на една Верига.',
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
  {
    id: 'Т1', title: 'Трасе в стена, което не е хоризонтално или вертикално', level: 'error', kind: 'normative',
    source: { doc: N3, clause: 'чл. 1717, ал. 2', quote: 'В мазилката и под нея проводниците се полагат в прави хоризонтални и вертикални направления.' },
    why: 'Кабел в стена, положен наклонено, не може да се намери по-късно: който пробива стената, очаква кабелите само хоризонтално или вертикално от устройствата и в поясите.',
    fix: 'Добавете ъглова точка, така че участъкът по стената да стане хоризонтален и вертикален. При чертане с прилепване ъгловата точка се добавя сама.',
  },
  {
    id: 'Т2', title: 'Трасе в стена извън поясите', level: 'error', kind: 'normative',
    source: { doc: N3, clause: 'чл. 1717, ал. 4', quote: 'по стени – на 200 mm от готов под или таван; покрай светлите отвори на врати прозорци – в зона до 200 mm' },
    why: 'Поясите са местата в стената, където се очакват кабели. Извън тях кабелът може да бъде пробит при окачване на рафт или картина.',
    fix: 'Преместете хоризонталния участък в пояса под тавана или над пода, а вертикалния до врата или прозорец или точно над или под Рамка или кутия.',
  },
  {
    id: 'Т3', title: 'Трасе в пода по-далеч от 150 mm от стената', level: 'error', kind: 'normative',
    source: { doc: N3, clause: 'чл. 1717, ал. 4, т. 3', quote: 'в подовите настилки – на разстояние до 150 mm от стенните панели' },
    why: 'В пода кабелът се очаква покрай стената. Посред стаята той може да бъде пробит при монтаж на настилка, мебели или прагове.',
    fix: 'Преместете точките в пода до 150 mm от стената или прекарайте Кабела по стената или тавана.',
  },
  {
    id: 'Т4', title: 'Трасе в стена извън зоните на DIN 18015-3', level: 'warning', kind: 'normative',
    source: { doc: DIN, clause: 'инсталационни зони ZW и ZS', quote: 'хоризонтални зони 15–45 cm под тавана и над пода, вертикални зони 10–30 cm до врати, прозорци и ъгли' },
    why: 'С профил DIN 18015-3 поясите са германските инсталационни зони. Те не са задължителни в България, затова нарушението е Предупреждение.',
    fix: 'Преместете хоризонталния участък в зоната 15–45 cm под тавана или над пода, а вертикалния на 10–30 cm от врата, прозорец или ъгъл, или точно над или под Рамка или кутия.',
  },
];

/** How long after the last change the Проверки run (§10 т. 4), in ms. */
export const CHECK_DELAY_MS = 300;

export function checkById(id: string): CheckDef | undefined {
  return CHECKS.find((c) => c.id === id);
}

/** The level in words, as the panel and the Ръководство write it. */
export const LEVEL_BG: Record<CheckLevel, string> = { error: 'Грешка', warning: 'Предупреждение' };
