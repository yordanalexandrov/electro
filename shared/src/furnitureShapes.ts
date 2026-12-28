// The shapes of the мебели in „Отвътре“ (spec #161): a мебел with a known name is a few boxes in its own size, as it is
// turned; the others stay one box. What they are of is only a `Finish`. Pure functions of the мебел.
import type { Furniture } from './index.ts';
import type { Block, Finish } from './visualization.ts';

/**
 * A part of a мебел: from and to along its width from the left, along its depth from its back, and up from the floor, m.
 * A piece of Sweet Home 3D faces +y at angle 0, so its back is −y, turned by `a`.
 */
interface FurniturePart { finish: Finish; x: [number, number]; y: [number, number]; z: [number, number]; round?: Block['round'] }
type Shape = (w: number, d: number, h: number) => FurniturePart[];

/** The parts of a мебел, or null when its name is not known or it is too small for a shape. */
export function furnitureParts(f: Furniture): Block[] | null {
  if (NOT_KNOWN.test(f.name) || Math.min(f.w, f.d) < 0.15 || f.h < 0.1) return null;
  const shape = SHAPES.find(([name]) => name.test(f.name))?.[1], a = f.a ?? 0, c = Math.cos(a), n = Math.sin(a);
  return shape?.(f.w, f.d, f.h).map(({ finish, x, y, z, round }): Block => {
    const u = (x[0] + x[1] - f.w) / 2, v = (y[0] + y[1] - f.d) / 2;
    return { of: 'furniture', finish, x: f.x + u * c - v * n, y: f.y + u * n + v * c, a, w: x[1] - x[0], d: y[1] - y[0], z0: z[0], z1: z[1], ...(round ? { round } : {}) };
  }) ?? null;
}

const part = (finish: Finish, x: [number, number], y: [number, number], z: [number, number], round?: Block['round']): FurniturePart => ({ finish, x, y, z, ...(round ? { round } : {}) });
/** `n` equal places from `from` to `to`, with a gap of `gap` between them. */
const places = (n: number, from: number, to: number, gap: number): [number, number][] =>
  Array.from({ length: n }, (_, i) => { const each = (to - from) / n; return [from + i * each + (i ? gap / 2 : 0), from + (i + 1) * each - (i < n - 1 ? gap / 2 : 0)]; });
/** Four legs of a side `t` in the corners, up to `h`. */
const legs = (finish: Finish, w: number, d: number, t: number, h: number): FurniturePart[] =>
  [[0, t], [w - t, w]].flatMap((x) => [[0, t], [d - t, d]].map((y) => part(finish, x as [number, number], y as [number, number], [0, h])));

const sofa: Shape = (w, d, h) => {
  const back = Math.min(0.22, d * 0.3), arm = Math.min(0.2, w * 0.12), seat = Math.min(0.42, h * 0.55), foot = Math.min(0.06, h * 0.1), soft = seat - Math.min(0.13, seat * 0.35);
  const cushion = Math.min(0.42, (w - 2 * arm) * 0.3), thick = Math.min(0.14, (d - back) * 0.3), top = seat + (h - seat) * 0.85;
  return [
    part('dark', [arm / 2, w - arm / 2], [back / 2, d - 0.05], [0, foot]), part('fabric', [arm, w - arm], [back, d - 0.02], [foot, soft]),
    part('fabric', [0, w], [0, back], [foot, h]), ...[0, w - arm].map((x) => part('fabric', [x, x + arm], [back, d], [foot, seat + (h - seat) * 0.5])),
    ...places(Math.max(1, Math.round((w - 2 * arm) / 0.8)), arm, w - arm, 0.012).map((x) => part('fabric', x, [back, d], [soft, seat])),
    ...[arm + 0.03, w - arm - 0.03 - cushion].map((x) => part('cushion', [x, x + cushion], [back, back + thick], [seat, top])),
  ];
};
const bed: Shape = (w, d, h) => {
  // one put along the wall by its long side has its head on the left
  if (w > d * 1.2) return bed(d, w, h).map((p) => ({ ...p, x: p.y, y: p.x }));
  const board = Math.min(0.06, d * 0.05), frame = Math.min(0.28, h * 0.5), pillow = Math.min(0.12, h * 0.16), top = Math.min(0.5, h - pillow), edge = Math.min(0.03, w * 0.03);
  const long = Math.min(0.42, d * 0.22), from = board + 0.06;
  return [
    part('wood', [0, w], [0, board], [0, h]), part('wood', [0, w], [board, d], [0, frame]), part('linen', [edge, w - edge], [board, d - edge], [frame, top - 0.02]),
    part('blanket', [edge / 2, w - edge / 2], [Math.min(d * 0.4, from + long + 0.12), d - edge / 2], [frame, top]),
    ...places(w > 1.2 ? 2 : 1, w * 0.06, w * 0.94, 0.08).map((x) => part('linen', x, [from, from + long], [top - 0.02, top - 0.02 + pillow])),
  ];
};
const table: Shape = (w, d, h) => {
  const top = Math.min(0.04, h * 0.1), leg = Math.min(0.06, Math.min(w, d) * 0.15);
  return [part('wood', [0, w], [0, d], [h - top, h]), ...legs('wood', w, d, leg, h - top)];
};
const chair: Shape = (w, d, h) => {
  const seat = Math.min(0.47, h * 0.6), top = Math.min(0.05, seat * 0.2), leg = Math.min(0.04, Math.min(w, d) * 0.12);
  return [
    ...legs('dark', w, d, leg, seat - top), part('fabric', [0, w], [0, d], [seat - top, seat]),
    ...[0, w - leg].map((x) => part('dark', [x, x + leg], [0, leg], [seat, h])), part('fabric', [leg, w - leg], [0, leg], [seat + (h - seat) * 0.4, h]),
  ];
};
/** A body with doors on its front, as wide as a door is, and a handle on each. */
const cupboard = (body: Finish, door: Finish): Shape => (w, d, h) => {
  const thick = Math.min(0.02, d * 0.1), grip = Math.min(0.015, d * 0.08), front = d - thick - grip, base = Math.min(0.06, h * 0.1), n = Math.max(1, Math.round(w / 0.5));
  const long = Math.min(0.3, h * 0.25), middle = h > 1.4 ? 1.05 : h * 0.72;
  return [
    part('dark', [0.01, w - 0.01], [0, front - 0.03], [0, base]), part(body, [0, w], [0, front], [base, h]),
    ...places(n, 0.004, w - 0.004, 0.006).flatMap((x, i) => {
      // two doors side by side open from the middle between them
      const left = i % 2 === 1 || n === 1, at = left ? x[0] + 0.03 : x[1] - 0.045;
      return [part(door, x, [front, front + thick], [base + 0.004, h - 0.004]), part('dark', [at, at + 0.015], [front + thick, d], [middle - long / 2, middle + long / 2])];
    }),
  ];
};
const fridge: Shape = (w, d, h) => {
  const grip = Math.min(0.03, d * 0.08), front = d - grip, seam = h * 0.36, long = Math.min(0.35, h * 0.2);
  return [
    part('metal', [0, w], [0, front - 0.006], [0, seam - 0.004]), part('metal', [0, w], [0, front], [seam + 0.004, h]), part('metal', [0, w], [front - 0.006, front], [0.05, seam - 0.004]),
    part('dark', [0.004, w - 0.004], [0, front - 0.01], [seam - 0.004, seam + 0.004]),
    part('dark', [0.05, 0.07], [front, d], [seam + 0.05, seam + 0.05 + long]), part('dark', [0.05, 0.07], [front, d], [seam - 0.05 - long * 0.7, seam - 0.05]),
  ];
};
const washer: Shape = (w, d, h) => {
  const out = Math.min(0.03, d * 0.06), front = d - out, r = Math.min(0.2, w * 0.33, h * 0.26), x = w / 2, z = h * 0.46, strip = h * 0.86;
  return [
    part('plate', [0, w], [0, front], [0, h]), part('metal', [x - r, x + r], [front, front + out / 2], [z - r, z + r], 'd'), part('dark', [x - r * 0.78, x + r * 0.78], [front, d], [z - r * 0.78, z + r * 0.78], 'd'),
    part('recess', [w * 0.08, w * 0.34], [front, front + 0.004], [strip, h * 0.95]), part('dark', [w * 0.6, w * 0.9], [front, front + 0.004], [strip, h * 0.95]),
  ];
};
const cooker: Shape = (w, d, h) => {
  const glass = Math.min(0.03, h * 0.2), out = Math.min(0.03, d * 0.06), front = d - out, r = Math.min(w, d) * 0.15;
  const ring = [0.29, 0.71].flatMap((i) => [0.29, 0.71].flatMap((j) => ([['recess', r, h - 0.001], ['dark', r - Math.min(0.01, r * 0.1), h]] as const)
    .map(([finish, r, z]) => part(finish, [w * i - r, w * i + r], [d * j - r, d * j + r], [h - 0.002, z], 'z'))));
  return [
    part('plate', [0, w], [0, h > 0.4 ? front : d], [0, h - glass]), part('dark', [0, w], [0, d], [h - glass, h - 0.002]), ...ring,
    ...(h > 0.4 ? [part('dark', [w * 0.08, w * 0.92], [front, front + out * 0.3], [h * 0.2, h * 0.72]), part('metal', [w * 0.12, w * 0.88], [front, d], [h * 0.75, h * 0.75 + 0.02])] : []),
  ];
};
const sink: Shape = (w, d, h) => {
  // the tap is a part of its height
  const tap = Math.min(0.16, h * 0.2), top = h - tap, slab = Math.min(0.04, top * 0.2), t = Math.min(0.03, w * 0.04), x = w / 2, bowl = Math.min(0.55, w * 0.76) / 2, y: [number, number] = [d * 0.24, d * 0.88];
  return [
    part('dark', [0.01, w - 0.01], [0, d - 0.06], [0, 0.05]), part('wood', [0, w], [0, d - 0.03], [0.05, top - slab]), ...places(w > 0.6 ? 2 : 1, 0.004, w - 0.004, 0.006).map((p) => part('linen', p, [d - 0.03, d - 0.012], [0.06, top - slab - 0.01])),
    part('plate', [0, w], [0, d], [top - slab, top]), part('metal', [x - bowl, x + bowl], y, [top, top + 0.004]), part('recess', [x - bowl + 0.02, x + bowl - 0.02], [y[0] + 0.02, y[1] - 0.02], [top + 0.004, top + 0.005]),
    part('metal', [x - t / 2, x + t / 2], [d * 0.1, d * 0.1 + t], [top, h]), part('metal', [x - t / 2, x + t / 2], [d * 0.1 + t, d * 0.4], [h - t * 0.7, h]),
  ];
};
const bath: Shape = (w, d, h) => {
  const t = Math.min(0.07, Math.min(w, d) * 0.12), bottom = h * 0.2;
  return [
    part('plate', [t, w - t], [t, d - t], [0, bottom]), ...[[0, t], [w - t, w]].map((x) => part('plate', x as [number, number], [0, d], [0, h])),
    ...[[0, t], [d - t, d]].map((y) => part('plate', [t, w - t], y as [number, number], [0, h])),
  ];
};

/** A word that starts so, in capital or small letters: „Маса“ and „холна масичка“, but no „масажор“. */
const word = (starts: string): RegExp => new RegExp(`(^|[^\\p{L}])(${starts})`, 'iu');
/** A лампа named after what it stands on is not that. */
const NOT_KNOWN = word('ламп|lamp');
/** The known names, in Bulgarian and as Sweet Home 3D has them in English. The first that fits counts: „Шкаф с мивка“ is a мивка. */
const SHAPES: readonly [RegExp, Shape][] = [
  [word('диван|канапе|sofa|couch'), sofa], [word('легл|спалня|bed(?!side|room)'), bed],
  [word('мивк|умивалник|sink|washbasin'), sink], [word('котлон|cooktop|hob(?!by)|cooker'), cooker],
  [word('хладилник|fridge|refrigerator'), fridge], [word('пералн|washing machine|washer'), washer],
  // not „ванна“ or „ваничка“, which is the tray of a душ
  [word('вана|bath(?!room)|tub'), bath],
  [word('гардероб|wardrobe'), cupboard('linen', 'wood')], [word('шкаф|cupboard|cabinet'), cupboard('wood', 'linen')],
  [word('маса(?!ж)|маси(?!в)|table(?!t)|desk'), table], [word('стол(?!ов[^е])|chair'), chair],
];
