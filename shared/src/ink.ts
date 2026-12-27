// The colours and fonts the drawings are made with. On screen the app reads them from its CSS
// (web/src/theme.ts); where there is no CSS, on paper and in the pictures of the server, they are these.
import type { CheckMark } from './validate.ts';

export interface Ink { paper: string; gm: string; gM: string; fg: string; muted: string; wall: string; wall3: string; acc: string; dev: string; floor: string; bad: string; warn: string; font: string; mono: string }

/** The app in its light theme: the values of `:root` in web/src/style.css, which a test keeps the same. */
export const LIGHT_INK: Ink = {
  paper: '#f4f5f7', gm: '#e1e4e9', gM: '#c3c9d2', fg: '#1d232c', muted: '#5f6977', wall: '#3a414b', wall3: '#dde1e7',
  acc: '#f08a24', dev: '#ffffff', floor: '#e4e0d8', bad: '#c23b3b', warn: '#c9741c',
  font: '"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
  mono: '"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace',
};

/** The colours of the Пакет за изпълнение: black on white, the Cables in their own colour. */
export const PRINT_INK: Ink = {
  paper: '#ffffff', gm: 'none', gM: 'none', fg: '#111111', muted: '#666666', wall: '#222222', wall3: '#dddddd',
  acc: '#111111', dev: '#ffffff', floor: '#f2f2f2', bad: '#c62828', warn: '#c9741c',
  font: '"Noto Sans",sans-serif', mono: '"Noto Sans",sans-serif',
};

/** The green of a Проверка that holds on the Пакет, as `.ok` in package.css. */
export const PRINT_OK = '#2e7d32';

/**
 * The yellow of a Нерешена стойност (§11 т. 4): the dot on its object and its field. The same in light
 * and dark, as the yellow of the Пакет; the outline is for the Проверки.
 */
export const UNRESOLVED_YELLOW = '#ffd21f';

/** The colour of a mark of the Проверки (§10 т. 6): red Грешка, yellow Предупреждение, grey Прието отклонение. */
export function markColour(m: CheckMark, c: Pick<Ink, 'bad' | 'warn' | 'muted'>): string {
  return m === 'error' ? c.bad : m === 'warning' ? c.warn : c.muted;
}
