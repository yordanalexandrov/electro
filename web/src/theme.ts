import type { CheckMark } from './validate.ts';
// Theme colours, read from the CSS custom properties.
function css(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export const C = { paper: '', gm: '', gM: '', fg: '', muted: '', wall: '', wall3: '', acc: '', dev: '', floor: '', bad: '', warn: '', font: '', mono: '' };
export function readColors(): void {
  Object.assign(C, { paper: css('--paper'), gm: css('--grid-minor'), gM: css('--grid-major'), fg: css('--fg'), muted: css('--muted'), wall: css('--wall'), wall3: css('--wall3'), acc: css('--accent'), dev: css('--device-fill'), floor: css('--floor'), bad: css('--bad'), warn: css('--warn'), font: css('--font'), mono: css('--mono') });
}

/** The colour of a mark of the Проверки (§10 т. 6): red Грешка, yellow Предупреждение, grey Прието отклонение. */
export function markColour(m: CheckMark, c: Pick<typeof C, 'bad' | 'warn' | 'muted'> = C): string {
  return m === 'error' ? c.bad : m === 'warning' ? c.warn : c.muted;
}
