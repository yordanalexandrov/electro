// The manual trial of the MCP server (issue #153), never run by CI: a headless Claude Code with no other context
// builds the network of two flats from nothing, and what it made is judged here through the HTTP API, not by what it says.
//
//   pnpm trial [--out DIR] [--flat ID] [--minutes 45] [--turns 150] [--model MODEL]
//
// Each flat has a server of its own on a free port with a new database, and its Claude has only that server: no
// built-in tools, no settings and no other MCP servers, in an empty directory. It takes about 10 minutes and is paid as any
// use of Claude Code. Ends with 1 when a flat is left with Грешки or anything else the trial asks is not so.
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { LEVEL_BG, type Project } from '@electro/shared';
import { applianceEndpoint } from '@electro/shared/appliances.ts';
import { cableLength, deviceCables, deviceRoom } from '@electro/shared/geometry.ts';
import { checkReport } from '@electro/shared/validate.ts';
import { flats, type Flat } from './flats.ts';

const { values: args } = parseArgs({
  options: {
    out: { type: 'string' }, flat: { type: 'string' }, model: { type: 'string' },
    minutes: { type: 'string', default: '45' }, turns: { type: 'string', default: '150' },
  },
});
const minutes = Number(args.minutes), turns = Number(args.turns);
if (!(minutes > 0) || !Number.isInteger(turns) || turns < 1) throw new Error('--minutes и --turns са положителни числа.');
const out = resolve(args.out ?? mkdtempSync(join(tmpdir(), 'electro-trial-')));
const chosen = flats().filter((f) => !args.flat || f.id === args.flat);
if (!chosen.length) throw new Error(`--flat е едно от: ${flats().map((f) => f.id).join(', ')}.`);

const started = new Set<ChildProcess>();
const stopAll = () => { for (const c of started) c.kill(); };
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => { stopAll(); process.exit(130); });

/** A child of this run, stopped with it. */
function start(command: string, argv: string[], options: { cwd?: string; env?: NodeJS.ProcessEnv }): ChildProcess {
  const child = spawn(command, argv, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  started.add(child);
  child.once('exit', () => started.delete(child));
  return child;
}

const freePort = () => new Promise<number>((ok, no) => {
  const s = createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address() as AddressInfo; s.close(() => ok(port)); });
});

async function startServer(dir: string): Promise<{ url: string; stop: () => void }> {
  const port = await freePort(), url = `http://127.0.0.1:${port}`;
  const log = createWriteStream(join(dir, 'server.log'));
  const child = start(process.execPath, [fileURLToPath(new URL('../src/main.ts', import.meta.url))], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DB_PATH: join(dir, 'electro.db') } });
  child.stdout!.pipe(log); child.stderr!.pipe(log);
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    if (await fetch(`${url}/api/health`).then((r) => r.ok, () => false)) return { url, stop: () => child.kill() };
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error(`Сървърът не тръгна: ${join(dir, 'server.log')}`);
}

interface AgentResult { message: string; ended: string; turns: number; minutes: number; cost: number | null; model: string; calls: Record<string, number>; refusals: string[] }

/** One headless Claude Code with the user's request. Everything it does goes line by line to `agent.jsonl`, and in short to the screen. */
async function runAgent(flat: Flat, url: string, dir: string): Promise<AgentResult> {
  const cwd = join(dir, 'empty'), config = join(dir, 'mcp.json'), log = createWriteStream(join(dir, 'agent.jsonl')), begun = Date.now();
  mkdirSync(cwd);
  writeFileSync(config, JSON.stringify({ mcpServers: { electro: { type: 'http', url: `${url}/mcp` } } }));
  // a Claude Code that starts this script must not be taken for the parent of the one in it
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_(ENTRYPOINT|SESSION.*|CHILD.*))$/.test(k)));
  const child = start('claude', [
    '-p', flat.request, '--mcp-config', config, '--strict-mcp-config', '--tools', '', '--allowedTools', 'mcp__electro', '--permission-prompts', 'none',
    '--setting-sources', '', '--no-session-persistence', '--output-format', 'stream-json', '--verbose', '--max-turns', String(turns), ...(args.model ? ['--model', args.model] : []),
  ], { cwd, env });
  child.stderr!.pipe(createWriteStream(join(dir, 'agent.err')));
  const r: AgentResult = { message: '', ended: 'прекъснат', turns: 0, minutes: 0, cost: null, model: '', calls: {}, refusals: [] };
  let late = false;
  const timer = setTimeout(() => { late = true; child.kill(); }, minutes * 60_000);
  const exited = new Promise<void>((ok, no) => { child.once('error', no); child.once('close', () => ok()); });
  const say = (text: string) => console.log(`[${flat.id} ${((Date.now() - begun) / 60_000).toFixed(1)} мин] ${text}`);
  const names = new Map<string, string>();
  const read = (async () => {
    for await (const line of createInterface({ input: child.stdout! })) {
      log.write(line + '\n');
      let e: any;
      try { e = JSON.parse(line); } catch { continue; }
      if (e.type === 'system' && e.subtype === 'init') {
        r.model = e.model;
        say(`${e.model}, ${e.tools.length} инструмента, MCP: ${e.mcp_servers.map((s: any) => `${s.name} ${s.status}`).join(', ')}`);
      }
      if (e.type === 'assistant') {
        for (const c of e.message.content) {
          if (c.type === 'text') { r.message = c.text; say(c.text.replace(/\s+/g, ' ').slice(0, 200)); }
          if (c.type === 'tool_use') { const name = c.name.replace('mcp__electro__', ''); names.set(c.id, name); r.calls[name] = (r.calls[name] ?? 0) + 1; say(`→ ${name}`); }
        }
      }
      if (e.type === 'user' && Array.isArray(e.message.content)) {
        for (const c of e.message.content) {
          if (c.type !== 'tool_result' || !c.is_error) continue;
          const text = typeof c.content === 'string' ? c.content : c.content.map((x: any) => x.text ?? '').join('\n');
          r.refusals.push(`${names.get(c.tool_use_id)}: ${text}`);
          say(`✕ ${text.replace(/\s+/g, ' ').slice(0, 200)}`);
        }
      }
      if (e.type === 'result') { r.ended = e.subtype; r.turns = e.num_turns; r.cost = e.total_cost_usd ?? null; if (e.result) r.message = e.result; }
    }
  })();
  try { await Promise.all([exited, read]); } finally { clearTimeout(timer); log.end(); }
  if (late) r.ended = `спрян след ${minutes} мин`;
  r.minutes = (Date.now() - begun) / 60_000;
  return r;
}

const api = async (url: string, path: string, body?: object): Promise<any> => {
  const res = await fetch(url + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return res.json();
};

/** What there is to judge in a built Project, as plain counts and names. */
function judge(P: Project) {
  const report = checkReport(P), line = (x: { check: { id: string; title: string; level: keyof typeof LEVEL_BG }; name: string; detail?: string }) => `${x.check.id} ${x.check.title}: ${x.name}${x.detail ? ` (${x.detail})` : ''}`;
  return {
    Грешки: report.errors.map(line), Предупреждения: report.warnings.map(line),
    'приети отклонения': P.accepted.length, 'Нерешени стойности': report.unresolved.length,
    'устройства без Кабел': P.devices.filter((d) => !deviceCables(P, d).length).map((d) => d.name),
    'несвързани Уреди': P.appliances.filter((a) => !applianceEndpoint(P, a.id)).map((a) => a.name),
    'Кабели без Верига': P.cables.filter((c) => !c.circuitId).map((c) => c.name),
    устройства: P.devices.length, Уреди: P.appliances.map((a) => `${a.name} ${a.power} W`), Вериги: P.circuits.length, Кабели: P.cables.length,
    'метри Кабел': Number(P.cables.reduce((sum, c) => sum + cableLength(P, c).value, 0).toFixed(2)), Отвори: P.holes.length,
  };
}

/** The Plan and every face of a wall with a Кабел or a device on it, as render_view draws them. */
async function draw(url: string, id: string, P: Project, dir: string): Promise<void> {
  const client = new Client({ name: 'trial', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));
  const save = async (file: string, more: object) => {
    const res = await client.callTool({ name: 'render_view', arguments: { project: id, ...more } });
    const png = res.content.find((c) => c.type === 'image');
    if (png?.type === 'image') writeFileSync(join(dir, `${file}.png`), Buffer.from(png.data, 'base64'));
    else console.log(`Няма картинка ${file}: ${res.content.map((c) => (c.type === 'text' ? c.text : '')).join(' ')}`);
  };
  await save('plan', {});
  for (const r of P.layout.rooms) await save(`staya-${r.id}`, { room: r.id });
  const faces = new Map<string, object>();
  // the end of a wall is in the corner of several Стаи: look a little inside
  const roomOf = (at: { wallId: string; t: number; side: number }) => deviceRoom(P, { ...at, t: Math.min(0.98, Math.max(0.02, at.t)) })?.id;
  const onWall = [
    ...P.cables.flatMap((c) => c.points.flatMap((p) => (p.kind === 'wall' ? [{ wallId: p.wallId, t: p.t, side: p.side ?? 1 }] : []))),
    ...P.devices.flatMap((d) => (d.wallId ? [{ wallId: d.wallId, t: d.t ?? 0, side: d.side ?? 1 }] : [])),
  ];
  for (const at of onWall) {
    const room = roomOf(at);
    faces.set(`stena-${at.wallId}${room ? `-${room}` : ''}`, { wall: at.wallId, ...(room ? { room } : {}) });
  }
  for (const [file, view] of faces) await save(file, view);
  await client.close();
}

async function trial(flat: Flat): Promise<boolean> {
  const dir = join(out, flat.id);
  // a second run must not write over the first
  mkdirSync(dir);
  const server = await startServer(dir);
  try {
    const { id } = await api(server.url, '/api/projects', { from: 'json', data: flat.project });
    const before = await api(server.url, `/api/projects/${id}`);
    const agent = await runAgent(flat, server.url, dir);
    writeFileSync(join(dir, 'message.md'), agent.message + '\n');
    const after = await api(server.url, `/api/projects/${id}`), all: any[] = await api(server.url, '/api/projects');
    const variants = all.filter((p) => p.id !== id && !p.deletedAt);
    const untouched = isDeepStrictEqual(after.data, before.data) && after.rev === before.rev;
    // the last one worked on is the result
    const variant = variants.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
    const built = variant && await api(server.url, `/api/projects/${variant.id}`);
    const found = built && judge(built.data);
    if (built) {
      writeFileSync(join(dir, 'project.json'), JSON.stringify(built.data, null, 2));
      await draw(server.url, variant.id, built.data, dir);
    }
    const good = agent.ended === 'success' && untouched && !!found && found.Кабели > 0
      && !found.Грешки.length && !found['приети отклонения'] && !found['устройства без Кабел'].length && !found['несвързани Уреди'].length && !found['Кабели без Верига'].length;
    const { message: _, ...run } = agent;
    const verdict = { апартамент: flat.id, минава: good, 'основният Проект е непроменен': untouched, Варианти: variants.map((v) => v.name), опит: run, ...found };
    writeFileSync(join(dir, 'verdict.json'), JSON.stringify(verdict, null, 2));
    console.log(JSON.stringify({ ...verdict, опит: { ...run, refusals: run.refusals.length } }, null, 2));
    return good;
  } finally {
    server.stop();
  }
}

mkdirSync(out, { recursive: true });
console.log(`Записва се в ${out}. До ${minutes} мин и ${turns} хода на апартамент.`);
const results = await Promise.allSettled(chosen.map(trial));
stopAll();
for (const [i, r] of results.entries()) if (r.status === 'rejected') console.error(`${chosen[i]!.id}:`, r.reason);
process.exitCode = results.every((r) => r.status === 'fulfilled' && r.value) ? 0 : 1;
