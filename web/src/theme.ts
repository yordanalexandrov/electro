import { markColour as inkOf, type Ink } from '@electro/shared/ink.ts';
import type { CheckMark } from '@electro/shared/validate.ts';
export { PRINT_INK, PRINT_OK, UNRESOLVED_YELLOW } from '@electro/shared/ink.ts';
// Theme colours, read from the CSS custom properties.
function css(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export const C: Ink = { paper: '', gm: '', gM: '', fg: '', muted: '', wall: '', wall3: '', acc: '', dev: '', floor: '', bad: '', warn: '', font: '', mono: '' };
export function readColors(): void {
  Object.assign(C, { paper: css('--paper'), gm: css('--grid-minor'), gM: css('--grid-major'), fg: css('--fg'), muted: css('--muted'), wall: css('--wall'), wall3: css('--wall3'), acc: css('--accent'), dev: css('--device-fill'), floor: css('--floor'), bad: css('--bad'), warn: css('--warn'), font: css('--font'), mono: css('--mono') });
}

/** The colour of a mark of the Проверки, in the colours on screen unless said. */
export const markColour = (m: CheckMark, c: Pick<Ink, 'bad' | 'warn' | 'muted'> = C): string => inkOf(m, c);
