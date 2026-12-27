import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LIGHT_INK } from '@electro/shared/ink.ts';

it('the pictures of the server are in the light theme of the app', () => {
  const root = /:root\{([\s\S]*?)\n\}/.exec(readFileSync(new URL('./style.css', import.meta.url), 'utf8'))![1]!;
  const css = (name: string) => new RegExp(`--${name}:([^;]+);`).exec(root)?.[1];
  expect(LIGHT_INK).toEqual({
    paper: css('paper'), gm: css('grid-minor'), gM: css('grid-major'), fg: css('fg'), muted: css('muted'), wall: css('wall'), wall3: css('wall3'),
    acc: css('accent'), dev: css('device-fill'), floor: css('floor'), bad: css('bad'), warn: css('warn'), font: css('font'), mono: css('mono'),
  });
});
