import type { CheckMark } from '@electro/shared/validate.ts';
// Theme colours, read from the CSS custom properties.
function css(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export const C = { paper: '', gm: '', gM: '', fg: '', muted: '', wall: '', wall3: '', acc: '', dev: '', floor: '', bad: '', warn: '', font: '', mono: '' };
export function readColors(): void {
  Object.assign(C, { paper: css('--paper'), gm: css('--grid-minor'), gM: css('--grid-major'), fg: css('--fg'), muted: css('--muted'), wall: css('--wall'), wall3: css('--wall3'), acc: css('--accent'), dev: css('--device-fill'), floor: css('--floor'), bad: css('--bad'), warn: css('--warn'), font: css('--font'), mono: css('--mono') });
}

/**
 * The yellow of a Нерешена стойност (§11 т. 4): the dot on its object and its field. The same in light
 * and dark, as the yellow of the Пакет; the outline is for the Проверки.
 */
export const UNRESOLVED_YELLOW = '#ffd21f';

/** The colours of the Пакет за изпълнение: black on white, the Cables in their own colour. */
export const PRINT_INK: typeof C = {
  paper: '#ffffff', gm: 'none', gM: 'none', fg: '#111111', muted: '#666666', wall: '#222222', wall3: '#dddddd',
  acc: '#111111', dev: '#ffffff', floor: '#f2f2f2', bad: '#c62828', warn: '#c9741c',
  font: '"Noto Sans",sans-serif', mono: '"Noto Sans",sans-serif',
};

/** The green of a Проверка that holds on the Пакет, as `.ok` in package.css. */
export const PRINT_OK = '#2e7d32';

/** The colour of a mark of the Проверки (§10 т. 6): red Грешка, yellow Предупреждение, grey Прието отклонение. */
export function markColour(m: CheckMark, c: Pick<typeof C, 'bad' | 'warn' | 'muted'> = C): string {
  return m === 'error' ? c.bad : m === 'warning' ? c.warn : c.muted;
}
