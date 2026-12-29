import { inflateSync } from 'node:zlib';
import type { Project } from '@electro/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMcp, type McpTest } from './testClient.ts';

let t: McpTest, id: string;
beforeEach(async () => {
  t = await startMcp();
  id = (await t.api('POST', '/api/projects', { name: 'Пример', from: 'sample' })).id;
  await change((P) => {
    P.layout.rooms = [
      { id: 'r1', name: 'Дневна', kind: 'living', bonding: false, pts: [[0, 0], [4.5, 0], [4.5, 3.5], [0, 3.5]] },
      { id: 'r3', name: 'Кухня', kind: 'kitchen', bonding: false, pts: [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]] },
    ];
  });
});
afterEach(() => t.close());

/** Changes the Project as the browser does. */
async function change(edit: (P: Project) => void): Promise<void> {
  const { data, rev } = await t.api('GET', `/api/projects/${id}`);
  edit(data);
  await t.api('PUT', `/api/projects/${id}`, { data, baseRev: rev });
}

/** The size of a PNG whose pixels unpack to that size. */
function sizeOf(png: Buffer): { width: number; height: number } {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20), idat: Buffer[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)));
  }
  const channels = { 2: 3, 6: 4 }[png[25]!]!;
  expect(inflateSync(Buffer.concat(idat))).toHaveLength((width * channels + 1) * height);
  return { width, height };
}

async function view(args: object = {}) {
  const res = await t.call('render_view', { project: id, ...args });
  expect(res.refused, res.text).toBe(false);
  expect(res.pictures).toHaveLength(1);
  return { ...res, png: res.pictures[0]! };
}

describe('render_view', () => {
  it('shows the whole План, its longer side 1568 px', async () => {
    const { png, data } = await view();
    // the flat is 8 × 6 m, with 0.5 m around it: 9 × 7
    expect(sizeOf(png)).toEqual({ width: 1568, height: Math.round(1568 * 7 / 9) });
    expect(data.изглед).toBe('План');
  });

  it('shows the План of one Стая', async () => {
    const { png, data } = await view({ room: 'Дневна' });
    expect(sizeOf(png)).toEqual({ width: 1568, height: Math.round(1568 * 4.5 / 5.5) });
    expect(data.Стая).toBe('Дневна');
  });

  it('shows a wall unfolded, only its stretch along the Стая', async () => {
    // С1 is 8 m; 4.5 m of it are in the Дневна, 2.6 m high, with 40 px around them
    const { png, data } = await view({ wall: 'С1', room: 'Дневна' });
    expect(sizeOf(png)).toEqual({ width: 1568, height: Math.round(1488 * 2.6 / 4.5) + 80 });
    expect(data).toMatchObject({ изглед: 'Разгъвка', стена: 'С1', Стая: 'Дневна', 'от началото на стената, m': { 'ляв край': 0, 'десен край': 4.5 } });
  });

  it('asks for the Стая when the wall has faces towards several', async () => {
    const res = await t.call('render_view', { project: id, wall: 'С5' });
    expect(res.refused).toBe(true);
    expect(res.text).toContain('Дневна');
    expect(res.text).toContain('Кухня');
    expect((await view({ wall: 'С4' })).data.Стая).toBe('Дневна');
  });

  it('refuses a Стая the wall does not face, and one that is not there', async () => {
    const res = await t.call('render_view', { project: id, wall: 'С4', room: 'Кухня' });
    expect(res.refused).toBe(true);
    expect(res.text).toContain('Дневна');
    expect((await t.call('render_view', { project: id, room: 'Мазе' })).refused).toBe(true);
    expect((await t.call('render_view', { project: id, wall: 'С99' })).refused).toBe(true);
  });

  it('shows a wall no Стая is drawn along', async () => {
    expect((await view({ wall: 'С3' })).data.Стая).toBeNull();
  });

  it('does not repeat the picture as text', async () => {
    const { text, png } = await view();
    expect(text.length).toBeLessThan(1000);
    expect(text).not.toContain(png.toString('base64').slice(0, 40));
  });

  it('shows the names of the Кабели, in кирилица', async () => {
    const rename = (name: string) => change((P) => { P.cables.find((c) => c.id === 'c10')!.name = name; });
    for (const args of [{}, { room: 'Дневна' }, { wall: 'С1', room: 'Дневна' }]) {
      await rename('Жак');
      const a = (await view(args)).png;
      await rename('Щак'); // a letter the font lacks would look like any other
      expect((await view(args)).png.equals(a), JSON.stringify(args)).toBe(false);
    }
  });

  it('shows the Конструкция and marks a Грешка', async () => {
    const looks = async () => [(await view()).png, (await view({ wall: 'С1', room: 'Дневна' })).png] as const;
    let [plan, wall] = await looks();
    const differs = async (what: string, edit: (P: Project) => void, onWall = true) => {
      await change(edit);
      const [p, w] = await looks();
      expect(p.equals(plan), `${what} в Плана`).toBe(false);
      if (onWall) expect(w.equals(wall), `${what} на стената`).toBe(false);
      [plan, wall] = [p, w];
    };
    await differs('Греда', (P) => { P.beams.push({ id: 'b1', name: 'Гр1', x1: 0, y1: 0.18, x2: 4.5, y2: 0.18, w: 0.24, off: 0, depth: 0.3 }); });
    await differs('Отвор', (P) => { P.holes.push({ id: 'o1', name: 'О1', host: 'beam', hostId: 'b1', t: 0.5, z: 2.45, dia: 0.05, status: 'existing', reason: '' }); });
    await differs('Забранена зона', (P) => { P.zones.push({ id: 'z1', name: 'ЗЗ1', reason: '', on: 'wall', wallId: 'w1', side: 1, t1: 0.2, t2: 0.3, z1: 0.8, z2: 1.6 }); });
    await differs('Окачен таван', (P) => { P.ceilings.push({ id: 't1', name: 'ОТ1', pts: [[1, 1], [3, 1], [3, 3], [1, 3]], h: 2.4, insulation: false }); }, false);
    const led = { type: 'light', wallId: null, z: null, wattsPerMetre: 10, fed: 'start', driverPlace: '', ip: 'IP20', group: null } as const;
    await differs('ЛЕД лента в Профил', (P) => { P.devices.push({ ...led, id: 'led1', name: 'ЛЕД1', kind: 'profile', line: [[1.5, 2], [2.5, 2]] }); }, false);
    await differs('другият ѝ захранен край', (P) => { const d = P.devices.at(-1)!; if (d.type === 'light' && d.kind === 'profile') d.fed = 'end'; }, false);
    await differs('таван до стена', (P) => { P.ceilings.push({ id: 't2', name: 'ОТ2', pts: [[0.06, 0.06], [4.44, 0.06], [4.44, 0.9], [0.06, 0.9]], h: 2.4, insulation: false }); }, false);
    await differs('ЛЕД лента в Ниша', (P) => { P.devices.push({ ...led, id: 'led2', name: 'ЛЕД2', kind: 'niche', ceilingId: 't2', edge: 0, corners: 4, from: 0, to: 1, gap: 0.1 }); }, false);
    // a сечение too small for a контакт is a Грешка (В1), and nothing else on the drawing changes
    await differs('Грешка', (P) => { P.cables.find((c) => c.id === 'c10')!.section = 1.5; });
  });
});
