// Converts the saved Superset responses and sends them to the ingest function, one client at a time.
// Prints counts only: no names, no numbers.
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withStarts } from '../js/data/combine.js';
import { clientFlags } from '../js/lib/flags.js';
import { clientContext } from '../js/lib/metrics.js';
import { DEFAULTS } from '../js/lib/settings.js';
import { convertClient, groupByClient } from '../js/lib/superset.js';

export function readRaw(dir) {
  const problems = [], responses = [];
  for (const f of readdirSync(dir).filter(f => /^\d.*\.json$/.test(f)).sort()) {
    const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    try {
      const body = Array.isArray(r.tool_response) ? r.tool_response : r.tool_response?.content;
      responses.push({ tool: r.tool, tool_input: r.tool_input, data: JSON.parse(body.find(x => x.type === 'text').text) });
    } catch { problems.push(`${r.tool} could not be read`); } // an error message, or cut short
  }
  return { responses, problems };
}

export function convertAll(responses, today, { self, habitStarts } = {}) {
  const { roster, clients, unread } = groupByClient(responses);
  return roster.map((row, i) => {
    try {
      if (unread.some(u => u.startsWith(`${row.client_id}|`))) throw new Error('some of their data came back unread');
      const data = convertClient(row, clients.get(String(row.client_id)) ?? {}, today, { habitStarts });
      data.client.is_self = String(row.client_id) === self; // once set in the database it stays set
      return { n: i + 1, data };
    } catch (e) { return { n: i + 1, id: String(row.client_id), error: e.message }; }
  });
}

// The red flags the dashboard would raise. Anything you typed in, like calories, isn't seen here.
export function redFlags(d, config = {}, today) {
  const id = d.client.id, later = (a, b) => (a > b ? a : b), settings = { ...DEFAULTS, ...config.settings };
  const db = {
    clients: [d.client], ...withStarts(d.programs, d.planned, { [id]: { starts: config.starts?.[id] ?? {} } }), done: d.done, activities: d.activities,
    habits: d.habits.map(h => ({ ...h, start_on: later(config.habits?.[h.id] ?? h.start_on, d.habit_window?.from ?? '') })), habitDays: d.habit_days,
    readiness: d.readiness, recovery: d.recovery, checkins: d.checkins, connections: d.connections, body: d.body, nutrition: [], targets: [], confirms: config.confirms ?? {},
  };
  // The key changes when the facts do, so a new pain comment counts as new. It's hashed because it can hold the client's words.
  return clientFlags(clientContext(db, id, settings, today)).filter(f => f.level === 'red')
    .map(f => ({ key: `${f.key}:${createHash('sha256').update(f.sig).digest('hex').slice(0, 12)}`, client_id: id, type: f.type, level: f.level, title: f.title }));
}

// ---- Sending
// On this Mac the token is in the Keychain. In the cloud there is none here: the network adds it to the request on the way out.
export function token() {
  if (process.env.LKDN_INGEST_TOKEN) return process.env.LKDN_INGEST_TOKEN;
  if (process.platform !== 'darwin') return null;
  try { return execFileSync('security', ['find-generic-password', '-s', 'lkdn-ingest', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}
const HELP = {
  401: 'the token was refused. Check INGEST_TOKEN in Supabase matches the network secret', 404: 'the ingest function was not found in Supabase',
  403: 'blocked before it reached Supabase. Check the allowed website on the network secret', 0: 'Supabase could not be reached. It may be paused, or the network may be blocked',
};
// curl, because it follows the cloud's network proxy by itself. The token goes in on stdin, so it never shows in a list of running programs.
function post(url, headers, body) {
  const file = join(tmpdir(), `lkdn-send-${process.pid}.json`);
  writeFileSync(file, body, { mode: 0o600 });
  return new Promise(resolve => {
    const p = execFile('curl', ['-sS', '--max-time', '60', '-X', 'POST', '-H', '@-', '--data-binary', `@${file}`, '-w', '\n%{http_code}', url], { maxBuffer: 1e7 }, (err, out) => {
      rmSync(file, { force: true });
      const at = out.lastIndexOf('\n'), proxy = /CONNECT tunnel failed, response (\d+)/.exec(err?.message ?? '');
      let json = {};
      try { json = JSON.parse(out.slice(0, at)); } catch { /* not ours */ }
      resolve({ status: proxy ? +proxy[1] : Number(out.slice(at + 1)) || 0, json });
    });
    p.stdin.on('error', () => {});
    p.stdin.end(Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\n'));
  });
}
export async function send(url, key, secret, op, p, wait = 2000) {
  const headers = { apikey: key, 'content-type': 'application/json', ...(secret ? { 'x-ingest-token': secret } : {}) }, body = JSON.stringify({ op, p });
  for (let attempt = 1; ; attempt++) { // safe to repeat: the same data always gives the same rows
    const { status, json } = await post(`${url}/functions/v1/ingest`, headers, body);
    if (status === 200) return json;
    if (attempt === 2 || (status >= 400 && status < 500)) throw new Error(HELP[status] ?? `${json.error ?? json.message ?? 'refused'} (${json.code ?? status})`);
    await new Promise(r => setTimeout(r, wait));
  }
}

const STORED = { programs: 'programs', planned: 'sessions_planned', done: 'sessions_done', activities: 'activities', habits: 'habits', habit_days: 'habit_days', readiness: 'readiness', recovery: 'recovery_days', checkins: 'checkins', connections: 'connections', body: 'body_metrics' };
export async function load(converted, call, today, { run, config } = {}) {
  if (!run) ({ run, config } = await call('start', {}));
  const errors = [];
  let saved = 0, red = 0;
  for (const c of converted) {
    try {
      if (c.error) throw new Error(c.error);
      const { warnings, ...data } = c.data, got = await call('client', { ...data, today, ...(data.programs ? { flags: redFlags(data, config, today) } : {}) });
      const short = data.programs && !got.skipped ? Object.entries(STORED).filter(([k, t]) => !(got[t] >= data[k].length)) : [];
      if (short.length) throw new Error(`fewer rows stored than sent: ${short.map(([, t]) => t).join(', ')}`);
      saved++; red += got.new_red ?? 0;
      console.log(`Client ${c.n}: ${got.skipped ? 'skipped, not on the dashboard' : data.programs ? Object.values(STORED).map(t => `${t} ${got[t]}`).join(', ') : data.client.status}${warnings.length ? `. Dropped: ${[...new Set(warnings)].join(', ')}` : ''}`);
    } catch (e) { errors.push({ client: c.data?.client.id ?? c.id ?? null, error: e.message }); console.log(`Client ${c.n}: FAILED, old data kept. ${e.message}`); }
  }
  const status = converted.length && !errors.length ? 'ok' : saved ? 'partial' : 'failed';
  await call('finish', { run, status, clients: saved, errors });
  console.log(`${status}: ${saved} of ${converted.length} clients saved, new red flags: ${red}`);
  return status;
}
