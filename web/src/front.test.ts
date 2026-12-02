import { describe, expect, it } from 'vitest';
import { emptyProject, readProject, type Breaker, type Device, type Project } from '@electro/shared';
import { moveUnder, plus, remove } from './boards.ts';
import { renderFront } from './frontSvg.ts';
import { autoArrange, autoEnclosure, busesOf, enclosureOffers, frontDrop, frontFindings, frontHit, frontLayout, frontScene, moveInFront } from './front.ts';

/**
 * The Табло T with a главен прекъсвач Q1 and, under it, a ДТЗ for each count in `groups` with that many автомати.
 * Its Корпус is chosen, 3×12, unless `auto`.
 */
function board(groups: number[], auto = false): { P: Project; main: Breaker; rcds: Breaker[] } {
  const P = emptyProject();
  P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null, ...(auto ? {} : { enclosure: { count: 1, rows: 3, modules: 12 } }) });
  const main = plus(P, { kind: 'panel', id: 'T' }) as Breaker;
  const rcds = groups.map((n) => {
    const rcd = plus(P, { kind: 'breaker', id: main.id }) as Breaker;
    for (let i = 0; i < n; i++) plus(P, { kind: 'breaker', id: rcd.id });
    return rcd;
  });
  return { P, main, rcds };
}
const panel = (P: Project) => P.devices.find((d) => d.id === 'T') as Extract<Device, { type: 'panel' }>;
/** The rows of the Изглед отпред by the names of the Апарати. */
const rows = (P: Project) => frontLayout(P, 'T').rows.map((r) => r.items.map((i) => i.breaker.name).join(' '));

describe('the подредба from the tree', () => {
  it('puts the Апарати in the order of the tree, and a ДТЗ that does not fit in what is left of a row starts the next one with its group', () => {
    const { P } = board([5, 4]);
    // Q1 2 + F1 2 + 5 × 1 = 9 модула; F2 with 4 автомата is 6 and does not fit in the 3 left
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q4 Q5 Q6', 'F2 Q7 Q8 Q9 Q10', '']);
  });
});

/** The Апарат named `name`. */
const named = (P: Project, name: string) => P.breakers.find((b) => b.name === name)!;
/** The document still passes the schema. */
const valid = (P: Project) => { const r = readProject(JSON.parse(JSON.stringify(P))); if (!r.ok) throw new Error(JSON.stringify(r.errors)); };
/** The findings of Л8–Л10 as „Л8 Табло Т1: …“. */
const found = (P: Project) => frontFindings(P).map((f) => `${f.check} ${f.name}: ${f.detail}`);

describe('the подредба from the tree, more', () => {
  it('splits a ДТЗ whose group is wider than a row, and fills the Корпус row by row', () => {
    const { P } = board([12]);
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q4 Q5 Q6 Q7 Q8 Q9', 'Q10 Q11 Q12 Q13', '']);
  });

  it('shows the rows of a Корпус with no Апарати as empty, and no row outside it', () => {
    const P = emptyProject();
    P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null, enclosure: { count: 2, rows: 2, modules: 12 } });
    expect(frontLayout(P, 'T').rows.map((r) => r.inside)).toEqual([true, true, true, true]);
  });
});

describe('dragging in the Изглед отпред', () => {
  it('puts the Апарат before another one, and it stays there when the tree changes', () => {
    const { P, rcds } = board([3, 2]);
    expect(moveInFront(P, 'T', named(P, 'Q6').id, { row: 0, before: named(P, 'Q2').id })).toBe(true);
    expect(rows(P)).toEqual(['Q1 F1 Q6 Q2 Q3 Q4 F2 Q5', '', '']);
    // under F1 in the tree, it stays where it was dragged, and dragging did not change the tree
    expect(named(P, 'Q6').parentId).toBe(rcds[1]!.id);
    moveUnder(P, { kind: 'breaker', id: named(P, 'Q6').id }, rcds[0]!.id);
    expect(rows(P)).toEqual(['Q1 F1 Q6 Q2 Q3 Q4 F2 Q5', '', '']);
    valid(P);
  });

  it('puts the Апарат in an empty row', () => {
    const { P } = board([3]);
    expect(moveInFront(P, 'T', named(P, 'Q3').id, { row: 2, before: null })).toBe(true);
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q4', '', 'Q3']);
  });

  it('refuses a row without room for it, and changes nothing', () => {
    const { P } = board([8, 1]);
    // row 1 is Q1 F1 and 8 автомата = 12 модула
    expect(rows(P)[0]).toBe('Q1 F1 Q2 Q3 Q4 Q5 Q6 Q7 Q8 Q9');
    expect(moveInFront(P, 'T', named(P, 'Q10').id, { row: 0, before: null })).toBe(false);
    expect(panel(P).front).toBeUndefined();
  });

  it('puts a new Апарат at the first free place after its group, and a full row sends it to the next with room', () => {
    const { P, rcds } = board([2, 2]);
    moveInFront(P, 'T', rcds[1]!.id, { row: 1, before: null });
    moveInFront(P, 'T', named(P, 'Q4').id, { row: 1, before: null });
    moveInFront(P, 'T', named(P, 'Q5').id, { row: 1, before: null });
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3', 'F2 Q4 Q5', '']);
    plus(P, { kind: 'breaker', id: rcds[0]!.id });
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q6', 'F2 Q4 Q5', '']);
    // F1 full to 12 модула: the next one under it goes to the first row after with room
    for (let i = 0; i < 5; i++) plus(P, { kind: 'breaker', id: rcds[0]!.id });
    plus(P, { kind: 'breaker', id: rcds[0]!.id });
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q6 Q7 Q8 Q9 Q10 Q11', 'F2 Q4 Q5 Q12', '']);
    valid(P);
  });

  it('leaves the подредба by the tree when the Апарат is dropped where it was', () => {
    const { P } = board([3]);
    expect(moveInFront(P, 'T', named(P, 'Q3').id, { row: 0, before: named(P, 'Q4').id })).toBe(false);
    expect(panel(P).front).toBeUndefined();
  });

  it('puts a new Апарат after the last of its group, wherever it is in the tree', () => {
    const { P, rcds } = board([2, 1]);
    moveInFront(P, 'T', rcds[1]!.id, { row: 1, before: null });
    moveInFront(P, 'T', named(P, 'Q4').id, { row: 1, before: null });
    // a new автомат under F1 that comes first under it in the tree, before Q2
    const q = plus(P, { kind: 'breaker', id: rcds[0]!.id })!;
    P.breakers = [P.breakers.find((b) => b.id === q.id)!, ...P.breakers.filter((b) => b.id !== q.id)];
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q5', 'F2 Q4', '']);
  });

  it('„Подреди отново автоматично“ puts everything back by the tree', () => {
    const { P } = board([3]);
    moveInFront(P, 'T', named(P, 'Q3').id, { row: 2, before: null });
    autoArrange(P, 'T');
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q4', '', '']);
    expect(frontLayout(P, 'T').manual).toBe(false);
  });

  it('drops a deleted Апарат from the ръчни места', () => {
    const { P } = board([3]);
    moveInFront(P, 'T', named(P, 'Q3').id, { row: 2, before: null });
    remove(P, { kind: 'breaker', id: named(P, 'Q3').id });
    expect(panel(P).front).toEqual([[named(P, 'Q1').id, named(P, 'F1').id, named(P, 'Q2').id, named(P, 'Q4').id]]);
    valid(P);
  });

  it('goes back to the подредба from the tree when no Апарат with a ръчно място is left', () => {
    const { P, main } = board([3]);
    moveInFront(P, 'T', named(P, 'Q3').id, { row: 2, before: null });
    remove(P, { kind: 'breaker', id: main.id });
    expect(panel(P).front).toBeUndefined();
    expect(frontLayout(P, 'T').manual).toBe(false);
  });
});

describe('Л8, Л9 and Л10', () => {
  it('Л8: rows outside the Корпус, with the smallest Корпуси that are enough', () => {
    const { P } = board([10, 10, 10, 10]);
    // 2 + 4 × 12 = 50 модула; each group of 12 takes a row of its own, so Q1 is alone on the first
    expect(found(P)).toEqual(['Л8 Табло Т1: 50 DIN модула в Корпус 3×12; 2 реда извън Корпуса']);
    expect(frontLayout(P, 'T').rows.map((r) => r.inside)).toEqual([true, true, true, false, false]);
    expect(enclosureOffers(P, 'T')).toEqual([{ count: 1, rows: 4, modules: 18 }, { count: 2, rows: 2, modules: 18 }, { count: 2, rows: 3, modules: 12 }]);
  });

  it('Л8: a row wider than the Корпус after a smaller Корпус is chosen', () => {
    const { P } = board([8]);
    moveInFront(P, 'T', named(P, 'Q9').id, { row: 1, before: null });
    panel(P).enclosure = { count: 1, rows: 3, modules: 8 };
    expect(found(P)).toEqual(['Л8 Табло Т1: 12 DIN модула в Корпус 3×8; ред 1: 11 > 8 модула', 'Л10 Апарат F1: Q9 на друг ред']);
  });

  it('Л9: fewer than 20 % of the places free, and the threshold from the settings', () => {
    const { P } = board([8, 10, 3]);
    // Q1 2 + F1 10 | F2 12 | F3 5 = 29 of 36: 7 free, 19 %
    expect(found(P)).toEqual(['Л9 Табло Т1: свободни 7 от 36 места (19 %) < 20 %']);
    P.settings.spareShare = 0.15;
    expect(found(P)).toEqual([]);
  });

  it('Л10: an Апарат of a ДТЗ on another row or a stranger between them, and the шина is dashed', () => {
    const { P } = board([3, 1]);
    moveInFront(P, 'T', named(P, 'Q3').id, { row: 1, before: null });
    expect(found(P)).toEqual(['Л10 Апарат F1: Q3 на друг ред']);
    moveInFront(P, 'T', named(P, 'Q3').id, { row: 0, before: named(P, 'Q5').id });
    expect(found(P)).toEqual(['Л10 Апарат F1: между тях е F2', 'Л10 Апарат F2: между тях е Q3']);
    const r0 = frontLayout(P, 'T').rows[0]!;
    expect(busesOf(P, r0).map((b) => [b.rcd.name, b.from, b.to, b.whole])).toEqual([['F1', 2, 6, false], ['F2', 6, 8, false]]);
  });

  it('the шина of a ДТЗ by the tree covers its whole group', () => {
    const { P } = board([3]);
    expect(busesOf(P, frontLayout(P, 'T').rows[0]!).map((b) => [b.rcd.name, b.from, b.to, b.whole])).toEqual([['F1', 2, 7, true]]);
  });
});

describe('the sheet', () => {
  it('finds the Апарат under the pointer, the Табло around it, and where a drop goes', () => {
    const { P } = board([3]);
    const scene = frontScene(P);
    // the first row starts at (PAD, HEAD + PAD) = (1, 4), the Апарати 1,4 lower: Q1 at 1–3, F1 3–5, Q2 5–6
    expect(frontHit(scene, { x: 5.5, y: 7 })).toEqual({ kind: 'breaker', id: named(P, 'Q2').id });
    expect(frontHit(scene, { x: 4.5, y: 7 })).toEqual({ kind: 'breaker', id: named(P, 'F1').id });
    expect(frontHit(scene, { x: 12, y: 15 })).toEqual({ kind: 'device', id: 'T' });
    expect(frontHit(scene, { x: 40, y: 7 })).toBeNull();
    expect(frontDrop(scene, 'T', { x: 5.2, y: 7 })).toEqual({ row: 0, before: named(P, 'Q2').id });
    expect(frontDrop(scene, 'T', { x: 11, y: 7 })).toEqual({ row: 0, before: null });
    expect(frontDrop(scene, 'T', { x: 3, y: 11 })).toEqual({ row: 1, before: null });
  });
});

describe('the Изглед отпред drawn', () => {
  const colors = { paper: '#fff', gm: '#eee', gM: '#ddd', fg: '#000', muted: '#888', wall: '#333', wall3: '#333', acc: '#00f', dev: '#fafafa', floor: '#fff', bad: '#f00', warn: '#fa0', font: 'sans', mono: 'mono' };
  const draw = (P: Project, sel: { kind: 'breaker' | 'circuit' | 'device'; id: string } | null) => renderFront({ S: P, view: { s: 30, ox: 0, oy: 0 }, W: 800, H: 600, colors, sel });
  const lit = (svg: string) => [...svg.matchAll(/class="ap sel" data-breaker="([^"]+)"/g)].map((m) => m[1]);

  it('lights the Апарат selected in the tree, and the автомат of a selected Верига', () => {
    const { P } = board([2]);
    const q2 = named(P, 'Q2');
    const v = plus(P, { kind: 'breaker', id: q2.id })!;
    expect(lit(draw(P, { kind: 'breaker', id: named(P, 'F1').id }))).toEqual([named(P, 'F1').id]);
    expect(lit(draw(P, { kind: 'circuit', id: v.id }))).toEqual([q2.id]);
    expect(draw(P, { kind: 'device', id: 'T' })).toContain('class="enclosure sel"');
  });

  it('draws the rows outside the Корпус in a red frame „извън Корпуса“', () => {
    const { P } = board([10, 10, 10, 10]);
    const svg = draw(P, null);
    expect(svg).toContain('class="outside"');
    expect(svg).toContain('извън Корпуса');
  });
});

describe('the automatic Корпус', () => {
  it('is the smallest usual one that is enough, with the reserve of Л9, while none is chosen', () => {
    const { P } = board([5, 4], true);
    // 15 модула in 2 rows of 12; 1×18 has room but leaves 3 of 18 free, under 20 %
    expect(frontLayout(P, 'T')).toMatchObject({ enclosure: { count: 1, rows: 2, modules: 12 }, auto: true });
    expect(rows(P)).toEqual(['Q1 F1 Q2 Q3 Q4 Q5 Q6', 'F2 Q7 Q8 Q9 Q10']);
  });

  it('is the smallest of all for a Табло without Апарати', () => {
    const P = emptyProject();
    P.devices.push({ id: 'T', type: 'panel', name: 'Т1', wallId: null, x: 0, y: 0, z: null });
    expect(autoEnclosure(P, 'T')).toEqual({ count: 1, rows: 1, modules: 4 });
  });

  it('gives no Л8 and no Л9 while it is enough, and a chosen Корпус does', () => {
    const { P } = board([8, 10, 3], true);
    expect(found(P)).toEqual([]);
    panel(P).enclosure = { count: 1, rows: 3, modules: 12 };
    expect(frontLayout(P, 'T').auto).toBe(false);
    expect(found(P)).toEqual(['Л9 Табло Т1: свободни 7 от 36 места (19 %) < 20 %']);
  });

  it('is the largest when none is enough, and Л8 shows it', () => {
    const { P } = board(Array(12).fill(10), true);
    // Q1 2 + 12 groups of 12 = 146 > 144 модула of 2 Корпуса 4×18; a group a row: 12 rows, 4 outside
    expect(found(P)).toEqual(['Л8 Табло Т1: 146 DIN модула в 2 Корпуса 4×18; 4 реда извън Корпуса']);
  });

  it('follows the ръчни места: a dragged Апарат that needs another row is counted in it', () => {
    const { P } = board([5, 4], true);
    moveInFront(P, 'T', named(P, 'Q10').id, { row: 1, before: null });
    expect(frontLayout(P, 'T').enclosure).toEqual({ count: 1, rows: 2, modules: 12 });
    // a third row by hand: 2 rows of 12 are no longer enough
    expect(moveInFront(P, 'T', named(P, 'Q10').id, { row: 2, before: null })).toBe(true);
    expect(frontLayout(P, 'T').enclosure).toEqual({ count: 1, rows: 3, modules: 12 });
  });
});
