// The nightly refresh, in three steps:   start   what to read (todo)   save
// Prints IDs and counts only. ops/nightly-prompt.md says how they fit together.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SUPABASE_KEY, SUPABASE_URL } from '../js/config.js';
import { addDays, sydneyToday } from '../js/lib/dates.js';
import { groupByClient, neededFor, statusOf } from '../js/lib/superset.js';
import { convertAll, load, readRaw, send, token } from './load.mjs';
import { RAW_DIR } from './superset-tools.mjs';

const ROSTER = { tool: 'list_clients', input: { limit: 200, include_archived: true } };
// Reads still to do. Re-reads a month each night, so late syncs and missed nights fix themselves.
export function todo(responses, today) {
  if (!responses.some(r => r.tool === 'list_clients')) return [ROSTER];
  const { roster, clients } = groupByClient(responses), month = addDays(today, -30);
  const args = { get_client_workouts: { after: addDays(today, -35), limit: 25 }, get_client_habits: { after: month }, get_client_recovery: { after: month }, get_client_checkins: { limit: 10 } };
  return roster.filter(row => statusOf(row) === 'active').flatMap(row => neededFor(row).flatMap(tool => {
    const got = clients.get(String(row.client_id))?.[tool] ?? [], input = { client_id: row.client_id, ...args[tool] };
    if (!got.length) return [{ tool, input }];
    const more = tool === 'get_client_workouts' && got.at(-1).data.next_before; // a very busy month comes in pages
    return more && !got.some(g => g.input.before === more) ? [{ tool, input: { ...input, before: more } }] : [];
  }));
}

const STATE = join(RAW_DIR, '_run.json');
const url = process.env.LKDN_URL || SUPABASE_URL;
const commands = {
  async start() {
    rmSync(RAW_DIR, { recursive: true, force: true });
    mkdirSync(RAW_DIR, { recursive: true, mode: 0o700 });
    const secret = token(), { run, config } = await send(url, SUPABASE_KEY, secret, 'start', {});
    writeFileSync(STATE, JSON.stringify({ run, config, today: sydneyToday() }), { mode: 0o600 });
    console.log('Run started. Next: node ops/nightly.mjs todo');
  },
  async todo() {
    const { today } = JSON.parse(readFileSync(STATE, 'utf8')), { responses, problems } = readRaw(RAW_DIR), left = todo(responses, today);
    if (problems.length) console.log(`Unreadable so far: ${problems.length}`);
    for (const { tool, input } of left) console.log(`${tool} ${JSON.stringify(input)}`);
    console.log(left.length ? `${left.length} to read` : 'Nothing left to read. Next: node ops/nightly.mjs save');
  },
  async save() {
    const { run, config, today } = JSON.parse(readFileSync(STATE, 'utf8')), secret = token(), call = (op, p) => send(url, SUPABASE_KEY, secret, op, p);
    let converted;
    try { converted = convertAll(readRaw(RAW_DIR).responses, today); } catch (e) { // no usable client list, so nothing is touched
      await call('finish', { run, status: 'failed', clients: 0, errors: [{ client: null, error: e.message }] });
      throw e;
    }
    const status = await load(converted, call, today, { run, config });
    if (status !== 'failed') rmSync(RAW_DIR, { recursive: true, force: true }); // it's in the database now
    if (status !== 'ok') process.exitCode = 1;
  },
};
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = commands[process.argv[2]];
  if (!run) { console.error('Use: start, todo or save'); process.exit(2); }
  try { await run(); } catch (e) { console.error(`FAILED: ${e.code === 'ENOENT' ? 'run "start" first' : e.message}`); process.exitCode = 1; }
}
