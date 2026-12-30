// Converts the saved Superset responses and sends them to the ingest function, one client at a time.
// Prints counts only: no names, no numbers.   node ops/load.mjs [--dry] [--self ID] [--habit-start HABIT=DATE]
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SUPABASE_KEY, SUPABASE_URL } from '../js/config.js';
import { sydneyToday } from '../js/lib/dates.js';
import { convertClient, groupByClient } from '../js/lib/superset.js';

export function readRaw(dir) {
  const problems = [], responses = [];
  for (const f of readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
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
      data.client.is_self = String(row.client_id) === self;
      return { n: i + 1, data };
    } catch (e) { return { n: i + 1, error: e.message }; }
  });
}

const token = () => process.env.LKDN_INGEST_TOKEN || execFileSync('security', ['find-generic-password', '-s', 'lkdn-ingest', '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
export async function send(url, key, secret, op, p) {
  for (let attempt = 1; ; attempt++) { // safe to repeat: the same data always gives the same rows
    try {
      const res = await fetch(`${url}/functions/v1/ingest`, { method: 'POST', headers: { apikey: key, 'x-ingest-token': secret, 'content-type': 'application/json' }, body: JSON.stringify({ op, p }), signal: AbortSignal.timeout(60e3) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      throw Object.assign(new Error(`${body.error ?? body.message ?? 'refused'} (${body.code ?? res.status})`), { final: res.status < 500 });
    } catch (e) { if (e.final || attempt === 2) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
}

const STORED = { programs: 'programs', planned: 'sessions_planned', done: 'sessions_done', activities: 'activities', habits: 'habits', habit_days: 'habit_days', readiness: 'readiness', recovery: 'recovery_days', checkins: 'checkins', connections: 'connections', body: 'body_metrics' };
export async function load(converted, call, today) {
  const { run } = await call('start', {}), errors = [];
  let saved = 0;
  for (const c of converted) {
    try {
      if (c.error) throw new Error(c.error);
      const { warnings, ...data } = c.data, got = await call('client', { ...data, today });
      const short = data.programs ? Object.entries(STORED).filter(([k, t]) => got[t] < data[k].length) : [];
      if (short.length && !got.skipped) throw new Error(`fewer rows stored than sent: ${short.map(([, t]) => t).join(', ')}`);
      saved++;
      console.log(`Client ${c.n}: ${got.skipped ? 'skipped, deleted from the dashboard' : data.programs ? Object.values(STORED).map(t => `${t} ${got[t]}`).join(', ') : 'invited'}${warnings.length ? `. Dropped: ${[...new Set(warnings)].join(', ')}` : ''}`);
    } catch (e) { errors.push({ client: c.data?.client.id ?? null, error: e.message }); console.log(`Client ${c.n}: FAILED, old data kept. ${e.message}`); }
  }
  const status = !errors.length ? 'ok' : saved ? 'partial' : 'failed';
  await call('finish', { run, status, clients: saved, errors });
  console.log(`${status}: ${saved} of ${converted.length} clients saved`);
  return status;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), value = k => args[args.indexOf(k) + 1], today = sydneyToday();
  const habitStarts = Object.fromEntries(args.filter((_, i) => args[i - 1] === '--habit-start').map(x => x.split('=')));
  const { responses, problems } = readRaw(process.env.LKDN_RAW_DIR || join(tmpdir(), 'lkdn-raw'));
  if (problems.length) console.log(`Unreadable responses: ${problems.join(', ')}`);
  const converted = convertAll(responses, today, { self: args.includes('--self') ? value('--self') : null, habitStarts });
  if (args.includes('--dry')) for (const c of converted) console.log(`Client ${c.n}: ${c.error ?? (c.data.programs ? Object.keys(STORED).map(k => `${k} ${c.data[k].length}`).join(', ') : c.data.client.status)}${c.data?.warnings.length ? `. Dropped: ${c.data.warnings.join(', ')}` : ''}`);
  else { const secret = token(); if (await load(converted, (op, p) => send(SUPABASE_URL, SUPABASE_KEY, secret, op, p), today) !== 'ok') process.exitCode = 1; }
}
