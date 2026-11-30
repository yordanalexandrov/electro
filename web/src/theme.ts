// Theme colours, read from the CSS custom properties.
function css(name: string): string { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
export const C = { paper: '', gm: '', gM: '', fg: '', muted: '', wall: '', wall3: '', acc: '', dev: '', floor: '', font: '', mono: '' };
export function readColors(): void {
  Object.assign(C, { paper: css('--paper'), gm: css('--grid-minor'), gM: css('--grid-major'), fg: css('--fg'), muted: css('--muted'), wall: css('--wall'), wall3: css('--wall3'), acc: css('--accent'), dev: css('--device-fill'), floor: css('--floor'), font: css('--font'), mono: css('--mono') });
}
