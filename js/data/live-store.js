// The only place that talks to Supabase. Every request carries the coach's session; the database decides what it may see.
import { addDays, sydneyToday } from '../lib/dates.js';
import { DEFAULTS } from '../lib/settings.js';
import { SUPABASE_KEY, SUPABASE_URL } from '../config.js';
import { combine, withStarts } from './combine.js';

export const demo = false;
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { storageKey: 'lkdnpd.auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
const HISTORY_DAYS = 400, PAGE = 1000;
const check = ({ data, error }) => { if (error) throw error; return data; };

// ---- Sign-in: password first, then a code from an authenticator app. Both are needed before the database answers.
export async function access() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return { step: 'password' };
  const level = check(await sb.auth.mfa.getAuthenticatorAssuranceLevel());
  if (level.currentLevel === 'aal2') return { step: 'in' };
  const { all, totp } = check(await sb.auth.mfa.listFactors());
  if (totp.length) return { step: 'code', factor: totp[0].id };
  for (const f of all.filter(x => x.status !== 'verified')) check(await sb.auth.mfa.unenroll({ factorId: f.id })); // half-finished setups
  const made = check(await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator app', issuer: 'LKDN Performance' }));
  return { step: 'enrol', factor: made.id, qr: made.totp.qr_code, secret: made.totp.secret };
}
export const signIn = async (email, password) => check(await sb.auth.signInWithPassword({ email, password }));
export const verify = async (factorId, code) => check(await sb.auth.mfa.challengeAndVerify({ factorId, code }));
export async function signOut() { cache = null; await sb.auth.signOut({ scope: 'local' }); }
export const onSignedOut = fn => sb.auth.onAuthStateChange(event => { if (event === 'SIGNED_OUT') { cache = null; fn(); } });

// ---- Loading
async function all(table, build = q => q, order = 'id') {
  const rows = [];
  for (let from = 0; ; from += PAGE) { // the API returns 1000 rows at most, so keep asking
    let q = build(sb.from(table).select('*'));
    for (const c of order.split(',')) q = q.order(c);
    const page = check(await q.range(from, from + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}
let cache = null; // synced rows change once a night, so saving a note doesn't reload them
async function synced(today) {
  if (cache?.today === today && Date.now() - cache.at < 10 * 60e3) return cache.db;
  const since = addDays(today, -HISTORY_DAYS), recent = q => q.gte('date', since);
  const [programs, planned, done, activities, habits, habitDays, readiness, recovery, checkins, connections, syncRuns] = await Promise.all([
    all('programs'), all('sessions_planned', recent), all('sessions_done', q => q.gte('completed_at', since)), all('activities', recent), all('habits'),
    all('habit_days', recent, 'habit_id,date'), all('readiness', recent, 'client_id,date'), all('recovery_days', recent, 'client_id,date,source'),
    all('checkins', q => q.gte('due_on', since)), all('connections', undefined, 'client_id,source'),
    sb.from('sync_runs').select('*').in('status', ['ok', 'partial']).order('finished_at', { ascending: false }).limit(1).then(check),
  ]);
  cache = { today, at: Date.now(), db: { programs, planned, done, activities, habits, habitDays, readiness, recovery, checkins, connections, syncRuns } };
  return cache.db;
}
const pairs = rows => Object.fromEntries(rows.map(r => [r.key, r.value]));

export async function load() {
  const today = sydneyToday();
  const [db, clients, settingsRows, body, nutrition, nutritionWeeks, targets, notes, actions, flagActions, confirms, reviews, prefer, app] = await Promise.all([
    synced(today), all('clients'), all('client_settings', undefined, 'client_id'), all('body_metrics'), all('nutrition_days'), all('nutrition_weeks'), all('nutrition_targets'),
    all('notes'), all('actions'), all('flag_actions', undefined, 'key'), all('confirms', undefined, 'key'), all('reviews', undefined, 'key'), all('preferences', undefined, 'key'), all('app_settings', undefined, 'key'),
  ]);
  const clientSettings = Object.fromEntries(settingsRows.map(r => [r.client_id, r.data]));
  const mine = x => x.source === 'coach', prefs = pairs(prefer);
  return {
    ...db, today, clientSettings, clients: clients.filter(c => c.status !== 'archived'),
    ...withStarts(db.programs, db.planned, clientSettings),
    body: combine(body.filter(x => !mine(x)), body.filter(mine), prefs, 'body'),
    nutrition: combine(nutrition.filter(x => !mine(x)), nutrition.filter(mine), prefs, 'nutrition'),
    nutritionWeeks, targets, notes, actions, prefer: prefs,
    flagActions: pairs(flagActions), confirms: pairs(confirms), reviews: pairs(reviews),
    settings: { ...DEFAULTS, ...pairs(app) },
  };
}

// ---- Saving
const TABLE = { body: 'body_metrics', nutrition: 'nutrition_days', nutritionWeeks: 'nutrition_weeks', targets: 'nutrition_targets', flagActions: 'flag_actions', prefer: 'preferences', settings: 'app_settings' };
const name = t => TABLE[t] ?? t;
const ONE_A_DAY = { body: 'client_id,date,source', nutrition: 'client_id,date,source', targets: 'client_id,start_on,source', nutritionWeeks: 'client_id,date' };

export async function addRow(table, row) {
  if (['body', 'nutrition', 'targets'].includes(table)) row = { ...row, source: 'coach' };
  // Only the columns given are written, so adding a waist keeps that day's weight.
  check(await (ONE_A_DAY[table] ? sb.from(name(table)).upsert(row, { onConflict: ONE_A_DAY[table] }) : sb.from(name(table)).insert(row)));
}
// RLS answers "0 rows" rather than an error, so count what really changed.
const changed = rows => { if (!rows.length) throw new Error('Nothing was changed.'); };
export const updateRow = async (table, id, patch) => changed(check(await sb.from(name(table)).update(patch).eq('id', id).select('id')));
export const removeRow = async (table, id) => changed(check(await sb.from(name(table)).delete().eq('id', id).select('id')));

function owner(table, key) { // which client a saved choice belongs to, so deleting a client clears it
  if (table === 'reviews') return key;
  if (table === 'flagActions') return key.slice(0, key.indexOf(':'));
  if (table === 'prefer') return key.split('|')[1];
  return cache.db.planned.find(p => p.id === key).client_id;
}
export async function setKey(table, key, value) {
  if (value == null) return void check(await sb.from(name(table)).delete().eq('key', key));
  check(await sb.from(name(table)).upsert(table === 'settings' ? { key, value } : { key, client_id: owner(table, key), value }));
}
export async function patchClient(id, patch) {
  const old = check(await sb.from('client_settings').select('data').eq('client_id', id).maybeSingle());
  check(await sb.from('client_settings').upsert({ client_id: id, data: { ...old?.data, ...patch } }));
}
export async function deleteClient(id) {
  check(await sb.from('removed_clients').upsert({ client_id: id })); // first, so a refresh can't bring them back
  changed(check(await sb.from('clients').delete().eq('id', id).select('id')));
  cache = null;
}
