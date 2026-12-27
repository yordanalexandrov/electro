// PROTOTYPE, throwaway. Question: does Claude lay good Трасета with the planned MCP tools, and does an
// image help it correct itself? The tools as commands over the real code; the state is one JSON file.
//   node --experimental-transform-types --no-warnings server/prototype-mcp/tools.mjs <command> ['<json>']
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const R = new URL('../../', import.meta.url).pathname, W = R + 'web/src/';
const S = await import(R + 'shared/src/index.ts'), g = await import(W + 'geometry.ts'), b = await import(W + 'belts.ts'), o = await import(W + 'obstacles.ts');
const v = await import(W + 'validate.ts'), ps = await import(W + 'planSvg.ts'), el = await import(W + 'elevation.ts'), th = await import(W + 'theme.ts'), c = await import(W + 'circuits.ts'), st = await import(W + 'structure.ts');
const DIR = process.env.PROTO_DIR; if (!DIR) throw new Error('PROTO_DIR');
mkdirSync(DIR, { recursive: true });
const FILE = DIR + '/state.json', LOG = DIR + '/log.jsonl';
const SEC = { V1: 1.5, V2: 2.5, V3: 6, V4: 4 };
const ROOMS = [['Дневна', [[0, 0], [4.5, 0], [4.5, 3.2], [0, 3.2]]], ['Спалня', [[0, 3.2], [4.5, 3.2], [4.5, 6], [0, 6]]], ['Кухня', [[4.5, 0], [8, 0], [8, 3.5], [4.5, 3.5]]], ['Баня', [[4.5, 3.5], [6.3, 3.5], [6.3, 6], [4.5, 6]]], ['Антре', [[6.3, 3.5], [8, 3.5], [8, 6], [6.3, 6]]]];
export function start(keep = false) {
  const P = S.sampleProject();
  P.layout.rooms = ROOMS.map(([name, pts], i) => ({ id: 'r' + i, name, pts, kind: 'other' }));
  P.beams.push({ id: 'g1', name: 'Г1', x1: 4.5, y1: 1.1, x2: 8, y2: 1.1, w: 0.25, off: 0, depth: 0.4 });
  P.zones.push({ id: 'z1', name: 'З1', reason: 'вградена вентилация', on: 'wall', wallId: 'w5', side: -1, t1: 3.8 / 6, t2: 4.05 / 6, z1: 1.9, z2: 2.6 });
  if (!keep) P.cables = [];
  const read = S.readProject(P); if (!read.ok) throw new Error(JSON.stringify(read.errors));
  return read.project;
}
class Refused extends Error {}
const no = (m) => { throw new Refused(m); };
let P = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : start();
const save = () => writeFileSync(FILE, JSON.stringify(P));
const f2 = (x) => x.toFixed(2);
const wall = (n) => P.layout.walls.find((w) => w.name === n) ?? no(`Няма стена „${n}“.`);
const dev = (n) => { const d = P.devices.filter((x) => x.name === n); return d.length === 1 ? d[0] : no(d.length ? `Има няколко „${n}“.` : `Няма устройство „${n}“.`); };
const room = (n) => P.layout.rooms.find((r) => r.name === n) ?? no(`Няма Стая „${n}“.`);
const mid = (r) => g.polyCentroid(r.pts);
const roomsAt = (w, u, side) => { const t = u / g.wallLen(w), p = g.wallOff(w, t, side, 0.05); return P.layout.rooms.find((r) => g.inPoly(r.pts, p.x, p.y))?.name; };
const where = (p) => {
  const q = g.ptPos(P, p);
  if (p.kind === 'device') return g.devById(P, p.deviceId).name;
  if (p.kind === 'hole') return 'Отвор ' + g.holeById(P, p.holeId).name;
  if (p.kind === 'wall') { const w = g.wallById(P, p.wallId); return `${w.name}@${f2(p.t * g.wallLen(w))} h${f2(q.z)}`; }
  return `${p.kind === 'ceiling' ? 'таван' : 'под'}(${f2(q.x)}, ${f2(q.y)})`;
};
function point(x) {
  if (x.hole) return { kind: 'hole', holeId: (P.holes.find((h) => h.name === x.hole) ?? no(`Няма Отвор „${x.hole}“.`)).id };
  if (x.ceiling) return { kind: 'ceiling', x: x.ceiling[0], y: x.ceiling[1] };
  if (x.floor) return { kind: 'floor', x: x.floor[0], y: x.floor[1] };
  if (!x.wall) no('Точката е {wall, along, belt|height, room}, {ceiling:[x,y]}, {floor:[x,y]} или {hole}.');
  const w = wall(x.wall), L = g.wallLen(w);
  if (!(x.along >= 0 && x.along <= L)) no(`along за ${w.name} е между 0 и ${f2(L)}.`);
  const z = x.belt ? b.levelHeight(P, x.belt === 'ceiling' ? 'ceiling' : 'floor', null) : x.height;
  if (!(z >= 0 && z <= g.ceilH(P))) no('Липсва belt ("ceiling" | "floor") или height в метри.');
  if (!x.room) no('Точка на стена иска room: от коя Стая е лицето.');
  const m = mid(room(x.room)); return { kind: 'wall', wallId: w.id, t: x.along / L, z, side: g.sideOf(w, m.x, m.y) };
}
const on = (p) => { // the wall a point is on
  const q = p.kind === 'device' ? g.devById(P, p.deviceId) : p.kind === 'wall' ? p : null;
  return q?.wallId ? { w: g.wallById(P, q.wallId), t: q.t, side: q.side || 1, z: g.ptPos(P, p).z } : null;
};
const wp = (a, w, t, z, side) => ({ kind: 'wall', wallId: w.id, t, z, side });
/** a T-corner: the end of one wall on the length of another (the app joins only end to end) */
function tee(a, d) {
  const A = on(a), D = on(d); if (!A || !D || A.w.id === D.w.id) return null;
  for (const [E, F, rev] of [[A, D, false], [D, A, true]]) for (const t of [0, 1]) {
    const e = g.wallPt(E.w, t), pr = g.projWall(F.w, e.x, e.y); if (pr.d > 0.12) continue;
    const out = g.wallOff(E.w, t, E.side, 0), tf = Math.max(0, Math.min(1, g.projWall(F.w, out.x, out.y).t));
    const fs = g.sideOf(F.w, ...Object.values(g.wallPt(E.w, 0.5)));
    return rev ? [wp(a, A.w, tf, A.z, fs), wp(a, D.w, t, A.z, D.side)] : [wp(a, A.w, t, A.z, A.side), wp(a, D.w, tf, A.z, fs)];
  }
  return null;
}
const plain = b.cornerPoints;
function corners(a, d) {
  let r = plain(P, a, d, true);
  if (!r.length) { const t = tee(a, d); if (t) r = [...t, ...plain(P, t[1], d, true)]; }
  return r;
}
function onSurface(a, d) {
  if (a.kind === 'hole' || d.kind === 'hole') return true;
  const p = g.ptPos(P, a), q = g.ptPos(P, d), A = on(a), D = on(d), H = g.ceilH(P), h = Math.hypot(p.x - q.x, p.y - q.y);
  if (g.isCeil(P, p.z) && g.isCeil(P, q.z)) return true;
  if (p.z < 0.02 && q.z < 0.02) return true;
  if (A && D && A.w.id === D.w.id) return A.side === D.side || (h < 0.3 && Math.abs(p.z - q.z) < 0.02);
  if (A && D) return h < 0.2 && Math.abs(p.z - q.z) < 0.02; // a corner
  return h < 0.1;
}
const SKIP = /^(Р|Б|Л7$|В10в|В4|В5|В6|В7|В8)/;
const report = () => { const r = v.checkReport(P); return [...r.errors.map((x) => ['Грешка', x]), ...r.warnings.map((x) => ['Предупреждение', x])].filter(([, x]) => !SKIP.test(x.check.id)).map(([l, x]) => `${l} ${x.check.id} ${x.check.title}: ${x.name}${x.detail ? ' (' + x.detail + ')' : ''}`); };
async function lay(x) {
  const circ = P.circuits.find((q) => c.circuitLabel(P, q) === x.circuit || q.name === x.circuit) ?? no(`Няма Верига „${x.circuit}“.`);
  const gave = [{ kind: 'device', deviceId: dev(x.from).id }, ...(x.via ?? []).map(point), { kind: 'device', deviceId: dev(x.to).id }];
  const pts = [gave[0]];
  for (const d of gave.slice(1)) { pts.push(...corners(pts[pts.length - 1], d), d); }
  for (let i = 1; i < pts.length; i++) if (!onSurface(pts[i - 1], pts[i])) no(`${x.from} → ${x.to}: участъкът ${where(pts[i - 1])} → ${where(pts[i])} не лежи на стена, таван или под. Добави точка между тях.`);
  const notes = [];
  const pick = (cr, ways) => {
    const ok = ways.filter((w) => !w.check).sort((p, q) => p.total - q.total)[0];
    const list = ways.map((w) => `${w.label} (${f2(w.total)} м${w.check ? ', ' + w.check : ''})`).join('; ');
    if (!ok) no(`${x.from} → ${x.to}: ${o.obstacleName(P, cr)} няма допустим обход. Възможности: ${list}`);
    notes.push(`${o.obstacleName(P, cr)}: ${ok.label}`); return ok;
  };
  const done = await o.walkCrossings(P, { name: '?', points: pts, segments: [] }, 0, { problemsOnly: false, auto: (cr, w) => { if (w.check) no(`${x.from} → ${x.to}: ${o.obstacleName(P, cr)}: само ${w.label} (${w.check}).`); notes.push(`${o.obstacleName(P, cr)}: ${w.label}`); }, ask: async (_r, _i, cr, ways) => pick(cr, ways) });
  P.seq.proto = (P.seq.proto ?? 0) + 1;
  const cab = { id: 'pc' + P.seq.proto, name: x.name ?? 'Каб' + P.seq.proto, kind: 'СВТ', cores: 3, section: SEC[circ.id], segments: done.segments, color: c.circuitColour(P, circ), circuitId: circ.id, points: done.points };
  if (P.cables.some((k) => k.name === cab.name)) no(`Вече има Кабел „${cab.name}“.`);
  P.cables.push(cab);
  return `${cab.name}: ${done.points.map(where).join(' → ')} | ${f2(g.cableLength(P, cab).value)} м${notes.length ? ' | ' + notes.join('; ') : ''}`;
}
const total = () => `Кабели: ${P.cables.length}, общо ${f2(P.cables.reduce((n, k) => n + g.cableLength(P, k).value, 0))} м`;
function png(svg, w, h, name) {
  const html = DIR + '/' + name + '.html', out = DIR + '/' + name + '.png';
  writeFileSync(html, `<meta charset=utf8><body style="margin:0;background:#fff"><svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${svg}</svg>`);
  execFileSync('google-chrome', ['--headless=new', '--disable-gpu', '--user-data-dir=' + DIR + '/chr', '--hide-scrollbars', `--window-size=${w},${h}`, '--screenshot=' + out, 'file://' + html], { stdio: 'ignore', timeout: 60000 });
  return out;
}
const CMDS = {
  context() {
    const H = g.ceilH(P), out = [`Таван ${f2(H)} м. Координати в метри: x надясно, y надолу по Плана. „along“ е разстоянието от началото на стената.`, 'СТЕНИ'];
    for (const w of P.layout.walls) {
      const L = g.wallLen(w), faces = [1, -1].map((s) => [...new Set([0.1, 0.25, 0.5, 0.75, 0.9].map((t) => roomsAt(w, t * L, s)).filter(Boolean))].join('+')).filter(Boolean).join(' | ');
      const joins = P.layout.walls.filter((x) => x !== w).flatMap((x) => [0, 1].flatMap((t) => { const e = g.wallPt(x, t), p = g.projWall(w, e.x, e.y); return p.d < 0.12 ? [`${x.name} при ${f2(p.t * L)}`] : []; }));
      out.push(`${w.name}: (${w.x1}, ${w.y1}) → (${w.x2}, ${w.y2}), дължина ${f2(L)}, тухла; лица към: ${faces}; опират: ${joins.join(', ') || 'няма'}`);
    }
    out.push('СТАИ', ...P.layout.rooms.map((r) => `${r.name}: ${r.pts.map((p) => `(${p})`).join(' ')}`));
    out.push('УСТРОЙСТВА', ...P.devices.map((d) => { const q = g.devPos(P, d), w = d.wallId && g.wallById(P, d.wallId); return `${d.name}: ${w ? `стена ${w.name} along ${f2(d.t * g.wallLen(w))}, височина ${f2(q.z)}, ${roomsAt(w, d.t * g.wallLen(w), d.side)}` : `таван (${f2(q.x)}, ${f2(q.y)})`}`; }));
    out.push('ПРЕПЯТСТВИЯ', ...P.beams.map((x) => `Греда ${x.name}: (${x.x1}, ${x.y1}) → (${x.x2}, ${x.y2}), ширина ${x.w}, виси ${x.depth} под тавана`), ...P.zones.map((z) => { const w = g.wallById(P, z.wallId), L = g.wallLen(w); return `Забранена зона ${z.name} (${z.reason}): стена ${w.name}, лице ${roomsAt(w, z.t1 * L, z.side)}, along ${f2(z.t1 * L)}–${f2(z.t2 * L)}, височина ${z.z1}–${z.z2}`; }), ...P.holes.map((h) => `Отвор ${h.name}: Ø${h.dia * 1000} мм, височина ${f2(h.z)}, ${where({ kind: 'hole', holeId: h.id })} при (${f2(st.holePos(P, h).x)}, ${f2(st.holePos(P, h).y)}), ${h.status === 'permitted' ? 'разрешен: ' + h.reason : 'съществуващ'}`));
    out.push('ПОЯСИ по стените: „ceiling“ е на 2.40 м (зона 2.30–2.60), „floor“ на 0.20 м (0–0.30). Вертикално се минава само право над или под устройство. Кабел по тавана е свободен.');
    out.push('ВЕРИГИ', ...P.circuits.map((q) => `${q.name}: ${SEC[q.id]} mm²`));
    return out.join('\n');
  },
  async lay(list) { const before = new Set(report()), rows = []; for (const x of Array.isArray(list) ? list : [list]) rows.push(await lay(x)); const now = report(); save(); const fresh = now.filter((x) => !before.has(x)); return [...rows, total(), 'Нови бележки от Проверките: ' + (fresh.join('\n  ') || 'няма')].join('\n'); },
  delete(names) { for (const n of names) { if (!P.cables.some((k) => k.name === n)) no(`Няма Кабел „${n}“.`); P.cables = P.cables.filter((k) => k.name !== n); } save(); return total(); },
  hole(x) {
    if (!x.reason?.trim()) no('Липсва причина (reason): кой е съгласувал Отвора.');
    const bm = P.beams.find((q) => q.name === x.beam) ?? no(`Няма Греда „${x.beam}“.`), h = st.newHole(P, { host: 'beam', hostId: bm.id }, x.at[0], x.at[1], x.height ?? null);
    P.holes.push({ id: 'o' + (P.holes.length + 1), name: 'О' + (P.holes.length + 1), ...h, dia: (x.dia ?? 50) / 1000, status: 'permitted', reason: x.reason }); save();
    return `Отвор ${P.holes.at(-1).name} в ${bm.name}`;
  },
  list: () => [...P.cables.map((k) => `${k.name} [${g.wallById && P.circuits.find((q) => q.id === k.circuitId).name}]: ${k.points.map(where).join(' → ')} | ${f2(g.cableLength(P, k).value)} м`), total()].join('\n'),
  check: () => [total(), ...(report().length ? report() : ['Няма Грешки и Предупреждения.'])].join('\n'),
  image(x = {}) {
    const marks = v.checkMarks(v.checkReport(P), null, false), base = { S: P, colors: { ...th.PRINT_INK, gm: '#eee', gM: '#ddd' }, sel: null, draft: null, snap: null, showLabels: true, byFinger: false, draftColor: '#000', handle: 0, marks };
    if (x.wall) { const w = wall(x.wall), m = mid(room(x.room ?? no('Липсва room: от коя Стая се гледа стената.'))), side = g.sideOf(w, m.x, m.y), f = el.frameOf(P, w.id, side), WW = 1300, HH = 520;
      return png(el.renderElevation({ ...base, wallId: w.id, side, view: el.fitFace(f, WW, HH, 45), W: WW, H: HH, showGrid: false, belts: true, byCircuit: true }), WW, HH, 'wall-' + x.wall.replace('С', 'C') + '-' + P.cables.length); }
    const pts = x.room ? room(x.room).pts : [[0, 0], [8, 6]], xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), x0 = Math.min(...xs) - .4, y0 = Math.min(...ys) - .4, w = Math.max(...xs) + .4 - x0, h = Math.max(...ys) + .4 - y0, s = Math.min(1250 / w, 950 / h);
    return png(ps.renderPlan({ ...base, view: { s, ox: -x0 * s, oy: -y0 * s }, W: Math.round(w * s), H: Math.round(h * s), showGrid: false, colorBy: 'circuit' }), Math.round(w * s), Math.round(h * s), 'plan-' + (x.room ? 'r' + P.layout.rooms.findIndex((r) => r.name === x.room) : 'all') + '-' + P.cables.length);
  },
};
if (process.argv[2]) {
  const [cmd, arg] = process.argv.slice(2); let out;
  try { out = await (CMDS[cmd] ?? (() => no('Команди: ' + Object.keys(CMDS).join(', '))))(arg ? JSON.parse(arg) : undefined); } catch (e) { if (!(e instanceof Refused) && !(e instanceof SyntaxError)) throw e; out = 'ОТКАЗАНО, нищо не е записано: ' + e.message; }
  appendFileSync(LOG, JSON.stringify({ cmd, arg, out }) + '\n'); console.log(out);
}
