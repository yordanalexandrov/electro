import { describe, expect, it } from 'vitest';
import { SIDE, sideAfterDrag, sideShown } from './sideWidth.ts';

describe('Ширина на страничния панел', () => {
  it('follows the drag', () => {
    expect(sideAfterDrag(512.4, 1440)).toBe(512);
  });
  it('is never narrower than it can be read in, and folds when dragged well under that', () => {
    expect(sideAfterDrag(SIDE.min - 20, 1440)).toBe(SIDE.min);
    expect(sideAfterDrag(SIDE.min / 2 - 1, 1440)).toBe(0);
    expect(sideAfterDrag(-50, 1440)).toBe(0);
  });
  it('leaves room for the drawing', () => {
    expect(sideAfterDrag(5000, 1440)).toBe(1440 - SIDE.stage);
    expect(sideShown(900, 1000)).toBe(1000 - SIDE.stage);
  });
  it('is shown as it was kept, in a window big enough for it', () => {
    expect(sideShown(900, 1920)).toBe(900);
    expect(sideShown(0, 1920)).toBe(0);
  });
  it('is the ordinary one when nothing that makes sense was kept', () => {
    for (const v of [null, NaN, -3]) expect(sideShown(v, 1440)).toBe(SIDE.usual);
  });
});
