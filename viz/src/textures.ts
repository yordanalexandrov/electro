// The pictures of the floors in „Отвътре“ (spec #161), drawn here: nothing is loaded for them. Each repeats, and is as big
// as so many metres of the floor.
import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';

/** The side of a picture, px. */
const SIDE = 1024;
/** The same numbers every time, 0..1: a floor does not change when it is drawn anew. */
function numbers(seed: number): () => number { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function picture(metres: number, draw: (g: CanvasRenderingContext2D, next: () => number) => void): CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = SIDE;
  const g = c.getContext('2d'); if (g) draw(g, numbers(7));
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.set(1 / metres, 1 / metres); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
/** Паркет: boards 14 cm wide and up to 1,1 m long, each of a shade of its own, along x. */
export const parquet = (): CanvasTexture => picture(1.12, (g, next) => {
  const rows = 8, h = SIDE / rows;
  for (let r = 0; r < rows; r++) {
    const start = next() * SIDE, cut = SIDE * (0.45 + next() * 0.2);
    // two boards in a row; what goes over the right edge comes in from the left
    for (const [from, long] of [[start, cut], [start + cut, SIDE - cut]] as const) {
      const hue = 29 + next() * 4, sat = 33 + next() * 8, light = 53 + next() * 11, grain = Array.from({ length: 26 }, () => [next(), next(), next(), next()] as const);
      for (const x of [from - SIDE, from, from + SIDE]) {
        g.save(); g.beginPath(); g.rect(x, r * h, long, h); g.clip();
        g.fillStyle = `hsl(${hue} ${sat}% ${light}%)`; g.fillRect(x, r * h, long, h);
        for (const [a, b, c, d] of grain) { g.fillStyle = `rgba(84,50,20,${0.03 + c * 0.09})`; g.fillRect(x + a * long - 60, r * h + b * h, 120 + d * 380, 1 + c * 2); }
        g.fillStyle = 'rgba(64,40,20,.55)'; g.fillRect(x, r * h, 2, h); g.fillRect(x, r * h, long, 2);
        g.restore();
      }
    }
  }
});
/** Плочки of 60 × 60 cm with a joint between them. */
export const tiles = (): CanvasTexture => picture(1.2, (g, next) => {
  g.fillStyle = '#8b867d'; g.fillRect(0, 0, SIDE, SIDE);
  const half = SIDE / 2, joint = 5;
  for (const i of [0, 1]) for (const j of [0, 1]) {
    // each a little lighter or darker than the next
    g.fillStyle = `hsl(38 9% ${77 + next() * 5}%)`; g.fillRect(i * half + joint / 2, j * half + joint / 2, half - joint, half - joint);
  }
});
